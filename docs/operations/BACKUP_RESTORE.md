# Database & Object Storage Backup / Restore Runbook

## 1. Automated Logical Backup (PostgreSQL + R2)

- **Script:** `scripts/backup-restore-db.js`
- Captures all core tables (`profiles`, `user_settings`, `tracks`, `media_files`, `media_variants`, `playlists`, `playlist_items`, `favorites`, `download_jobs`, `job_items`, `watched_sources`, `sync_runs`) inside a single `BEGIN ... COMMIT` transaction.
- Computes a canonical SHA-256 digest (`digestSha256`) over exported table rows and optionally uploads the archive to Cloudflare R2 under `backups/<backupId>.json`.

### CLI Usage

```bash
# Export backup snapshot to file
node scripts/backup-restore-db.js backup ./backups/daily-snapshot.json

# Restore into clean staging DB (verifies SHA-256 digest before writing)
node scripts/backup-restore-db.js restore ./backups/daily-snapshot.json --truncate
```

## 2. Recovery Verification Procedure

1. Never overwrite production directly before verifying snapshot checksum on an isolated staging DB.
2. Run migrations first (`packages/database/src/migrator.js`) on the recovery target database.
3. Run `restoreDatabaseBackup` and assert row counts match `snapshot.counts` and sample presigned URLs resolve against R2 `private-media/<userId>/...`.
4. Note: `private-media/` objects in Cloudflare R2 should have versioning / soft-delete grace window (`deleted_at`) before permanent lifecycle purge.
