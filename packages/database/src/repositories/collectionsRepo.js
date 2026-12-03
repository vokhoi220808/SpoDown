import crypto from 'node:crypto';
import { ConflictError, NotFoundError } from '@spodown/shared';

export async function listUserPlaylists(pool, userId) {
  const res = await pool.query(
    `SELECT id, name, source_type, external_url, cover_url, is_public, version_num, created_at, updated_at
     FROM playlists
     WHERE user_id = $1 AND deleted_at IS NULL
     ORDER BY created_at DESC`,
    [userId]
  );
  return res.rows;
}

export async function createUserPlaylist(
  pool,
  userId,
  { id = crypto.randomUUID(), name, sourceType = 'manual', externalUrl = null, coverUrl = null }
) {
  const res = await pool.query(
    `INSERT INTO playlists (id, user_id, name, source_type, external_url, cover_url)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [id, userId, String(name).trim().slice(0, 120), sourceType, externalUrl, coverUrl]
  );
  return res.rows[0];
}

export async function getUserPlaylistWithItems(pool, userId, playlistId) {
  const plRes = await pool.query(
    `SELECT * FROM playlists WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [playlistId, userId]
  );
  const playlist = plRes.rows[0];
  if (!playlist) return null;

  const itemsRes = await pool.query(
    `SELECT pi.id AS item_id, pi.position, pi.added_at,
            t.id AS track_id, t.title, t.artist_name, t.album_name, t.duration_ms, t.cover_url,
            m.id AS media_id, m.original_filename, m.format, m.size_bytes
     FROM playlist_items pi
     JOIN tracks t ON t.id = pi.track_id AND t.deleted_at IS NULL
     LEFT JOIN media_files m ON m.id = pi.media_file_id AND m.deleted_at IS NULL
     WHERE pi.playlist_id = $1 AND t.user_id = $2
     ORDER BY pi.position ASC, pi.added_at ASC`,
    [playlistId, userId]
  );

  return { ...playlist, items: itemsRes.rows };
}

export async function addTrackToPlaylist(pool, userId, playlistId, trackId, mediaFileId = null) {
  const pl = await pool.query(
    'SELECT id, version_num FROM playlists WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL',
    [playlistId, userId]
  );
  if (pl.rowCount === 0) throw new NotFoundError('Không tìm thấy playlist.');

  const tr = await pool.query(
    'SELECT id FROM tracks WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL',
    [trackId, userId]
  );
  if (tr.rowCount === 0) throw new NotFoundError('Không tìm thấy bài hát.');

  const posRes = await pool.query(
    'SELECT COALESCE(MAX(position), 0) + 1 AS next_pos FROM playlist_items WHERE playlist_id = $1',
    [playlistId]
  );
  const nextPos = Number(posRes.rows[0]?.next_pos || 1);

  await pool.query(
    `INSERT INTO playlist_items (id, playlist_id, track_id, media_file_id, position)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (playlist_id, track_id) DO NOTHING`,
    [crypto.randomUUID(), playlistId, trackId, mediaFileId, nextPos]
  );
  return true;
}

export async function removeTrackFromPlaylist(pool, userId, playlistId, trackId) {
  const pl = await pool.query(
    'SELECT id FROM playlists WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL',
    [playlistId, userId]
  );
  if (pl.rowCount === 0) throw new NotFoundError('Không tìm thấy playlist.');
  const del = await pool.query(
    'DELETE FROM playlist_items WHERE playlist_id = $1 AND track_id = $2',
    [playlistId, trackId]
  );
  return del.rowCount > 0;
}

export async function softDeletePlaylist(pool, userId, playlistId, expectedVersion = undefined) {
  if (expectedVersion !== undefined) {
    const res = await pool.query(
      `UPDATE playlists SET deleted_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND version_num = $3 AND deleted_at IS NULL`,
      [playlistId, userId, Number(expectedVersion)]
    );
    if (res.rowCount === 0) throw new ConflictError('Playlist không tồn tại hoặc đã bị thay đổi.');
    return true;
  }

  const res = await pool.query(
    `UPDATE playlists SET deleted_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [playlistId, userId]
  );
  return res.rowCount > 0;
}

export async function toggleUserFavorite(pool, userId, trackId) {
  const tr = await pool.query(
    'SELECT id FROM tracks WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL',
    [trackId, userId]
  );
  if (tr.rowCount === 0) throw new NotFoundError('Không tìm thấy bài hát.');

  const existing = await pool.query(
    'SELECT 1 FROM favorites WHERE user_id = $1 AND track_id = $2',
    [userId, trackId]
  );
  if (existing.rowCount > 0) {
    await pool.query('DELETE FROM favorites WHERE user_id = $1 AND track_id = $2', [
      userId,
      trackId,
    ]);
    return { isFavorite: false };
  }
  await pool.query('INSERT INTO favorites (user_id, track_id) VALUES ($1, $2)', [
    userId,
    trackId,
  ]);
  return { isFavorite: true };
}

export async function listUserFavorites(pool, userId) {
  const res = await pool.query(
    `SELECT t.id AS track_id, t.title, t.artist_name, t.album_name, t.duration_ms, t.cover_url,
            f.created_at AS favorited_at
     FROM favorites f
     JOIN tracks t ON t.id = f.track_id AND t.deleted_at IS NULL
     WHERE f.user_id = $1 AND t.user_id = $1
     ORDER BY f.created_at DESC`,
    [userId]
  );
  return res.rows;
}

export async function upsertWatchedSource(
  pool,
  userId,
  { id = crypto.randomUUID(), sourceUrl, platform = 'spotify', name, coverUrl = null, bitrate = '192', audioFormat = 'mp3', normalizeAudio = false, knownTrackIds = [] }
) {
  const res = await pool.query(
    `INSERT INTO watched_sources (
       id, user_id, source_url, platform, name, cover_url, bitrate, audio_format,
       normalize_audio, known_track_ids_json, last_checked_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
     ON CONFLICT (user_id, source_url) DO UPDATE SET
       name = EXCLUDED.name,
       cover_url = EXCLUDED.cover_url,
       bitrate = EXCLUDED.bitrate,
       audio_format = EXCLUDED.audio_format,
       normalize_audio = EXCLUDED.normalize_audio,
       known_track_ids_json = EXCLUDED.known_track_ids_json,
       last_checked_at = NOW(),
       deleted_at = NULL
     RETURNING *`,
    [
      id,
      userId,
      sourceUrl,
      platform,
      name,
      coverUrl,
      bitrate,
      audioFormat,
      normalizeAudio,
      JSON.stringify(knownTrackIds),
    ]
  );
  return res.rows[0];
}

export async function listWatchedSources(pool, userId) {
  const res = await pool.query(
    `SELECT * FROM watched_sources WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC`,
    [userId]
  );
  return res.rows;
}
