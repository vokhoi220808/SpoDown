import { EventEmitter } from 'node:events';

const MAX_REPLAY_EVENTS = 250;

/**
 * Distributed or in-memory SSE Event Broker supporting Last-Event-ID replay,
 * monotonic sequence numbers, schema versioning, and progress throttling.
 */
export function createJobEventBroker({ pubClient = null, subClient = null } = {}) {
  const localBus = new EventEmitter();
  localBus.setMaxListeners(200);

  const replayBuffers = new Map(); // jobId -> event[]
  const seqCounters = new Map(); // jobId -> number
  const lastProgressEmit = new Map(); // `${jobId}:${itemKey}` -> ts

  function nextSeq(jobId) {
    const next = (seqCounters.get(jobId) || 0) + 1;
    seqCounters.set(jobId, next);
    return next;
  }

  function recordReplay(jobId, evt) {
    if (!replayBuffers.has(jobId)) replayBuffers.set(jobId, []);
    const list = replayBuffers.get(jobId);
    list.push(evt);
    if (list.length > MAX_REPLAY_EVENTS) {
      list.splice(0, list.length - MAX_REPLAY_EVENTS);
    }
  }

  function buildEvent({ jobId, type, payload, id = null, seq = null }) {
    const effectiveSeq = Number.isFinite(Number(seq)) && Number(seq) > 0 ? Number(seq) : nextSeq(jobId);
    if (effectiveSeq > (seqCounters.get(jobId) || 0)) {
      seqCounters.set(jobId, effectiveSeq);
    }
    return {
      id: id || `${jobId}:${effectiveSeq}`,
      jobId,
      type,
      seq: effectiveSeq,
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      payload,
    };
  }

  if (subClient) {
    subClient.on('message', (channel, raw) => {
      if (!channel.startsWith('spodown:job:')) return;
      try {
        const evt = JSON.parse(raw);
        recordReplay(evt.jobId, evt);
        localBus.emit(evt.jobId, evt);
      } catch {
        // ignore malformed pubsub message
      }
    });
  }

  return {
    /**
     * Publish an event; throttles high-frequency 'progress' ticks while emitting state changes immediately.
     */
    async publish({ jobId, type, payload, id = null, seq = null, throttleKey = null, minIntervalMs = 300 }) {
      if (throttleKey) {
        const now = Date.now();
        const prev = lastProgressEmit.get(throttleKey) || 0;
        if (now - prev < minIntervalMs) return null;
        lastProgressEmit.set(throttleKey, now);
      }

      const evt = buildEvent({ jobId, type, payload, id, seq });
      recordReplay(jobId, evt);

      if (pubClient) {
        await pubClient.rpush(`spodown:events:${jobId}`, JSON.stringify(evt));
        await pubClient.ltrim(`spodown:events:${jobId}`, -MAX_REPLAY_EVENTS, -1);
        await pubClient.expire(`spodown:events:${jobId}`, 3600);
        await pubClient.publish(`spodown:job:${jobId}`, JSON.stringify(evt));
      } else {
        localBus.emit(jobId, evt);
      }
      return evt;
    },

    /**
     * Replay missed events strictly after lastEventId (format `<jobId>:<seq>` or numeric seq).
     */
    async getEventsAfter(jobId, lastEventId) {
      let afterSeq = 0;
      if (lastEventId) {
        const parts = String(lastEventId).split(':');
        afterSeq = Number(parts[parts.length - 1]) || 0;
      }

      let events = replayBuffers.get(jobId) || [];
      if (pubClient) {
        const rawList = await pubClient.lrange(`spodown:events:${jobId}`, 0, -1);
        if (Array.isArray(rawList) && rawList.length > 0) {
          events = rawList
            .map((r) => {
              try {
                return JSON.parse(r);
              } catch {
                return null;
              }
            })
            .filter(Boolean);
        }
      }

      return events
        .filter((e) => e.seq > afterSeq)
        .sort((a, b) => a.seq - b.seq);
    },

    async subscribe(jobId, listener) {
      if (subClient) {
        await subClient.subscribe(`spodown:job:${jobId}`);
      }
      localBus.on(jobId, listener);
      return async () => {
        localBus.off(jobId, listener);
        if (subClient && localBus.listenerCount(jobId) === 0) {
          await subClient.unsubscribe(`spodown:job:${jobId}`).catch(() => {});
        }
      };
    },

    async close() {
      localBus.removeAllListeners();
      replayBuffers.clear();
      lastProgressEmit.clear();
    },
  };
}
