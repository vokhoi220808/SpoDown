import crypto from 'node:crypto';
import { ConflictError, NotFoundError } from '@spodown/shared';

export function normalizeTrackKey(artist, title) {
  const clean = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, '')
      .replace(/[^a-z0-9\u00c0-\u1ef9]+/gi, ' ')
      .trim();
  return `${clean(artist)}::${clean(title)}`;
}

export async function createTrackWithMedia(
  pool,
  userId,
  {
    trackId = crypto.randomUUID(),
    mediaId = crypto.randomUUID(),
    externalSource = 'local',
    externalTrackId = null,
    title,
    artistName,
    albumName = 'Playlist',
    durationMs = 0,
    previewUrl = null,
    coverUrl = null,
    lyricsPlain = null,
    lyricsSynced = null,
    storageBucket = 'private-media',
    objectKey,
    originalFilename,
    format = 'mp3',
    codec = null,
    bitrateKbps = null,
    sampleRateHz = null,
    channels = null,
    sizeBytes = 0,
    checksumSha256 = null,
    isLosslessOrigin = false,
    hasEmbeddedLyrics = false,
  }
) {
  const normKey = normalizeTrackKey(artistName, title);
  await pool.query(
    `INSERT INTO tracks (
       id, user_id, external_source, external_track_id, title, artist_name, album_name,
       normalized_key, duration_ms, preview_url, cover_url, lyrics_plain, lyrics_synced
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      trackId,
      userId,
      externalSource,
      externalTrackId,
      title,
      artistName,
      albumName,
      normKey,
      durationMs,
      previewUrl,
      coverUrl,
      lyricsPlain,
      lyricsSynced,
    ]
  );

  await pool.query(
    `INSERT INTO media_files (
       id, user_id, track_id, storage_bucket, object_key, original_filename, format,
       codec, bitrate_kbps, sample_rate_hz, channels, size_bytes, checksum_sha256,
       is_lossless_origin, has_embedded_lyrics
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [
      mediaId,
      userId,
      trackId,
      storageBucket,
      objectKey,
      originalFilename,
      format,
      codec,
      bitrateKbps,
      sampleRateHz,
      channels,
      sizeBytes,
      checksumSha256,
      isLosslessOrigin,
      hasEmbeddedLyrics,
    ]
  );

  return { trackId, mediaId };
}

export async function listUserTracks(
  pool,
  userId,
  { search = '', limit = 50, offset = 0 } = {}
) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const q = String(search || '').trim();

  const params = [userId];
  let where = 't.user_id = $1 AND t.deleted_at IS NULL';
  if (q) {
    params.push(`%${q.toLowerCase()}%`);
    where += ` AND (LOWER(t.title) LIKE $2 OR LOWER(t.artist_name) LIKE $2 OR LOWER(t.album_name) LIKE $2)`;
  }

  params.push(safeLimit, safeOffset);
  const limitIdx = params.length - 1;
  const offsetIdx = params.length;

  const res = await pool.query(
    `SELECT t.id, t.title, t.artist_name, t.album_name, t.duration_ms, t.cover_url,
            t.preview_url, t.version_num, t.created_at,
            m.id AS media_id, m.object_key, m.original_filename, m.format, m.bitrate_kbps,
            m.size_bytes, m.has_embedded_lyrics
     FROM tracks t
     LEFT JOIN media_files m ON m.track_id = t.id AND m.deleted_at IS NULL
     WHERE ${where}
     ORDER BY t.created_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    params
  );

  return res.rows;
}

export async function getUserMediaFile(pool, userId, mediaId) {
  const res = await pool.query(
    `SELECT m.*, t.title, t.artist_name, t.album_name
     FROM media_files m
     JOIN tracks t ON t.id = m.track_id
     WHERE m.id = $1 AND m.user_id = $2 AND m.deleted_at IS NULL AND t.deleted_at IS NULL`,
    [mediaId, userId]
  );
  return res.rows[0] || null;
}

export async function updateTrackMetadata(
  pool,
  userId,
  trackId,
  { title, artistName, albumName, lyricsPlain, expectedVersion }
) {
  const existing = await pool.query(
    'SELECT id, title, artist_name, album_name, lyrics_plain, version_num FROM tracks WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL',
    [trackId, userId]
  );
  const row = existing.rows[0];
  if (!row) throw new NotFoundError('Không tìm thấy bài hát.');

  if (expectedVersion !== undefined && Number(expectedVersion) !== row.version_num) {
    throw new ConflictError('Bài hát đã bị sửa đổi bởi phiên khác. Vui lòng tải lại.');
  }

  const nextTitle = title !== undefined ? String(title) : row.title;
  const nextArtist = artistName !== undefined ? String(artistName) : row.artist_name;
  const nextAlbum = albumName !== undefined ? String(albumName) : row.album_name;
  const nextLyrics = lyricsPlain !== undefined ? lyricsPlain : row.lyrics_plain;

  const updated = await pool.query(
    `UPDATE tracks
     SET title = $1, artist_name = $2, album_name = $3,
         normalized_key = $4, lyrics_plain = $5,
         version_num = version_num + 1, updated_at = NOW()
     WHERE id = $6 AND user_id = $7 AND version_num = $8 AND deleted_at IS NULL
     RETURNING *`,
    [
      nextTitle,
      nextArtist,
      nextAlbum,
      normalizeTrackKey(nextArtist, nextTitle),
      nextLyrics,
      trackId,
      userId,
      row.version_num,
    ]
  );

  if (updated.rowCount === 0) {
    throw new ConflictError('Xung đột cập nhật đồng thời.');
  }
  return updated.rows[0];
}

export async function softDeleteTrack(pool, userId, trackId) {
  const res = await pool.query(
    `UPDATE tracks SET deleted_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
     RETURNING id`,
    [trackId, userId]
  );
  if (res.rowCount === 0) return false;
  await pool.query(
    `UPDATE media_files SET deleted_at = NOW() WHERE track_id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [trackId, userId]
  );
  return true;
}

export async function findUserDuplicates(pool, userId) {
  const res = await pool.query(
    `SELECT t.id AS track_id, t.title, t.artist_name, t.album_name, t.normalized_key,
            COALESCE(m.size_bytes, 0) AS size_bytes, t.created_at
     FROM tracks t
     LEFT JOIN media_files m ON m.track_id = t.id AND m.deleted_at IS NULL
     WHERE t.user_id = $1 AND t.deleted_at IS NULL
     ORDER BY size_bytes DESC, t.created_at DESC`,
    [userId]
  );

  const byKey = new Map();
  for (const row of res.rows) {
    if (!byKey.has(row.normalized_key)) byKey.set(row.normalized_key, []);
    byKey.get(row.normalized_key).push(row);
  }

  const groups = [];
  for (const [key, items] of byKey.entries()) {
    if (items.length < 2) continue;
    groups.push({ key, keep: items[0], extras: items.slice(1) });
  }
  return groups;
}
