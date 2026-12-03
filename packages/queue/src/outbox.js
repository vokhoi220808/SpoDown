import crypto from 'node:crypto';
import { JOB_STATES } from '@spodown/shared';
import { QUEUE_NAMES } from './queues.js';
import { assertValidJobTransition } from './stateMachine.js';

/**
 * Persist a validated state transition and sequential job event inside PostgreSQL.
 */
export async function recordJobTransitionAndEvent(
  pool,
  {
    jobId,
    userId,
    nextState,
    eventType = 'job.state',
    payload = {},
    completedItems = null,
    failedItems = null,
    errorMessage = undefined,
    completedAt = undefined,
  }
) {
  if (!pool) return null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const curRes = await client.query(
      'SELECT id, user_id, status, version_num FROM download_jobs WHERE id = $1 FOR UPDATE',
      [jobId]
    );
    const current = curRes.rows[0];
    if (!current) {
      await client.query('ROLLBACK');
      return null;
    }

    const effectiveUserId = userId || current.user_id;
    let appliedState = current.status;
    if (nextState && nextState !== current.status) {
      assertValidJobTransition(current.status, nextState);
      appliedState = nextState;
    }

    const seqRes = await client.query(
      'SELECT COALESCE(MAX(seq_num), 0)::int AS max_seq FROM job_events WHERE job_id = $1',
      [jobId]
    );
    const nextSeq = Number(seqRes.rows[0]?.max_seq || 0) + 1;

    const sets = ['status = $2', 'version_num = version_num + 1', 'updated_at = NOW()'];
    const params = [jobId, appliedState];

    if (completedItems !== null && completedItems !== undefined) {
      params.push(completedItems);
      sets.push(`completed_items = $${params.length}`);
    }
    if (failedItems !== null && failedItems !== undefined) {
      params.push(failedItems);
      sets.push(`failed_items = $${params.length}`);
    }
    if (errorMessage !== undefined) {
      params.push(errorMessage);
      sets.push(`error_message = $${params.length}`);
    }
    if (completedAt !== undefined) {
      params.push(completedAt);
      sets.push(`completed_at = $${params.length}`);
    } else if (
      appliedState === JOB_STATES.COMPLETED ||
      appliedState === JOB_STATES.CANCELLED
    ) {
      sets.push('completed_at = COALESCE(completed_at, NOW())');
    }

    const updRes = await client.query(
      `UPDATE download_jobs SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      params
    );

    const eventId = crypto.randomUUID();
    await client.query(
      `INSERT INTO job_events (id, job_id, user_id, seq_num, event_type, payload_json)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        eventId,
        jobId,
        effectiveUserId,
        nextSeq,
        eventType,
        JSON.stringify({ ...payload, status: appliedState }),
      ]
    );

    await client.query('COMMIT');
    return {
      job: updRes.rows[0],
      event: {
        id: `${jobId}:${nextSeq}`,
        seq: nextSeq,
        type: eventType,
        payload: { ...payload, status: appliedState },
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Append a progress or item event without changing the parent job state.
 */
export async function appendDurableJobEvent(
  pool,
  { jobId, userId, eventType, payload }
) {
  if (!pool) return null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const seqRes = await client.query(
      'SELECT COALESCE(MAX(seq_num), 0)::int AS max_seq FROM job_events WHERE job_id = $1',
      [jobId]
    );
    const nextSeq = Number(seqRes.rows[0]?.max_seq || 0) + 1;
    await client.query(
      `INSERT INTO job_events (id, job_id, user_id, seq_num, event_type, payload_json)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [crypto.randomUUID(), jobId, userId, nextSeq, eventType, JSON.stringify(payload || {})]
    );
    await client.query('COMMIT');
    return { id: `${jobId}:${nextSeq}`, seq: nextSeq, type: eventType, payload };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Fetch durable job events from PostgreSQL for SSE Last-Event-ID replay.
 */
export async function listJobEventsAfter(pool, userId, jobId, afterSeq = 0, limit = 200) {
  if (!pool) return [];
  const res = await pool.query(
    `SELECT seq_num, event_type, payload_json, created_at
     FROM job_events
     WHERE job_id = $1 AND user_id = $2 AND seq_num > $3
     ORDER BY seq_num ASC
     LIMIT $4`,
    [jobId, userId, Math.max(0, Number(afterSeq) || 0), limit]
  );
  return res.rows.map((row) => ({
    id: `${jobId}:${row.seq_num}`,
    seq: Number(row.seq_num),
    type: row.event_type,
    payload:
      typeof row.payload_json === 'string'
        ? JSON.parse(row.payload_json)
        : row.payload_json,
    ts: row.created_at,
  }));
}

/**
 * Enqueue a persisted job onto BullMQ using job.id as idempotent BullMQ jobId.
 * Falls back cleanly if Redis/BullMQ is temporarily unavailable so the outbox reconciler can retry.
 */
export async function enqueueJobWithOutbox(
  queueRegistry,
  {
    queueName = QUEUE_NAMES.MEDIA_ACQUISITION,
    jobName = 'process-download-job',
    jobRecord,
    data = {},
    opts = {},
  }
) {
  if (!queueRegistry) {
    return { enqueued: false, reason: 'queue_unconfigured' };
  }
  const bullJobId = String(jobRecord?.id || opts.jobId || crypto.randomUUID());
  try {
    const bullJob = await queueRegistry.enqueue(
      queueName,
      jobName,
      {
        jobId: bullJobId,
        userId: jobRecord?.user_id || data.userId,
        ...data,
      },
      {
        ...opts,
        jobId: bullJobId,
      }
    );
    return { enqueued: true, bullJobId: bullJob?.id || bullJobId };
  } catch (err) {
    return {
      enqueued: false,
      reason: 'enqueue_failed',
      error: err.message,
      bullJobId,
    };
  }
}

/**
 * Reconcile PostgreSQL download_jobs stuck in `queued` without an active BullMQ entry.
 */
export async function reconcilePendingJobs({
  pool,
  queueRegistry,
  queueName = QUEUE_NAMES.MEDIA_ACQUISITION,
  minAgeSeconds = 5,
  limit = 50,
  buildPayload = null,
}) {
  if (!pool || !queueRegistry) return { scanned: 0, requeued: 0, skipped: 0 };

  const cutoff = new Date(Date.now() - Math.max(0, minAgeSeconds) * 1000).toISOString();
  const res = await pool.query(
    `SELECT * FROM download_jobs
     WHERE status = $1 AND updated_at <= $2
     ORDER BY created_at ASC
     LIMIT $3`,
    [JOB_STATES.QUEUED, cutoff, Math.min(200, Math.max(1, limit))]
  );

  const queue = queueRegistry.get(queueName);
  let requeued = 0;
  let skipped = 0;

  for (const job of res.rows) {
    const existing = queue && typeof queue.getJob === 'function'
      ? await queue.getJob(String(job.id)).catch(() => null)
      : null;

    if (existing) {
      skipped += 1;
      continue;
    }

    const extraData = typeof buildPayload === 'function' ? await buildPayload(job) : {};
    const outcome = await enqueueJobWithOutbox(queueRegistry, {
      queueName,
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
        ...extraData,
      },
    });
    if (outcome.enqueued) {
      requeued += 1;
    }
  }

  return { scanned: res.rows.length, requeued, skipped };
}
