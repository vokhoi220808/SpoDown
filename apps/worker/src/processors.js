import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  AppError,
  ForbiddenError,
  JOB_STATES,
  NotFoundError,
  sanitizeFileName,
} from '@spodown/shared';
import { createTrackWithMedia } from '@spodown/database';
import {
  appendDurableJobEvent,
  recordJobTransitionAndEvent,
} from '@spodown/queue';
import {
  authorizeAndPresignExport,
  buildExportZipKey,
  buildMediaVariantKey,
  buildPrivateMediaKey,
  getMimeTypeForFormat,
  purgeExpiredObjects,
  STORAGE_PREFIXES,
  verifyUploadedObject,
} from '@spodown/storage';
import {
  assertAuthorizedAcquisitionPolicy,
  buildZipArchiveFile,
  classifyAudioProvenance,
  downloadTrackToMp3,
  fetchLyrics,
  probeAudioFile,
  transcodeAudio,
  trimAudioClip,
  updateTrackTags,
  verifyProcessedAudioFile,
} from '@spodown/media';

export async function withJobSandbox(scopeId, fn) {
  const sandboxDir = path.join(
    os.tmpdir(),
    'spodown-worker',
    `${String(scopeId || 'job').replace(/[^a-zA-Z0-9_-]/g, '_')}-${crypto.randomUUID().slice(0, 8)}`
  );
  await fs.mkdir(sandboxDir, { recursive: true });
  try {
    return await fn(sandboxDir);
  } finally {
    await fs.rm(sandboxDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function emitJobEvent({ pool, eventBroker, jobId, userId, type, payload, nextState, throttleKey }) {
  if (nextState && pool) {
    const res = await recordJobTransitionAndEvent(pool, {
      jobId,
      userId,
      nextState,
      eventType: type,
      payload,
    });
    if (res?.event && eventBroker) {
      await eventBroker.publish({
        jobId,
        type: res.event.type,
        payload: res.event.payload,
        id: res.event.id,
        seq: res.event.seq,
      });
    }
    return res;
  }

  let durable = null;
  if (pool && userId && !throttleKey) {
    durable = await appendDurableJobEvent(pool, {
      jobId,
      userId,
      eventType: type,
      payload,
    }).catch(() => null);
  }

  if (eventBroker) {
    await eventBroker.publish({
      jobId,
      type,
      payload,
      id: durable?.id,
      seq: durable?.seq,
      throttleKey,
      minIntervalMs: throttleKey ? 500 : 0,
    });
  }
  return durable;
}

async function isJobCancelling(pool, jobId) {
  if (!pool || !jobId) return false;
  const res = await pool.query('SELECT status FROM download_jobs WHERE id = $1', [jobId]);
  const status = res.rows[0]?.status;
  return status === JOB_STATES.CANCELLING || status === JOB_STATES.CANCELLED;
}

/**
 * Default acquisition step: uses injected test fixture, or yt-dlp via server/youtube.js.
 */
async function defaultAcquireTrack({ track, job, sandboxDir, signal, fixtureInputPath }) {
  if (fixtureInputPath) {
    const ext = path.extname(fixtureInputPath) || '.wav';
    const rawPath = path.join(sandboxDir, `raw-${track.track_index || 1}${ext}`);
    await fs.copyFile(fixtureInputPath, rawPath);
    return {
      rawPath,
      sourceCodec: 'pcm_s16le',
      sourceBitrateKbps: 1411,
      sourceContainer: ext.replace('.', ''),
      matchConfidence: 1,
      ambiguous: false,
    };
  }

  assertAuthorizedAcquisitionPolicy({ url: track.sourceUrl || null });
  const result = await downloadTrackToMp3({
    track: {
      index: track.track_index || 1,
      title: track.title,
      artist: track.artist_name || track.artist,
      album: track.album_name || job?.collection_name || 'Playlist',
      durationMs: track.duration_ms || track.durationMs || 0,
      sourceUrl: track.sourceUrl,
    },
    playlistName: job?.collection_name || 'Playlist',
    outputDir: sandboxDir,
    bitrate: job?.bitrate || '192',
    audioFormat: 'mp3',
    normalizeAudio: false,
    fileTemplate: 'acquired-{index}',
    folderStructure: 'flat',
    embedLyrics: false,
    signal,
  });
  const probed = await probeAudioFile(result.filePath);
  return {
    rawPath: result.filePath,
    sourceCodec: probed.codec || 'mp3',
    sourceBitrateKbps: probed.bitrateKbps || 192,
    sourceContainer: 'mp3',
    matchConfidence: 0.9,
    ambiguous: false,
  };
}

/**
 * Process a cloud download job:
 * resolving -> downloading -> processing -> tagging -> verifying -> uploading -> completed.
 */
export async function processDownloadJob({
  jobData,
  pool,
  storageClient,
  eventBroker = null,
  acquireTrackFn = defaultAcquireTrack,
  signal = undefined,
}) {
  const { jobId, userId } = jobData;
  if (!jobId || !userId) {
    throw new AppError('Missing jobId or userId in download job payload.', {
      statusCode: 400,
      code: 'INVALID_JOB_PAYLOAD',
    });
  }

  const jobRes = await pool.query(
    'SELECT * FROM download_jobs WHERE id = $1 AND user_id = $2',
    [jobId, userId]
  );
  const job = jobRes.rows[0];
  if (!job) {
    throw new NotFoundError(`Download job ${jobId} not found.`);
  }

  if (job.status === JOB_STATES.CANCELLING || job.status === JOB_STATES.CANCELLED) {
    if (job.status === JOB_STATES.CANCELLING) {
      await emitJobEvent({
        pool,
        eventBroker,
        jobId,
        userId,
        nextState: JOB_STATES.CANCELLED,
        type: 'job.cancelled',
        payload: { reason: 'Cancelled before worker execution' },
      });
    }
    return { status: JOB_STATES.CANCELLED, completedItems: 0, failedItems: 0 };
  }

  const itemsRes = await pool.query(
    'SELECT * FROM job_items WHERE job_id = $1 AND user_id = $2 ORDER BY track_index ASC',
    [jobId, userId]
  );
  const items = itemsRes.rows;

  let completedItems = 0;
  let failedItems = 0;
  const createdMediaIds = [];

  try {
    await emitJobEvent({
      pool,
      eventBroker,
      jobId,
      userId,
      nextState: JOB_STATES.RESOLVING,
      type: 'job.resolving',
      payload: { totalItems: items.length, collectionName: job.collection_name },
    });

    await withJobSandbox(jobId, async (sandboxDir) => {
      for (const item of items) {
        if (signal?.aborted || (await isJobCancelling(pool, jobId))) {
          await emitJobEvent({
            pool,
            eventBroker,
            jobId,
            userId,
            nextState: JOB_STATES.CANCELLED,
            type: 'job.cancelled',
            payload: { completedItems, failedItems },
          });
          return;
        }

        try {
          await emitJobEvent({
            pool,
            eventBroker,
            jobId,
            userId,
            nextState: JOB_STATES.DOWNLOADING,
            type: 'item.downloading',
            payload: { itemId: item.id, title: item.title, artist: item.artist_name },
          });

          const acquired = await acquireTrackFn({
            track: item,
            job,
            sandboxDir,
            signal,
            fixtureInputPath: jobData.fixtureInputPath,
          });

          await emitJobEvent({
            pool,
            eventBroker,
            jobId,
            userId,
            nextState: JOB_STATES.PROCESSING,
            type: 'item.processing',
            payload: { itemId: item.id, format: job.audio_format, bitrate: job.bitrate },
          });

          const safeTitle = sanitizeFileName(`${item.artist_name} - ${item.title}`);
          const outputPath = path.join(sandboxDir, `${item.id}.${job.audio_format}`);
          const provenance = classifyAudioProvenance({
            sourceCodec: acquired.sourceCodec,
            sourceBitrateKbps: acquired.sourceBitrateKbps,
            sourceContainer: acquired.sourceContainer,
            targetFormat: job.audio_format,
            targetBitrateKbps: job.bitrate,
          });

          await transcodeAudio({
            inputPath: acquired.rawPath,
            outputPath,
            format: job.audio_format,
            bitrate: job.bitrate,
            normalizeAudio: Boolean(job.normalize_audio),
            metadata: {
              title: item.title,
              artist: item.artist_name,
              album: item.album_name || job.collection_name,
              trackNumber: item.track_index,
            },
            signal,
          });

          await emitJobEvent({
            pool,
            eventBroker,
            jobId,
            userId,
            nextState: JOB_STATES.TAGGING,
            type: 'item.tagging',
            payload: { itemId: item.id, embedLyrics: Boolean(job.embed_lyrics) },
          });

          let lyricsData = { plain: null, synced: null };
          if (job.embed_lyrics && !jobData.skipNetworkLyrics) {
            lyricsData = await fetchLyrics({
              artist: item.artist_name,
              title: item.title,
              album: item.album_name || '',
              durationMs: item.duration_ms || 0,
            }).catch(() => ({ plain: null, synced: null }));
          }

          let hasEmbeddedLyrics = false;
          if (job.audio_format === 'mp3') {
            await updateTrackTags(outputPath, {
              title: item.title,
              artist: item.artist_name,
              album: item.album_name || job.collection_name,
              lyrics: lyricsData.plain || lyricsData.synced || undefined,
            });
            hasEmbeddedLyrics = Boolean(lyricsData.plain || lyricsData.synced);
          }

          await emitJobEvent({
            pool,
            eventBroker,
            jobId,
            userId,
            nextState: JOB_STATES.VERIFYING,
            type: 'item.verifying',
            payload: { itemId: item.id },
          });

          const verification = await verifyProcessedAudioFile({
            filePath: outputPath,
            expectedFormat: job.audio_format,
            expectedDurationMs: jobData.skipDurationRatioCheck ? null : item.duration_ms,
          });

          await emitJobEvent({
            pool,
            eventBroker,
            jobId,
            userId,
            nextState: JOB_STATES.UPLOADING,
            type: 'item.uploading',
            payload: { itemId: item.id, sizeBytes: verification.sizeBytes },
          });

          const mediaId = crypto.randomUUID();
          const objectKey = buildPrivateMediaKey(userId, mediaId, job.audio_format);
          const uploaded = await storageClient.uploadFile({
            key: objectKey,
            filePath: outputPath,
            contentType: getMimeTypeForFormat(job.audio_format),
            metadata: {
              userId,
              jobId,
              mediaId,
            },
          });

          await verifyUploadedObject({
            storageClient,
            bucket: uploaded.bucket,
            key: objectKey,
            expectedSizeBytes: verification.sizeBytes,
          });

          await createTrackWithMedia(pool, userId, {
            mediaId,
            externalSource: job.source_platform || 'spotify',
            externalTrackId: item.external_track_id,
            title: item.title,
            artistName: item.artist_name,
            albumName: item.album_name || job.collection_name,
            durationMs: Math.round(verification.durationSec * 1000) || item.duration_ms || 0,
            lyricsPlain: lyricsData.plain,
            lyricsSynced: lyricsData.synced,
            storageBucket: uploaded.bucket,
            objectKey,
            originalFilename: `${safeTitle}.${job.audio_format}`,
            format: job.audio_format,
            codec: verification.probe.codec,
            bitrateKbps: verification.probe.bitrateKbps || Number(job.bitrate) || null,
            sampleRateHz: verification.probe.sampleRateHz,
            channels: verification.probe.channels,
            sizeBytes: uploaded.sizeBytes,
            checksumSha256: uploaded.checksumSha256,
            isLosslessOrigin: provenance.isLosslessOrigin,
            hasEmbeddedLyrics,
          });

          await pool.query(
            `UPDATE job_items
             SET status = $1, progress = 100, media_file_id = $2, updated_at = NOW()
             WHERE id = $3`,
            [JOB_STATES.COMPLETED, mediaId, item.id]
          );

          completedItems += 1;
          createdMediaIds.push(mediaId);
          await emitJobEvent({
            pool,
            eventBroker,
            jobId,
            userId,
            type: 'item.completed',
            payload: {
              itemId: item.id,
              mediaId,
              sizeBytes: uploaded.sizeBytes,
              provenance,
            },
            throttleKey: null,
          });
        } catch (itemErr) {
          failedItems += 1;
          await pool.query(
            `UPDATE job_items
             SET status = $1, error_message = $2, attempts = attempts + 1, updated_at = NOW()
             WHERE id = $3`,
            [JOB_STATES.FAILED, itemErr.message, item.id]
          );
          await emitJobEvent({
            pool,
            eventBroker,
            jobId,
            userId,
            type: 'item.failed',
            payload: { itemId: item.id, error: itemErr.message },
          });
        }
      }
    });

    if (await isJobCancelling(pool, jobId)) {
      return { status: JOB_STATES.CANCELLED, completedItems, failedItems, createdMediaIds };
    }

    const finalState =
      completedItems === 0 && items.length > 0 ? JOB_STATES.FAILED : JOB_STATES.COMPLETED;

    await recordJobTransitionAndEvent(pool, {
      jobId,
      userId,
      nextState: finalState,
      eventType: finalState === JOB_STATES.COMPLETED ? 'job.completed' : 'job.failed',
      payload: { completedItems, failedItems, createdMediaIds },
      completedItems,
      failedItems,
      errorMessage: finalState === JOB_STATES.FAILED ? 'Tất cả bài hát trong job đều thất bại.' : null,
    });

    if (eventBroker) {
      await eventBroker.publish({
        jobId,
        type: finalState === JOB_STATES.COMPLETED ? 'job.completed' : 'job.failed',
        payload: { status: finalState, completedItems, failedItems, createdMediaIds },
      });
    }

    return { status: finalState, completedItems, failedItems, createdMediaIds };
  } catch (err) {
    await recordJobTransitionAndEvent(pool, {
      jobId,
      userId,
      nextState: JOB_STATES.FAILED,
      eventType: 'job.failed',
      payload: { error: err.message, completedItems, failedItems },
      completedItems,
      failedItems,
      errorMessage: err.message,
    }).catch(() => {});
    throw err;
  }
}

/**
 * Create a ZIP export from authorized user media files in R2 and issue a presigned download URL.
 */
export async function processExportZipJob({
  jobData,
  pool,
  storageClient,
  eventBroker = null,
}) {
  const { exportId = crypto.randomUUID(), userId, mediaIds = [], filename = 'spodown-export.zip' } =
    jobData;

  if (!userId || !Array.isArray(mediaIds) || mediaIds.length === 0) {
    throw new AppError('Danh sách media cần nén ZIP không hợp lệ.', {
      statusCode: 400,
      code: 'INVALID_EXPORT_REQUEST',
    });
  }

  const uniqueIds = Array.from(new Set(mediaIds.map(String)));
  const placeholders = uniqueIds.map((_, i) => `$${i + 1}`).join(', ');
  const res = await pool.query(
    `SELECT id, user_id, storage_bucket, object_key, original_filename, format
     FROM media_files
     WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
    uniqueIds
  );

  const ownedFiles = [];
  for (const row of res.rows) {
    if (row.user_id !== userId) {
      throw new ForbiddenError('Không được phép export tệp thuộc người dùng khác.');
    }
    ownedFiles.push(row);
  }

  if (ownedFiles.length !== uniqueIds.length) {
    throw new NotFoundError('Một hoặc nhiều tệp âm thanh yêu cầu không tồn tại.');
  }

  return withJobSandbox(`export-${exportId}`, async (sandboxDir) => {
    const zipEntries = [];
    for (let i = 0; i < ownedFiles.length; i += 1) {
      const file = ownedFiles[i];
      const localPath = path.join(sandboxDir, `${i + 1}-${file.id}.${file.format}`);
      await storageClient.downloadToFile({
        bucket: file.storage_bucket || storageClient.bucket,
        key: file.object_key,
        filePath: localPath,
      });
      zipEntries.push({
        filePath: localPath,
        archivePath: file.original_filename || `${file.id}.${file.format}`,
      });
    }

    const zipOutPath = path.join(sandboxDir, `${exportId}.zip`);
    const built = await buildZipArchiveFile({
      entries: zipEntries,
      outputPath: zipOutPath,
    });

    const objectKey = buildExportZipKey(userId, exportId);
    const uploaded = await storageClient.uploadFile({
      key: objectKey,
      filePath: zipOutPath,
      contentType: 'application/zip',
      metadata: { userId, exportId },
    });

    await verifyUploadedObject({
      storageClient,
      bucket: uploaded.bucket,
      key: objectKey,
      expectedSizeBytes: built.sizeBytes,
    });

    const signed = await authorizeAndPresignExport({
      storageClient,
      userId,
      objectKey,
      filename,
    });

    if (eventBroker) {
      await eventBroker.publish({
        jobId: exportId,
        type: 'export.completed',
        payload: {
          exportId,
          objectKey,
          url: signed.url,
          expiresAt: signed.expiresAt,
          sizeBytes: built.sizeBytes,
          entryCount: built.entryCount,
        },
      });
    }

    return {
      exportId,
      objectKey,
      sizeBytes: built.sizeBytes,
      entryCount: built.entryCount,
      url: signed.url,
      expiresAt: signed.expiresAt,
    };
  });
}

/**
 * Trim a cloud media file inside an isolated sandbox and store a derived variant in R2 + DB.
 */
export async function processTrimMediaJob({
  jobData,
  pool,
  storageClient,
}) {
  const { userId, mediaId, startSec, endSec, fadeIn = true, fadeOut = true } = jobData;

  const res = await pool.query(
    `SELECT * FROM media_files WHERE id = $1 AND deleted_at IS NULL`,
    [mediaId]
  );
  const media = res.rows[0];
  if (!media) throw new NotFoundError('Không tìm thấy tệp âm thanh gốc.');
  if (media.user_id !== userId) {
    throw new ForbiddenError('Không có quyền cắt tệp của người dùng khác.');
  }

  return withJobSandbox(`trim-${mediaId}`, async (sandboxDir) => {
    const inputPath = path.join(sandboxDir, `source.${media.format}`);
    await storageClient.downloadToFile({
      bucket: media.storage_bucket || storageClient.bucket,
      key: media.object_key,
      filePath: inputPath,
    });

    const trimmedBuffer = await trimAudioClip({
      inputPath,
      startSec,
      endSec,
      fadeIn,
      fadeOut,
    });

    const outPath = path.join(sandboxDir, `trimmed.mp3`);
    await fs.writeFile(outPath, trimmedBuffer);
    const verified = await verifyProcessedAudioFile({
      filePath: outPath,
      expectedFormat: 'mp3',
    });

    const variantId = crypto.randomUUID();
    const variantKey = buildMediaVariantKey(userId, mediaId, `trim-${variantId.slice(0, 8)}`, 'mp3');
    const uploaded = await storageClient.uploadFile({
      key: variantKey,
      filePath: outPath,
      contentType: 'audio/mpeg',
      metadata: { userId, mediaId, variantId },
    });

    await pool.query(
      `INSERT INTO media_variants (id, media_file_id, user_id, variant_type, object_key, format, bitrate_kbps, size_bytes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [variantId, mediaId, userId, 'trimmed', variantKey, 'mp3', 192, uploaded.sizeBytes]
    );

    return {
      variantId,
      mediaId,
      objectKey: variantKey,
      format: 'mp3',
      sizeBytes: uploaded.sizeBytes,
      durationSec: verified.durationSec,
    };
  });
}

/**
 * Cleanup expired R2 temp objects and stale local sandbox folders.
 */
export async function processCleanupJob({ storageClient, maxAgeMs = 24 * 60 * 60 * 1000 }) {
  const tempRes = await purgeExpiredObjects({
    storageClient,
    prefix: STORAGE_PREFIXES.TEMPORARY_JOBS,
    maxAgeMs,
  });
  const exportRes = await purgeExpiredObjects({
    storageClient,
    prefix: STORAGE_PREFIXES.EXPORTS,
    maxAgeMs,
  });

  const sandboxRoot = path.join(os.tmpdir(), 'spodown-worker');
  let localRemoved = 0;
  try {
    const entries = await fs.readdir(sandboxRoot, { withFileTypes: true });
    const now = Date.now();
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(sandboxRoot, entry.name);
      const stat = await fs.stat(fullPath).catch(() => null);
      if (stat && now - stat.mtimeMs >= maxAgeMs) {
        await fs.rm(fullPath, { recursive: true, force: true });
        localRemoved += 1;
      }
    }
  } catch {
    // sandbox root may not exist yet
  }

  return { tempRes, exportRes, localRemoved };
}
