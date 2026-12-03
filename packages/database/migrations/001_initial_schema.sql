-- 001_initial_schema.sql
-- SpoDown Studio Pro 2.0 — Core PostgreSQL Schema (Supabase compatible)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY,
  email TEXT UNIQUE,
  display_name TEXT NOT NULL DEFAULT 'User',
  role TEXT NOT NULL DEFAULT 'user'
    CHECK (role IN ('guest', 'user', 'moderator', 'admin', 'owner')),
  quota_daily_jobs INTEGER NOT NULL DEFAULT 25 CHECK (quota_daily_jobs >= 0),
  quota_storage_bytes BIGINT NOT NULL DEFAULT 2147483648 CHECK (quota_storage_bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  audio_format TEXT NOT NULL DEFAULT 'mp3' CHECK (audio_format IN ('mp3', 'm4a', 'flac', 'wav')),
  bitrate TEXT NOT NULL DEFAULT '192' CHECK (bitrate IN ('128', '192', '256', '320')),
  file_template TEXT NOT NULL DEFAULT '{index} - {artist} - {title}',
  folder_structure TEXT NOT NULL DEFAULT 'flat'
    CHECK (folder_structure IN ('flat', 'artist', 'album', 'artist-album')),
  embed_lyrics BOOLEAN NOT NULL DEFAULT TRUE,
  normalize_audio BOOLEAN NOT NULL DEFAULT FALSE,
  theme TEXT NOT NULL DEFAULT 'spotify',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS artists (
  id UUID PRIMARY KEY,
  external_source TEXT NOT NULL DEFAULT 'local',
  external_id TEXT,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (external_source, external_id)
);

CREATE TABLE IF NOT EXISTS albums (
  id UUID PRIMARY KEY,
  artist_id UUID REFERENCES artists(id) ON DELETE SET NULL,
  external_source TEXT NOT NULL DEFAULT 'local',
  external_id TEXT,
  title TEXT NOT NULL,
  cover_url TEXT,
  release_year INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (external_source, external_id)
);

CREATE TABLE IF NOT EXISTS tracks (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  artist_id UUID REFERENCES artists(id) ON DELETE SET NULL,
  album_id UUID REFERENCES albums(id) ON DELETE SET NULL,
  external_source TEXT NOT NULL DEFAULT 'local',
  external_track_id TEXT,
  title TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  album_name TEXT NOT NULL DEFAULT 'Playlist',
  normalized_key TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  preview_url TEXT,
  cover_url TEXT,
  lyrics_plain TEXT,
  lyrics_synced TEXT,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_tracks_user_created ON tracks (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_user_norm ON tracks (user_id, normalized_key);

CREATE TABLE IF NOT EXISTS media_files (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'private-media',
  object_key TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('mp3', 'm4a', 'flac', 'wav')),
  codec TEXT,
  bitrate_kbps INTEGER,
  sample_rate_hz INTEGER,
  channels TEXT,
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  checksum_sha256 TEXT,
  is_lossless_origin BOOLEAN NOT NULL DEFAULT FALSE,
  has_embedded_lyrics BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_media_files_user ON media_files (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_files_track ON media_files (track_id);

CREATE TABLE IF NOT EXISTS media_variants (
  id UUID PRIMARY KEY,
  media_file_id UUID NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  variant_type TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  format TEXT NOT NULL CHECK (format IN ('mp3', 'm4a', 'flac', 'wav')),
  bitrate_kbps INTEGER,
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS playlists (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'imported')),
  external_url TEXT,
  cover_url TEXT,
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_playlists_user ON playlists (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS playlist_items (
  id UUID PRIMARY KEY,
  playlist_id UUID NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  media_file_id UUID REFERENCES media_files(id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (playlist_id, track_id)
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, track_id)
);

CREATE TABLE IF NOT EXISTS download_jobs (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  idempotency_key TEXT,
  source_url TEXT NOT NULL,
  source_platform TEXT NOT NULL DEFAULT 'spotify',
  collection_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN (
      'queued', 'resolving', 'downloading', 'processing', 'tagging',
      'verifying', 'uploading', 'completed', 'retry_wait', 'paused',
      'cancelling', 'cancelled', 'failed'
    )),
  audio_format TEXT NOT NULL DEFAULT 'mp3' CHECK (audio_format IN ('mp3', 'm4a', 'flac', 'wav')),
  bitrate TEXT NOT NULL DEFAULT '192',
  file_template TEXT NOT NULL DEFAULT '{index} - {artist} - {title}',
  folder_structure TEXT NOT NULL DEFAULT 'flat',
  embed_lyrics BOOLEAN NOT NULL DEFAULT TRUE,
  normalize_audio BOOLEAN NOT NULL DEFAULT FALSE,
  total_items INTEGER NOT NULL DEFAULT 0 CHECK (total_items >= 0),
  completed_items INTEGER NOT NULL DEFAULT 0 CHECK (completed_items >= 0),
  failed_items INTEGER NOT NULL DEFAULT 0 CHECK (failed_items >= 0),
  error_message TEXT,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_jobs_user_created ON download_jobs (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS job_items (
  id UUID PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES download_jobs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  track_index INTEGER NOT NULL,
  external_track_id TEXT,
  title TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  album_name TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued',
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  media_file_id UUID REFERENCES media_files(id) ON DELETE SET NULL,
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_items_job ON job_items (job_id, track_index);

CREATE TABLE IF NOT EXISTS job_events (
  id UUID PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES download_jobs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  seq_num INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (job_id, seq_num)
);

CREATE TABLE IF NOT EXISTS watched_sources (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'spotify',
  name TEXT NOT NULL,
  cover_url TEXT,
  bitrate TEXT NOT NULL DEFAULT '192',
  audio_format TEXT NOT NULL DEFAULT 'mp3',
  normalize_audio BOOLEAN NOT NULL DEFAULT FALSE,
  known_track_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (user_id, source_url)
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id UUID PRIMARY KEY,
  watched_source_id UUID NOT NULL REFERENCES watched_sources(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  new_tracks_found INTEGER NOT NULL DEFAULT 0,
  download_job_id UUID REFERENCES download_jobs(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS share_links (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('playlist', 'media_file', 'job')),
  resource_id UUID NOT NULL,
  token TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS access_grants (
  id UUID PRIMARY KEY,
  share_link_id UUID NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
  grantee_user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'download')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (share_link_id, grantee_user_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY,
  actor_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  request_id TEXT,
  ip_address TEXT,
  metadata_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs (actor_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS legacy_migration_quarantine (
  id UUID PRIMARY KEY,
  source_file TEXT NOT NULL,
  raw_record_json JSONB NOT NULL,
  reason TEXT NOT NULL,
  migrated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
