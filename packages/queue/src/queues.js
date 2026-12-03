import { Queue } from 'bullmq';
import IORedis from 'ioredis';

export const QUEUE_NAMES = Object.freeze({
  SOURCE_ANALYSIS: 'source-analysis',
  MEDIA_ACQUISITION: 'media-acquisition',
  AUDIO_PROCESSING: 'audio-processing',
  METADATA_PROCESSING: 'metadata-processing',
  EXPORTS: 'exports',
  PLAYLIST_SYNC: 'playlist-sync',
  CLEANUP: 'cleanup',
});

export const QUEUE_DEFAULTS = Object.freeze({
  [QUEUE_NAMES.SOURCE_ANALYSIS]: { concurrency: 6, attempts: 3 },
  [QUEUE_NAMES.MEDIA_ACQUISITION]: { concurrency: 3, attempts: 3 },
  [QUEUE_NAMES.AUDIO_PROCESSING]: { concurrency: 2, attempts: 2 },
  [QUEUE_NAMES.METADATA_PROCESSING]: { concurrency: 4, attempts: 3 },
  [QUEUE_NAMES.EXPORTS]: { concurrency: 2, attempts: 2 },
  [QUEUE_NAMES.PLAYLIST_SYNC]: { concurrency: 3, attempts: 3 },
  [QUEUE_NAMES.CLEANUP]: { concurrency: 2, attempts: 3 },
});

export function createRedisConnection(redisUrl = process.env.REDIS_URL) {
  if (!redisUrl) return null;
  return new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 250, 5000),
  });
}

export async function pingRedis(redisClient) {
  if (!redisClient) return { configured: false, ok: false };
  try {
    const res = await redisClient.ping();
    return { configured: true, ok: res === 'PONG' };
  } catch (err) {
    return { configured: true, ok: false, error: err.message };
  }
}

export function createQueueRegistry(connection) {
  if (!connection) return null;
  const queues = {};
  for (const name of Object.values(QUEUE_NAMES)) {
    queues[name] = new Queue(name, {
      connection,
      defaultJobOptions: {
        attempts: QUEUE_DEFAULTS[name].attempts,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 3600, count: 500 },
        removeOnFail: { age: 24 * 3600, count: 1000 },
      },
    });
  }
  return {
    queues,
    get(name) {
      return queues[name] || null;
    },
    async enqueue(queueName, jobName, data, opts = {}) {
      const q = queues[queueName];
      if (!q) throw new Error(`Unknown queue: ${queueName}`);
      return q.add(jobName, data, {
        jobId: opts.idempotencyKey || undefined,
        ...opts,
      });
    },
    async close() {
      await Promise.all(Object.values(queues).map((q) => q.close()));
    },
  };
}
