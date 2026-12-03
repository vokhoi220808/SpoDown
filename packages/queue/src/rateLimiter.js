import { RateLimitError } from '@spodown/shared';

/**
 * Distributed sliding-window rate limiter backed by Redis ZSET, with in-memory fallback.
 */
export function createDistributedRateLimiter({
  redis = null,
  prefix = 'spodown:rl',
  windowMs = 60_000,
  max = 30,
  message = 'Bạn gửi quá nhiều yêu cầu. Vui lòng đợi một lát.',
} = {}) {
  const localHits = new Map();

  return async function checkLimit(subjectKey) {
    const now = Date.now();
    const cutoff = now - windowMs;

    if (redis) {
      const key = `${prefix}:${subjectKey}`;
      const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      const multi = redis.multi();
      multi.zremrangebyscore(key, 0, cutoff);
      multi.zadd(key, now, member);
      multi.zcard(key);
      multi.pexpire(key, windowMs);
      const results = await multi.exec();
      const count = Number(results?.[2]?.[1] || 0);
      if (count > max) {
        throw new RateLimitError(message);
      }
      return { remaining: Math.max(0, max - count) };
    }

    const recent = (localHits.get(subjectKey) || []).filter((ts) => ts > cutoff);
    if (recent.length >= max) {
      throw new RateLimitError(message);
    }
    recent.push(now);
    localHits.set(subjectKey, recent);
    return { remaining: Math.max(0, max - recent.length) };
  };
}
