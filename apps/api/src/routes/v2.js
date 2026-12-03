import express from 'express';
import {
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
  } = deps;

  const router = express.Router();

  router.get('/server-info', (req, res) => {
    const admin = hasAdminAccess(req);
    res.json({
      data: {
        apiVersion: 'v2',
        publicMode: PUBLIC_MODE,
        isLocalClient: isLocalClient(req),
        isAdmin: admin,
        port: PORT,
        lanUrls: admin ? getLanUrls(PORT) : [],
      },
      requestId: req.requestId,
    });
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

  router.post('/jobs', jobLimiter, async (req, res, next) => {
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

      const body = req.body || {};
      const validated = validateExternalSourceUrl(body.url);
      const mediaOpts = validateMediaOptions(body);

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

  router.get('/jobs/:jobId', (req, res) => {
    const job = jobs.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Không tìm thấy tác vụ tải.',
          requestId: req.requestId,
        },
      });
    }
    res.json({ data: serializeJob(job), requestId: req.requestId });
  });

  router.post('/jobs/:jobId/cancel', (req, res) => {
    const job = jobs.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Không tìm thấy tác vụ tải.',
          requestId: req.requestId,
        },
      });
    }
    job.abortController.abort();
    res.json({ data: { cancelled: true }, requestId: req.requestId });
  });

  router.get('/library', async (req, res, next) => {
    try {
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
