import express from 'express';
import { pingDatabase } from '@spodown/database';
import { pingRedis } from '@spodown/queue';

export function createHealthRouter(runtimeState) {
  const router = express.Router();

  router.get('/live', (req, res) => {
    res.json({
      data: {
        status: 'alive',
        uptimeSec: Math.round(process.uptime()),
        pid: process.pid,
      },
      requestId: req.requestId,
    });
  });

  router.get('/ready', async (req, res) => {
    if (runtimeState.isShuttingDown) {
      return res.status(503).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Server đang trong quá trình tắt an toàn.',
          requestId: req.requestId,
        },
      });
    }

    const [dbHealth, redisHealth, storageHealth] = await Promise.all([
      runtimeState.dbPool
        ? pingDatabase(runtimeState.dbPool)
        : Promise.resolve({ configured: false, ok: true }),
      runtimeState.redisClient
        ? pingRedis(runtimeState.redisClient)
        : Promise.resolve({ configured: false, ok: true }),
      runtimeState.storageClient
        ? runtimeState.storageClient.ping()
        : Promise.resolve({ configured: false, ok: true }),
    ]);

    if (dbHealth.configured && !dbHealth.ok) {
      return res.status(503).json({
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Không kết nối được cơ sở dữ liệu.',
          requestId: req.requestId,
        },
      });
    }

    if (redisHealth.configured && !redisHealth.ok) {
      return res.status(503).json({
        error: {
          code: 'REDIS_UNAVAILABLE',
          message: 'Không kết nối được Redis hàng đợi.',
          requestId: req.requestId,
        },
      });
    }

    res.json({
      data: {
        status: 'ready',
        activeJobs: runtimeState.getActiveJobsCount(),
        publicMode: runtimeState.publicMode,
        database: dbHealth.configured ? 'connected' : 'local-json',
        redis: redisHealth.configured ? 'connected' : 'local-memory',
        storage: storageHealth.configured
          ? runtimeState.storageClient?.driver || 'r2'
          : 'local-fs',
      },
      requestId: req.requestId,
    });
  });

  return router;
}
