import crypto from 'node:crypto';
import { sanitizeFileName, ValidationError } from '@spodown/shared';

export const STORAGE_PREFIXES = Object.freeze({
  PRIVATE_MEDIA: 'private-media',
  ARTWORK_CACHE: 'artwork-cache',
  TEMPORARY_JOBS: 'temporary-jobs',
  EXPORTS: 'exports',
  BACKUPS: 'backups',
});

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{8,128}$/;
const SAFE_EXT_RE = /^[a-zA-Z0-9]{2,8}$/;

function assertSafeId(value, label) {
  const s = String(value || '').trim();
  if (!SAFE_ID_RE.test(s)) {
    throw new ValidationError(`Invalid ${label} identifier for storage key.`);
  }
  return s;
}

function normalizeExt(ext, fallback = 'bin') {
  const clean = String(ext || fallback).replace(/^\./, '').toLowerCase();
  if (!SAFE_EXT_RE.test(clean)) {
    throw new ValidationError(`Invalid file extension for storage key: ${ext}`);
  }
  return clean;
}

export function buildPrivateMediaKey(userId, mediaId = crypto.randomUUID(), ext = 'mp3') {
  const uid = assertSafeId(userId, 'userId');
  const mid = assertSafeId(mediaId, 'mediaId');
  return `${STORAGE_PREFIXES.PRIVATE_MEDIA}/${uid}/${mid}.${normalizeExt(ext, 'mp3')}`;
}

export function buildMediaVariantKey(
  userId,
  mediaId,
  variantType = 'trimmed',
  ext = 'mp3'
) {
  const uid = assertSafeId(userId, 'userId');
  const mid = assertSafeId(mediaId, 'mediaId');
  const variant = assertSafeId(variantType, 'variantType');
  return `${STORAGE_PREFIXES.PRIVATE_MEDIA}/${uid}/variants/${mid}-${variant}.${normalizeExt(ext, 'mp3')}`;
}

export function buildArtworkCacheKey(artworkId = crypto.randomUUID(), ext = 'jpg') {
  const aid = assertSafeId(artworkId, 'artworkId');
  return `${STORAGE_PREFIXES.ARTWORK_CACHE}/${aid}.${normalizeExt(ext, 'jpg')}`;
}

export function buildTemporaryJobKey(jobId, artifactId = crypto.randomUUID(), ext = 'tmp') {
  const jid = assertSafeId(jobId, 'jobId');
  const aid = assertSafeId(artifactId, 'artifactId');
  return `${STORAGE_PREFIXES.TEMPORARY_JOBS}/${jid}/${aid}.${normalizeExt(ext, 'tmp')}`;
}

export function buildExportZipKey(userId, exportId = crypto.randomUUID()) {
  const uid = assertSafeId(userId, 'userId');
  const eid = assertSafeId(exportId, 'exportId');
  return `${STORAGE_PREFIXES.EXPORTS}/${uid}/${eid}.zip`;
}

export function buildBackupKey(backupId = crypto.randomUUID(), ext = 'json') {
  const bid = assertSafeId(backupId, 'backupId');
  return `${STORAGE_PREFIXES.BACKUPS}/${bid}.${normalizeExt(ext, 'json')}`;
}

export function buildContentDisposition(rawName, ext = 'mp3', disposition = 'attachment') {
  const mode = disposition === 'inline' ? 'inline' : 'attachment';
  const base = sanitizeFileName(rawName || 'track').replace(/\.[^.]+$/, '') || 'track';
  const safeExt = normalizeExt(ext, 'mp3');
  const filename = `${base}.${safeExt}`;
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `${mode}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
