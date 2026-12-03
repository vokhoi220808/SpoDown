-- 002_rls_policies.sql
-- Supabase Row Level Security (RLS) policies for strict multi-user isolation.

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE playlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE download_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE watched_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_grants ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_self_select ON profiles
  FOR SELECT USING (auth.uid() = id);

CREATE POLICY profiles_self_update ON profiles
  FOR UPDATE USING (auth.uid() = id);

CREATE POLICY user_settings_owner_all ON user_settings
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY tracks_owner_all ON tracks
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY media_files_owner_all ON media_files
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY media_variants_owner_all ON media_variants
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY playlists_owner_all ON playlists
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY playlist_items_owner_all ON playlist_items
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM playlists p
      WHERE p.id = playlist_items.playlist_id AND p.user_id = auth.uid()
    )
  );

CREATE POLICY favorites_owner_all ON favorites
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY download_jobs_owner_all ON download_jobs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY job_items_owner_all ON job_items
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY job_events_owner_select ON job_events
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY watched_sources_owner_all ON watched_sources
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY sync_runs_owner_select ON sync_runs
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY share_links_owner_all ON share_links
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY access_grants_grantee_select ON access_grants
  FOR SELECT USING (auth.uid() = grantee_user_id);
