import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Worker } from 'bullmq';
import { getDbPool, pingDatabase } from '@spodown/database';
import {
  createJobEventBroker,
  createQueueRegistry,
  createRedisConnection,
  pingRedis,
  QUEUE_DEFAULTS,
  QUEUE_NAMES,
  reconcilePendingJobs,
} from '@spodown/queue';
import { createR2StorageClient } from '@spodown/storage';
import { fetchCollection } from '@spodown/media';
import {
  processCleanupJob,
  processDownloadJob,
  processExportZipJob,
  processTrimMediaJob,
} from './processors.js';

export function startWorkerRuntime({
  pool = getDbPool(),
  redisConnection = createRedisConnection(),
  pubClient = createRedisConnection(),
  storageClient = createR2StorageClient(),
  healthPort = Number(process.env.WORKER_HEALTH_PORT || process.env.PORT || 3001),
  enableOutboxReconciler = true,
} = {}) {
  const eventBroker = createJobEventBroker({ pubClient });
  const queueRegistry = redisConnection ? createQueueRegistry(redisConnection) : null;
  const workers = [];
  let isShuttingDown = false;

  const registerWorker = (queueName, handler) => {
    if (!redisConnection) return null;
    const concurrency = QUEUE_DEFAULTS[queueName]?.concurrency || 2;
    const worker = new Worker(
      queueName,
      async (job) => {
        if (isShuttingDown) {
          throw new Error('WORKER_SHUTTING_DOWN');
        }
        return handler(job);
      },
      {
        connection: redisConnection,
        concurrency,
      }
    );
    worker.on('failed', (job, err) => {
      console.error(`[Worker:${queueName}] Job ${job?.id || 'unknown'} failed:`, err.message);
    });
    workers.push(worker);
    return worker;
  };

  registerWorker(QUEUE_NAMES.MEDIA_ACQUISITION, (job) =>
    processDownloadJob({
      jobData: job.data,
      pool,
      storageClient,
      eventBroker,
    })
  );

  registerWorker(QUEUE_NAMES.AUDIO_PROCESSING, (job) => {
    if (job.name === 'trim-media') {
      return processTrimMediaJob({ jobData: job.data, pool, storageClient });
    }
    return processDownloadJob({ jobData: job.data, pool, storageClient, eventBroker });
  });

  registerWorker(QUEUE_NAMES.EXPORTS, (job) =>
    processExportZipJob({ jobData: job.data, pool, storageClient, eventBroker })
  );

  registerWorker(QUEUE_NAMES.SOURCE_ANALYSIS, async (job) => {
    return fetchCollection(job.data?.url);
  });

  registerWorker(QUEUE_NAMES.CLEANUP, () =>
    processCleanupJob({ storageClient })
  );

  let reconcileTimer = null;
  if (enableOutboxReconciler && pool && queueRegistry) {
    reconcileTimer = setInterval(() => {
      if (isShuttingDown) return;
      reconcilePendingJobs({ pool, queueRegistry }).catch((err) =>
        console.error('[OutboxReconciler]', err.message)
      );
    }, 15_000);
    reconcileTimer.unref();
  }

  const healthApp = express();
  healthApp.get('/health', async (_req, res) => {
    const [dbHealth, redisHealth, storageHealth] = await Promise.all([
      pool ? pingDatabase(pool) : Promise.resolve({ configured: false, ok: false }),
      redisConnection ? pingRedis(redisConnection) : Promise.resolve({ configured: false, ok: false }),
      storageClient ? storageClient.ping() : Promise.resolve({ configured: false, ok: false }),
    ]);

    const ok = !isShuttingDown && (!redisConnection || redisHealth.ok);
    res.status(ok ? 200 : 503).json({
      service: 'spodown-worker',
      status: isShuttingDown ? 'shutting_down' : ok ? 'ready' : 'degraded',
      workersRegistered: workers.length,
      database: dbHealth,
      redis: redisHealth,
      storage: storageHealth,
    });
  });

  const server = http.createServer(healthApp);
  if (healthPort > 0) {
    server.listen(healthPort, () => {
      console.log(`[Worker] Health endpoint listening on port ${healthPort}`);
    });
  }

  async function shutdown() {
    if (isShuttingDown) return;
    isShuttingDown = true;
    if (reconcileTimer) clearInterval(reconcileTimer);
    await Promise.allSettled(workers.map((w) => w.close()));
    await queueRegistry?.close().catch(() => {});
    await eventBroker.close().catch(() => {});
    if (redisConnection) await redisConnection.quit().catch(() => {});
    if (pubClient) await pubClient.quit().catch(() => {});
    if (pool && typeof pool.end === 'function') await pool.end().catch(() => {});
    await new Promise((resolve) => server.close(() => resolve()));
  }

  return {
    workers,
    eventBroker,
    queueRegistry,
    healthApp,
    server,
    shutdown,
  };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const runtime = startWorkerRuntime();
  console.log(
    `[Worker] Started with ${runtime.workers.length} BullMQ workers.`
  );

  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, async () => {
      console.log(`[Worker] Received ${sig}, draining active jobs...`);
      const forceExit = setTimeout(() => process.exit(1), 15_000);
      forceExit.unref();
      await runtime.shutdown();
      process.exit(0);
    });
  }
}
