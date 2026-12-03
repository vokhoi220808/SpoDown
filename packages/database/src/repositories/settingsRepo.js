import crypto from 'node:crypto';
import { validateMediaOptions } from '@spodown/shared';

export async function ensureProfile(pool, { id, email = null, displayName = 'User', role = 'user' }) {
  await pool.query(
    `INSERT INTO profiles (id, email, display_name, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET
       email = COALESCE(EXCLUDED.email, profiles.email),
       updated_at = NOW()`,
    [id, email, displayName, role]
  );

  await pool.query(
    `INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [id]
  );

  const res = await pool.query(
    `SELECT id, email, display_name, role, quota_daily_jobs, quota_storage_bytes, created_at
     FROM profiles WHERE id = $1 AND deleted_at IS NULL`,
    [id]
  );
  return res.rows[0] || null;
}

export async function getUserSettings(pool, userId) {
  const res = await pool.query(
    `SELECT user_id, audio_format, bitrate, file_template, folder_structure,
            embed_lyrics, normalize_audio, theme, updated_at
     FROM user_settings WHERE user_id = $1`,
    [userId]
  );
  return res.rows[0] || null;
}

export async function updateUserSettings(pool, userId, input = {}) {
  const current = (await getUserSettings(pool, userId)) || {
    audio_format: 'mp3',
    bitrate: '192',
    file_template: '{index} - {artist} - {title}',
    folder_structure: 'flat',
    embed_lyrics: true,
    normalize_audio: false,
    theme: 'spotify',
  };

  const validated = validateMediaOptions({
    audioFormat: input.audioFormat ?? current.audio_format,
    bitrate: input.bitrate ?? current.bitrate,
    fileTemplate: input.fileTemplate ?? current.file_template,
    folderStructure: input.folderStructure ?? current.folder_structure,
    embedLyrics: input.embedLyrics ?? current.embed_lyrics,
    normalizeAudio: input.normalizeAudio ?? current.normalize_audio,
  });

  const theme = String(input.theme || current.theme || 'spotify').slice(0, 32);

  const res = await pool.query(
    `INSERT INTO user_settings (
       user_id, audio_format, bitrate, file_template, folder_structure,
       embed_lyrics, normalize_audio, theme, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       audio_format = EXCLUDED.audio_format,
       bitrate = EXCLUDED.bitrate,
       file_template = EXCLUDED.file_template,
       folder_structure = EXCLUDED.folder_structure,
       embed_lyrics = EXCLUDED.embed_lyrics,
       normalize_audio = EXCLUDED.normalize_audio,
       theme = EXCLUDED.theme,
       updated_at = NOW()
     RETURNING *`,
    [
      userId,
      validated.audioFormat,
      validated.bitrate,
      validated.fileTemplate,
      validated.folderStructure,
      validated.embedLyrics,
      validated.normalizeAudio,
      theme,
    ]
  );
  return res.rows[0];
}

export async function recordAuditLog(
  pool,
  { actorUserId = null, action, resourceType, resourceId = null, requestId = null, ipAddress = null, metadata = null }
) {
  await pool.query(
    `INSERT INTO audit_logs (id, actor_user_id, action, resource_type, resource_id, request_id, ip_address, metadata_json)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      crypto.randomUUID(),
      actorUserId,
      action,
      resourceType,
      resourceId ? String(resourceId) : null,
      requestId,
      ipAddress,
      metadata ? JSON.stringify(metadata) : null,
    ]
  );
}
