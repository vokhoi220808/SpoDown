import crypto from 'node:crypto';
import { JOB_STATES } from '@spodown/shared';

export async function createDownloadJob(
  pool,
  userId,
  {
    id = crypto.randomUUID(),
    idempotencyKey = null,
    sourceUrl,
    sourcePlatform = 'spotify',
    collectionName,
    audioFormat = 'mp3',
    bitrate = '192',
    fileTemplate = '{index} - {artist} - {title}',
    folderStructure = 'flat',
    embedLyrics = true,
    normalizeAudio = false,
    items = [],
  }
) {
  if (idempotencyKey) {
    const existing = await pool.query(
      'SELECT * FROM download_jobs WHERE user_id = $1 AND idempotency_key = $2',
      [userId, idempotencyKey]
    );
    if (existing.rows[0]) {
      return getUserJob(pool, userId, existing.rows[0].id);
    }
  }

  await pool.query(
    `INSERT INTO download_jobs (
       id, user_id, idempotency_key, source_url, source_platform, collection_name,
       status, audio_format, bitrate, file_template, folder_structure,
       embed_lyrics, normalize_audio, total_items
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      id,
      userId,
      idempotencyKey,
      sourceUrl,
      sourcePlatform,
      collectionName,
      JOB_STATES.QUEUED,
      audioFormat,
      bitrate,
      fileTemplate,
      folderStructure,
      embedLyrics,
      normalizeAudio,
      items.length,
    ]
  );

  for (const item of items) {
    await pool.query(
      `INSERT INTO job_items (
         id, job_id, user_id, track_index, external_track_id, title,
         artist_name, album_name, duration_ms, status, progress
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0)`,
      [
        crypto.randomUUID(),
        id,
        userId,
        item.index,
        item.id ? String(item.id) : null,
        item.title,
        item.artist,
        item.album || collectionName,
        Number(item.durationMs) || 0,
        JOB_STATES.QUEUED,
      ]
    );
  }

  return getUserJob(pool, userId, id);
}

export async function getUserJob(pool, userId, jobId) {
  const jobRes = await pool.query(
    'SELECT * FROM download_jobs WHERE id = $1 AND user_id = $2',
    [jobId, userId]
  );
  const job = jobRes.rows[0];
  if (!job) return null;

  const itemsRes = await pool.query(
    'SELECT * FROM job_items WHERE job_id = $1 AND user_id = $2 ORDER BY track_index ASC',
    [jobId, userId]
  );
  return { ...job, items: itemsRes.rows };
}

export async function listUserJobs(pool, userId, { limit = 25, offset = 0 } = {}) {
  const res = await pool.query(
    `SELECT * FROM download_jobs WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
    [userId, Math.min(100, Math.max(1, limit)), Math.max(0, offset)]
  );
  return res.rows;
}

export async function cancelUserJob(pool, userId, jobId) {
  const res = await pool.query(
    `UPDATE download_jobs
     SET status = $1, updated_at = NOW()
     WHERE id = $2 AND user_id = $3 AND status IN ('queued', 'resolving', 'downloading', 'processing', 'retry_wait', 'paused')
     RETURNING *`,
    [JOB_STATES.CANCELLING, jobId, userId]
  );
  return res.rows[0] || null;
}

export async function countUserJobsToday(pool, userId) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const res = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM download_jobs WHERE user_id = $1 AND created_at >= $2`,
    [userId, since]
  );
  return Number(res.rows[0]?.cnt || 0);
}
