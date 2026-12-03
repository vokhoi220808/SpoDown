import crypto from 'node:crypto';
import express from 'express';
import { ROLES, createAuthMiddleware } from '@spodown/auth';
import {
  addTrackToPlaylist,
  cancelUserJob,
  countUserJobsToday,
  createDownloadJob,
  createUserPlaylist,
  ensureProfile,
  findUserDuplicates,
  getUserJob,
  getUserPlaylistWithItems,
  getUserSettings,
  listUserFavorites,
  listUserJobs,
  listUserPlaylists,
  listUserTracks,
  recordAuditLog,
  removeTrackFromPlaylist,
  softDeletePlaylist,
  softDeleteTrack,
  toggleUserFavorite,
  updateTrackMetadata,
  updateUserSettings,
} from '@spodown/database';
import {
  enqueueJobWithOutbox,
  listJobEventsAfter,
  QUEUE_NAMES,
  reconcilePendingJobs,
} from '@spodown/queue';
import {
  authorizeAndPresignMedia,
} from '@spodown/storage';
import {
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  ValidationError,
  validateExternalSourceUrl,
  validateMediaOptions,
} from '@spodown/shared';

export function createV2Router(deps) {
  const {
    inspectLimiter,
    jobLimiter,
    fetchCollection,
    inspectCache,
    createAndRunJob,
    serializeJob,
    jobs,
    listLibraryEntries,
    fetchLyrics,
    getPublicConfig,
    hasAdminAccess,
    isLocalClient,
    getLanUrls,
    PUBLIC_MODE,
    PORT,
    runtimeState,
    dbPool = null,
    jwtConfig = () => ({}),
    queueRegistry = null,
    eventBroker = null,
    storageClient = null,
    logger = null,
    metricsRegistry = null,
  } = deps;

  const router = express.Router();

  const auth = createAuthMiddleware({
    jwtConfig,
    resolveProfile: dbPool
      ? ({ id, email }) => ensureProfile(dbPool, { id, email })
      : null,
  });

  const requireDbUser = [auth.requireAuth];
  const requireAdminRole = [auth.requireAuth, auth.requireRole(ROLES.ADMIN)];

  router.get('/server-info', (req, res) => {
    const admin = hasAdminAccess(req);
    res.json({
      data: {
        apiVersion: 'v2',
        publicMode: PUBLIC_MODE,
        isLocalClient: isLocalClient(req),
        isAdmin: admin,
        authMode: dbPool ? 'supabase-jwt' : 'local-mode',
        port: PORT,
        lanUrls: admin ? getLanUrls(PORT) : [],
      },
      requestId: req.requestId,
    });
  });

  router.get('/auth/me', ...requireDbUser, async (req, res, next) => {
    try {
      let profile = req.user;
      if (dbPool) {
        profile = await ensureProfile(dbPool, {
          id: req.user.id,
          email: req.user.email,
        });
      }
      res.json({ data: { user: profile }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/account', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) {
        return res.status(400).json({
          error: {
            code: 'NOT_SUPPORTED',
            message: 'Chế độ cục bộ không có tài khoản người dùng.',
            requestId: req.requestId,
          },
        });
      }
      await dbPool.query(
        'UPDATE profiles SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1',
        [req.user.id]
      );
      await recordAuditLog(dbPool, {
        actorUserId: req.user.id,
        action: 'account.delete',
        resourceType: 'profile',
        resourceId: req.user.id,
        requestId: req.requestId,
      });
      res.json({ data: { deleted: true }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/settings', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) {
        return res.json({ data: await getPublicConfig(), requestId: req.requestId });
      }
      const settings = await getUserSettings(dbPool, req.user.id);
      res.json({ data: settings, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) {
        return res.status(400).json({
          error: {
            code: 'NOT_SUPPORTED',
            message: 'Chế độ cục bộ dùng /api/config.',
            requestId: req.requestId,
          },
        });
      }
      const updated = await updateUserSettings(dbPool, req.user.id, req.body || {});
      res.json({ data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/config', async (req, res, next) => {
    try {
      const cfg = await getPublicConfig();
      const data = hasAdminAccess(req)
        ? cfg
        : {
            hasSpotifyApi: cfg.hasSpotifyApi,
            fileTemplate: cfg.fileTemplate,
            folderStructure: cfg.folderStructure,
            embedLyrics: cfg.embedLyrics,
            audioFormat: cfg.audioFormat,
            normalizeAudio: cfg.normalizeAudio,
            isCustomDefaultDir: false,
            defaultOutputDir: '',
            spotifyClientId: '',
          };
      res.json({ data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/inspect', inspectLimiter, async (req, res, next) => {
    try {
      const { url } = req.body || {};
      const validated = validateExternalSourceUrl(url);
      const collection = await fetchCollection(validated.value);
      inspectCache.set(validated.value, { data: collection, cachedAt: Date.now() });
      inspectCache.set(collection.url, { data: collection, cachedAt: Date.now() });
      res.json({ data: collection, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  /* ---------------- Multi-User Protected Jobs ---------------- */

  router.get('/jobs', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) {
        return res.json({
          data: { jobs: Array.from(jobs.values()).map(serializeJob) },
          requestId: req.requestId,
        });
      }
      const list = await listUserJobs(dbPool, req.user.id, {
        limit: req.query.limit,
        offset: req.query.offset,
      });
      res.json({ data: { jobs: list }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/jobs', jobLimiter, auth.attachOptionalUser, async (req, res, next) => {
    try {
      if (runtimeState.isShuttingDown) {
        return res.status(503).json({
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Máy chủ đang khởi động lại, vui lòng thử lại sau giây lát.',
            requestId: req.requestId,
          },
        });
      }

      if (dbPool && !req.user) {
        return auth.requireAuth(req, res, next);
      }

      const body = req.body || {};
      const validated = validateExternalSourceUrl(body.url);
      const mediaOpts = validateMediaOptions(body);

      if (dbPool && req.user) {
        const profile = await ensureProfile(dbPool, {
          id: req.user.id,
          email: req.user.email,
        });
        const usedToday = await countUserJobsToday(dbPool, req.user.id);
        if (usedToday >= (profile?.quota_daily_jobs ?? 25)) {
          throw new RateLimitError('Bạn đã đạt giới hạn tác vụ tải trong ngày.');
        }

        const collection =
          body.mockCollection || (await fetchCollection(validated.value));
        const chosen =
          Array.isArray(body.selectedIndexes) && body.selectedIndexes.length > 0
            ? collection.tracks.filter((t) =>
                body.selectedIndexes.map(Number).includes(t.index)
              )
            : collection.tracks;

        if (chosen.length === 0) {
          throw new ValidationError('Chưa chọn bài hát nào để tải.');
        }

        const job = await createDownloadJob(dbPool, req.user.id, {
          idempotencyKey: body.idempotencyKey || null,
          sourceUrl: collection.url || validated.value,
          sourcePlatform: collection.platform || 'spotify',
          collectionName: collection.name || 'Playlist',
          ...mediaOpts,
          items: chosen,
        });

        const enqueueResult = await enqueueJobWithOutbox(queueRegistry, {
          queueName: QUEUE_NAMES.MEDIA_ACQUISITION,
          jobRecord: job,
          data: {
            sourceUrl: job.source_url,
            sourcePlatform: job.source_platform,
            collectionName: job.collection_name,
            audioFormat: job.audio_format,
            bitrate: job.bitrate,
            fileTemplate: job.file_template,
            folderStructure: job.folder_structure,
            embedLyrics: job.embed_lyrics,
            normalizeAudio: job.normalize_audio,
          },
        });

        await recordAuditLog(dbPool, {
          actorUserId: req.user.id,
          action: 'job.create',
          resourceType: 'download_job',
          resourceId: job.id,
          requestId: req.requestId,
        });

        metricsRegistry?.incrementCounter('jobs_created_total', 1);
        logger?.info('job.created', {
          requestId: req.requestId,
          userId: req.user.id,
          jobId: job.id,
          enqueued: enqueueResult.enqueued,
        });

        return res.status(202).json({
          data: { jobId: job.id, job, queued: enqueueResult.enqueued },
          requestId: req.requestId,
        });
      }

      let collection;
      const cached = inspectCache.get(validated.value);
      if (cached && Date.now() - cached.cachedAt < 10 * 60 * 1000) {
        collection = cached.data;
      } else {
        collection = await fetchCollection(validated.value);
        inspectCache.set(collection.url, { data: collection, cachedAt: Date.now() });
      }

      const job = await createAndRunJob({
        collection,
        selectedIndexes: body.selectedIndexes,
        ...mediaOpts,
        customDir: body.customDir,
        allowCustomDir: hasAdminAccess(req),
      });

      res.status(202).json({
        data: { jobId: job.jobId, job: serializeJob(job) },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/jobs/:jobId', auth.attachOptionalUser, async (req, res, next) => {
    try {
      if (dbPool) {
        if (!req.user) return auth.requireAuth(req, res, next);
        const job = await getUserJob(dbPool, req.user.id, req.params.jobId);
        if (!job) throw new NotFoundError('Không tìm thấy tác vụ tải.');
        return res.json({ data: job, requestId: req.requestId });
      }

      const job = jobs.get(req.params.jobId);
      if (!job) throw new NotFoundError('Không tìm thấy tác vụ tải.');
      res.json({ data: serializeJob(job), requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/jobs/:jobId/cancel', auth.attachOptionalUser, async (req, res, next) => {
    try {
      if (dbPool) {
        if (!req.user) return auth.requireAuth(req, res, next);
        const cancelled = await cancelUserJob(dbPool, req.user.id, req.params.jobId);
        if (!cancelled) throw new NotFoundError('Không tìm thấy tác vụ tải.');
        return res.json({ data: { cancelled: true, job: cancelled }, requestId: req.requestId });
      }

      const job = jobs.get(req.params.jobId);
      if (!job) throw new NotFoundError('Không tìm thấy tác vụ tải.');
      job.abortController.abort();
      res.json({ data: { cancelled: true }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/jobs/:jobId/events', ...requireDbUser, async (req, res, next) => {
    try {
      const { jobId } = req.params;
      if (dbPool) {
        const job = await getUserJob(dbPool, req.user.id, jobId);
        if (!job) throw new NotFoundError('Không tìm thấy tác vụ tải.');
      }

      const rawLastId = req.headers['last-event-id'] || req.query.lastEventId || '';
      let afterSeq = Number(req.query.afterSeq || 0) || 0;
      if (!afterSeq && typeof rawLastId === 'string' && rawLastId.includes(':')) {
        const parsedSeq = Number(rawLastId.split(':').pop());
        if (Number.isFinite(parsedSeq)) afterSeq = parsedSeq;
      }

      const [dbReplay, brokerReplay] = await Promise.all([
        dbPool ? listJobEventsAfter(dbPool, req.user.id, jobId, afterSeq) : Promise.resolve([]),
        Promise.resolve(eventBroker ? eventBroker.getEventsAfter(jobId, rawLastId || null) : []),
      ]);

      const mergedMap = new Map();
      for (const ev of [...dbReplay, ...brokerReplay]) {
        const key = ev.id || `${ev.seq}:${ev.type}`;
        if (!mergedMap.has(key)) mergedMap.set(key, ev);
      }
      const replayEvents = Array.from(mergedMap.values()).sort(
        (a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0)
      );

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const writeEvent = (ev) => {
        if (ev.id) res.write(`id: ${ev.id}\n`);
        res.write(`event: ${ev.type || 'message'}\n`);
        res.write(`data: ${JSON.stringify(ev.payload ?? ev)}\n\n`);
      };

      for (const ev of replayEvents) {
        writeEvent(ev);
      }

      if (req.query.snapshot === '1' || req.query.once === '1') {
        res.end();
        return;
      }

      const unsubscribe = eventBroker
        ? await eventBroker.subscribe(jobId, (ev) => writeEvent(ev))
        : () => {};

      const heartbeat = setInterval(() => {
        res.write(': keepalive\n\n');
      }, 20_000);
      heartbeat.unref?.();

      req.on('close', () => {
        clearInterval(heartbeat);
        Promise.resolve(unsubscribe()).catch(() => {});
      });
    } catch (err) {
      next(err);
    }
  });

  /* ---------------- Cloud Storage Presigned URLs & Async Media Processing ---------------- */

  router.get('/media/:mediaId/download-url', ...requireDbUser, async (req, res, next) => {
    try {
      const signed = await authorizeAndPresignMedia({
        pool: dbPool,
        storageClient,
        userId: req.user.id,
        mediaId: req.params.mediaId,
        disposition: 'attachment',
        requesterIp: req.ip,
        requestId: req.requestId,
      });
      metricsRegistry?.incrementCounter('presigned_urls_issued_total', 1);
      res.json({ data: signed, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/media/:mediaId/stream-url', ...requireDbUser, async (req, res, next) => {
    try {
      const signed = await authorizeAndPresignMedia({
        pool: dbPool,
        storageClient,
        userId: req.user.id,
        mediaId: req.params.mediaId,
        disposition: 'inline',
        requesterIp: req.ip,
        requestId: req.requestId,
      });
      metricsRegistry?.incrementCounter('presigned_urls_issued_total', 1);
      res.json({ data: signed, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/media/:mediaId/trim', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new ValidationError('Yêu cầu PostgreSQL cho tác vụ cloud.');
      const { startSec, endSec, fadeIn = true, fadeOut = true } = req.body || {};
      const start = Number(startSec);
      const end = Number(endSec);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || start < 0) {
        throw new ValidationError('Khoảng thời gian cắt âm thanh không hợp lệ.');
      }

      const mediaRes = await dbPool.query(
        'SELECT id, user_id FROM media_files WHERE id = $1 AND deleted_at IS NULL',
        [req.params.mediaId]
      );
      const media = mediaRes.rows[0];
      if (!media) throw new NotFoundError('Không tìm thấy tệp âm thanh.');
      if (media.user_id !== req.user.id) {
        throw new ForbiddenError('Không có quyền thao tác tệp âm thanh của người dùng khác.');
      }

      const trimJobId = crypto.randomUUID();
      const enqueueRes = await enqueueJobWithOutbox(queueRegistry, {
        queueName: QUEUE_NAMES.AUDIO_PROCESSING,
        jobName: 'trim-media',
        data: {
          jobId: trimJobId,
          userId: req.user.id,
          mediaId: media.id,
          startSec: start,
          endSec: end,
          fadeIn: Boolean(fadeIn),
          fadeOut: Boolean(fadeOut),
        },
        opts: { jobId: trimJobId },
      });

      res.status(202).json({
        data: { trimJobId, status: enqueueRes.enqueued ? 'queued' : 'queue_unavailable' },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/exports/zip', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new ValidationError('Yêu cầu PostgreSQL cho xuất ZIP cloud.');
      const mediaIds = Array.isArray(req.body?.mediaIds) ? req.body.mediaIds : [];
      if (mediaIds.length === 0 || mediaIds.length > 100) {
        throw new ValidationError('Chọn từ 1 đến 100 tệp âm thanh để nén ZIP.');
      }

      const uniqueIds = Array.from(new Set(mediaIds.map(String)));
      const placeholders = uniqueIds.map((_, i) => `$${i + 1}`).join(', ');
      const found = await dbPool.query(
        `SELECT id, user_id FROM media_files WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
        uniqueIds
      );
      for (const row of found.rows) {
        if (row.user_id !== req.user.id) {
          throw new ForbiddenError('Không được phép export tệp thuộc người dùng khác.');
        }
      }
      if (found.rows.length !== uniqueIds.length) {
        throw new NotFoundError('Một hoặc nhiều tệp âm thanh yêu cầu không tồn tại.');
      }

      const exportId = crypto.randomUUID();
      const enqueueRes = await enqueueJobWithOutbox(queueRegistry, {
        queueName: QUEUE_NAMES.EXPORTS,
        jobName: 'export-zip',
        data: {
          exportId,
          userId: req.user.id,
          mediaIds,
          filename: String(req.body?.filename || 'spodown-export.zip').slice(0, 120),
        },
        opts: { jobId: exportId },
      });

      res.status(202).json({
        data: { exportId, status: enqueueRes.enqueued ? 'queued' : 'queue_unavailable' },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  /* ---------------- Multi-User Library, Tracks, Playlists & Favorites ---------------- */

  router.get('/tracks', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) return res.json({ data: { tracks: [] }, requestId: req.requestId });
      const tracks = await listUserTracks(dbPool, req.user.id, {
        search: req.query.search,
        limit: req.query.limit,
        offset: req.query.offset,
      });
      res.json({ data: { tracks }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/tracks/:trackId', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new NotFoundError('Yêu cầu PostgreSQL.');
      const updated = await updateTrackMetadata(dbPool, req.user.id, req.params.trackId, {
        title: req.body?.title,
        artistName: req.body?.artistName,
        albumName: req.body?.albumName,
        lyricsPlain: req.body?.lyricsPlain,
        expectedVersion: req.body?.expectedVersion,
      });
      res.json({ data: { track: updated }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/tracks/:trackId', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new NotFoundError('Yêu cầu PostgreSQL.');
      const ok = await softDeleteTrack(dbPool, req.user.id, req.params.trackId);
      if (!ok) throw new NotFoundError('Không tìm thấy bài hát.');
      res.json({ data: { deleted: true }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/tracks/duplicates', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) return res.json({ data: { groups: [] }, requestId: req.requestId });
      const groups = await findUserDuplicates(dbPool, req.user.id);
      res.json({ data: { groups }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/playlists', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) return res.json({ data: { playlists: [] }, requestId: req.requestId });
      const playlists = await listUserPlaylists(dbPool, req.user.id);
      res.json({ data: { playlists }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/playlists', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new ValidationError('Yêu cầu PostgreSQL.');
      const name = String(req.body?.name || '').trim();
      if (!name) throw new ValidationError('Vui lòng nhập tên playlist.');
      const playlist = await createUserPlaylist(dbPool, req.user.id, { name });
      res.status(201).json({ data: { playlist }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/playlists/:id', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new NotFoundError('Không tìm thấy playlist.');
      const playlist = await getUserPlaylistWithItems(dbPool, req.user.id, req.params.id);
      if (!playlist) throw new NotFoundError('Không tìm thấy playlist.');
      res.json({ data: { playlist }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/playlists/:id/tracks', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new NotFoundError('Yêu cầu PostgreSQL.');
      await addTrackToPlaylist(
        dbPool,
        req.user.id,
        req.params.id,
        req.body?.trackId,
        req.body?.mediaFileId || null
      );
      res.json({ data: { added: true }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/playlists/:id/tracks/:trackId', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new NotFoundError('Yêu cầu PostgreSQL.');
      const removed = await removeTrackFromPlaylist(
        dbPool,
        req.user.id,
        req.params.id,
        req.params.trackId
      );
      if (!removed) throw new NotFoundError('Không tìm thấy bài hát trong playlist.');
      res.json({ data: { removed: true }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/playlists/:id', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new NotFoundError('Không tìm thấy playlist.');
      const ok = await softDeletePlaylist(
        dbPool,
        req.user.id,
        req.params.id,
        req.body?.expectedVersion
      );
      if (!ok) throw new NotFoundError('Không tìm thấy playlist.');
      res.json({ data: { deleted: true }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/favorites', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) return res.json({ data: { favorites: [] }, requestId: req.requestId });
      const favorites = await listUserFavorites(dbPool, req.user.id);
      res.json({ data: { favorites }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/favorites/toggle', ...requireDbUser, async (req, res, next) => {
    try {
      if (!dbPool) throw new ValidationError('Yêu cầu PostgreSQL.');
      const result = await toggleUserFavorite(dbPool, req.user.id, req.body?.trackId);
      res.json({ data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/library', auth.attachOptionalUser, async (req, res, next) => {
    try {
      if (dbPool) {
        if (!req.user) return auth.requireAuth(req, res, next);
        const tracks = await listUserTracks(dbPool, req.user.id, {
          search: req.query.search,
          limit: req.query.limit,
          offset: req.query.offset,
        });
        return res.json({ data: { tracks }, requestId: req.requestId });
      }
      const entries = await listLibraryEntries();
      const admin = hasAdminAccess(req);
      res.json({
        data: {
          entries: admin ? entries : entries.map((e) => ({ ...e, outputDir: null })),
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/diagnostics', ...requireAdminRole, async (req, res) => {
    const snap = metricsRegistry?.getSnapshot?.() || null;
    res.json({
      data: {
        role: req.user.role,
        uptimeSec: Math.round(process.uptime()),
        memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        activeLocalJobs: runtimeState.getActiveJobsCount(),
        metrics: snap,
        alerts: snap?.alerts || [],
      },
      requestId: req.requestId,
    });
  });

  router.get('/admin/metrics', ...requireAdminRole, (req, res) => {
    if (!metricsRegistry) {
      return res.json({ data: {}, requestId: req.requestId });
    }
    if (
      req.query.format === 'prometheus' ||
      String(req.headers.accept || '').includes('text/plain')
    ) {
      res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      return res.send(metricsRegistry.toPrometheusText());
    }
    return res.json({ data: metricsRegistry.getSnapshot(), requestId: req.requestId });
  });

  router.get('/admin/audit-logs', ...requireAdminRole, async (req, res, next) => {
    try {
      if (!dbPool) {
        return res.json({ data: { logs: [] }, requestId: req.requestId });
      }
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const logsRes = await dbPool.query(
        `SELECT id, actor_user_id, action, resource_type, resource_id, request_id, ip_address, created_at
         FROM audit_logs ORDER BY created_at DESC LIMIT $1`,
        [limit]
      );
      res.json({ data: { logs: logsRes.rows }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/reconcile-outbox', ...requireAdminRole, async (req, res, next) => {
    try {
      const result = await reconcilePendingJobs({
        pool: dbPool,
        queueRegistry,
        minAgeSeconds: Number(req.body?.minAgeSeconds ?? 5),
      });
      await recordAuditLog(dbPool, {
        actorUserId: req.user.id,
        action: 'admin.reconcile_outbox',
        resourceType: 'system',
        requestId: req.requestId,
        metadata: result,
      });
      res.json({ data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/lyrics', async (req, res, next) => {
    try {
      const title = String(req.query.title || '').trim();
      if (!title) throw new ValidationError('Thiếu tên bài hát.');
      const artist = String(req.query.artist || '').trim();
      const durationMs = Number(req.query.durationMs) || 0;
      const result = await fetchLyrics({ title, artist, durationMs });
      res.json({ data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
