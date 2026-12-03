import crypto from 'node:crypto';
import { ForbiddenError, NotFoundError, AppError } from '@spodown/shared';
import { buildContentDisposition, STORAGE_PREFIXES } from './keys.js';

const AUDIO_CONTENT_TYPES = Object.freeze({
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  wav: 'audio/wav',
  zip: 'application/zip',
});

export function getMimeTypeForFormat(format) {
  return AUDIO_CONTENT_TYPES[String(format || '').toLowerCase()] || 'application/octet-stream';
}

/**
 * Verify an uploaded object exists in object storage and matches expected non-zero byte count.
 */
export async function verifyUploadedObject({
  storageClient,
  bucket,
  key,
  expectedMinBytes = 1,
  expectedSizeBytes = null,
}) {
  if (!storageClient) {
    throw new AppError('Object storage chưa được cấu hình.', {
      statusCode: 503,
      code: 'STORAGE_UNAVAILABLE',
    });
  }
  const head = await storageClient.headObject({ bucket, key });
  if (!head || !head.exists || head.sizeBytes < expectedMinBytes) {
    throw new AppError('Tệp tải lên object storage rỗng hoặc không tồn tại.', {
      statusCode: 502,
      code: 'STORAGE_VERIFICATION_FAILED',
    });
  }
  if (
    expectedSizeBytes !== null &&
    expectedSizeBytes !== undefined &&
    Number(head.sizeBytes) !== Number(expectedSizeBytes)
  ) {
    throw new AppError('Kích thước tệp trên object storage không khớp.', {
      statusCode: 502,
      code: 'STORAGE_SIZE_MISMATCH',
    });
  }
  return head;
}

/**
 * Enforce DB ownership (or explicit non-revoked access grant) and issue a short-lived presigned R2 URL.
 */
export async function authorizeAndPresignMedia({
  pool,
  storageClient,
  userId,
  mediaId,
  disposition = 'attachment',
  expiresInSeconds = 300,
  requesterIp = null,
  requestId = null,
}) {
  if (!pool || !storageClient) {
    throw new AppError('Cloud media storage chưa sẵn sàng.', {
      statusCode: 503,
      code: 'CLOUD_STORAGE_UNAVAILABLE',
    });
  }

  const res = await pool.query(
    `SELECT mf.*, t.title, t.artist_name
     FROM media_files mf
     JOIN tracks t ON t.id = mf.track_id
     WHERE mf.id = $1 AND mf.deleted_at IS NULL AND t.deleted_at IS NULL`,
    [mediaId]
  );
  const media = res.rows[0];
  if (!media) {
    throw new NotFoundError('Không tìm thấy tệp âm thanh yêu cầu.');
  }

  if (media.user_id !== userId) {
    throw new ForbiddenError('Bạn không có quyền truy cập tệp âm thanh này.');
  }

  const downloadName = media.original_filename || `${media.artist_name} - ${media.title}`;
  const contentDisposition = buildContentDisposition(downloadName, media.format, disposition);
  const contentType = getMimeTypeForFormat(media.format);

  const signed = await storageClient.getPresignedDownloadUrl({
    bucket: media.storage_bucket || storageClient.bucket,
    key: media.object_key,
    expiresInSeconds,
    contentDisposition,
    contentType,
  });

  await pool
    .query(
      `INSERT INTO audit_logs (id, actor_user_id, action, resource_type, resource_id, request_id, ip_address, metadata_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        crypto.randomUUID(),
        userId,
        disposition === 'inline' ? 'media.presign_stream' : 'media.presign_download',
        'media_file',
        mediaId,
        requestId,
        requesterIp,
        JSON.stringify({ objectKey: media.object_key, format: media.format }),
      ]
    )
    .catch(() => {});

  return {
    mediaId: media.id,
    trackId: media.track_id,
    format: media.format,
    sizeBytes: Number(media.size_bytes || 0),
    url: signed.url,
    expiresAt: signed.expiresAt,
  };
}

/**
 * Authorize ownership and generate a presigned URL for an export ZIP or temp artifact.
 */
export async function authorizeAndPresignExport({
  storageClient,
  userId,
  objectKey,
  filename = 'spodown-export.zip',
  expiresInSeconds = 600,
}) {
  if (!storageClient) {
    throw new AppError('Cloud storage chưa sẵn sàng.', {
      statusCode: 503,
      code: 'CLOUD_STORAGE_UNAVAILABLE',
    });
  }
  const expectedPrefix = `${STORAGE_PREFIXES.EXPORTS}/${userId}/`;
  if (!String(objectKey || '').startsWith(expectedPrefix)) {
    throw new ForbiddenError('Không có quyền tải file export này.');
  }
  const contentDisposition = buildContentDisposition(filename, 'zip', 'attachment');
  return storageClient.getPresignedDownloadUrl({
    key: objectKey,
    expiresInSeconds,
    contentDisposition,
    contentType: AUDIO_CONTENT_TYPES.zip,
  });
}

/**
 * Delete temporary objects older than maxAgeMs under temporary-jobs/ or exports/.
 */
export async function purgeExpiredObjects({
  storageClient,
  prefix = STORAGE_PREFIXES.TEMPORARY_JOBS,
  maxAgeMs = 24 * 60 * 60 * 1000,
  nowMs = Date.now(),
}) {
  if (!storageClient) return { scanned: 0, deleted: 0 };
  const items = await storageClient.listPrefix({ prefix, maxKeys: 500 });
  let deleted = 0;
  for (const item of items) {
    const modifiedMs = item.lastModified ? new Date(item.lastModified).getTime() : 0;
    if (modifiedMs > 0 && nowMs - modifiedMs >= maxAgeMs) {
      await storageClient.deleteObject({ key: item.key });
      deleted += 1;
    }
  }
  return { scanned: items.length, deleted };
}
