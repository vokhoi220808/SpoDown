import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  addTrackToPlaylist,
  closeDbPool,
  createDbPool,
  createTrackWithMedia,
  createUserPlaylist,
  ensureProfile,
  normalizeTrackKey,
  runMigrations,
  toggleUserFavorite,
  updateUserSettings,
  upsertWatchedSource,
  withTransaction,
} from '@spodown/database';

function deterministicUuid(seed) {
  const hash = crypto.createHash('sha256').update(String(seed)).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return { ok: true, data: JSON.parse(raw), raw };
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: true, data: fallback, missing: true };
    return { ok: false, error: err.message, data: fallback };
  }
}

async function createVerifiedBackup(dataDir, backupRoot) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destDir = path.join(backupRoot, stamp);
  await fs.mkdir(destDir, { recursive: true });

  const files = ['library.json', 'collections.json', 'watched.json', 'config.json'];
  const backedUp = [];

  for (const file of files) {
    const src = path.join(dataDir, file);
    try {
      const content = await fs.readFile(src);
      const dest = path.join(destDir, file);
      await fs.writeFile(dest, content);
      const verify = await fs.readFile(dest);
      if (!content.equals(verify)) {
        throw new Error(`Backup checksum verification failed for ${file}`);
      }
      backedUp.push(file);
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }

  return { backupDir: destDir, files: backedUp };
}

async function quarantineRecord(client, sourceFile, rawRecord, reason) {
  await client.query(
    `INSERT INTO legacy_migration_quarantine (id, source_file, raw_record_json, reason)
     VALUES ($1, $2, $3, $4)`,
    [crypto.randomUUID(), sourceFile, JSON.stringify(rawRecord), reason]
  );
}

/**
 * Migrate legacy data/*.json files into PostgreSQL transactionally with backup,
 * quarantine for orphaned/malformed records, duplicate detection, and verification report.
 */
export async function migrateLegacyJsonToPg({
  pool,
  dataDir = path.resolve(process.cwd(), 'data'),
  backupRoot = path.join(dataDir, 'backups'),
  ownerUserId = deterministicUuid('legacy-owner'),
  ownerEmail = 'owner@spodown.local',
  ownerDisplayName = 'Legacy Owner',
} = {}) {
  const backup = await createVerifiedBackup(dataDir, backupRoot);

  const libRes = await readJsonSafe(path.join(dataDir, 'library.json'), []);
  const colRes = await readJsonSafe(path.join(dataDir, 'collections.json'), {
    favorites: [],
    playlists: [],
  });
  const watchRes = await readJsonSafe(path.join(dataDir, 'watched.json'), []);
  const cfgRes = await readJsonSafe(path.join(dataDir, 'config.json'), {});

  const report = {
    startedAt: new Date().toISOString(),
    backup,
    ownerUserId,
    counts: {
      libraryEntriesInput: Array.isArray(libRes.data) ? libRes.data.length : 0,
      tracksImported: 0,
      playlistsImported: 0,
      favoritesImported: 0,
      watchedImported: 0,
      quarantined: 0,
      duplicatesDetected: 0,
    },
    idMaps: {
      tracks: {},
      playlists: {},
    },
    quarantinedItems: [],
  };

  await withTransaction(pool, async (tx) => {
    await ensureProfile(tx, {
      id: ownerUserId,
      email: ownerEmail,
      displayName: ownerDisplayName,
      role: 'owner',
    });

    // 1. Migrate non-secret user preferences from config.json
    if (cfgRes.ok && cfgRes.data && typeof cfgRes.data === 'object') {
      await updateUserSettings(tx, ownerUserId, {
        audioFormat: cfgRes.data.audioFormat,
        bitrate: cfgRes.data.bitrate,
        fileTemplate: cfgRes.data.fileTemplate,
        folderStructure: cfgRes.data.folderStructure,
        embedLyrics: cfgRes.data.embedLyrics,
        normalizeAudio: cfgRes.data.normalizeAudio,
      });
    } else if (!cfgRes.ok) {
      await quarantineRecord(tx, 'config.json', { error: cfgRes.error }, 'Malformed JSON');
      report.counts.quarantined++;
    }

    const seenTrackNorm = new Set();

    // 2. Migrate library.json entries & tracks
    if (!libRes.ok || !Array.isArray(libRes.data)) {
      await quarantineRecord(tx, 'library.json', libRes.data, 'Invalid library.json array');
      report.counts.quarantined++;
    } else {
      for (const entry of libRes.data) {
        if (!entry?.entryId || !Array.isArray(entry.tracks)) {
          await quarantineRecord(tx, 'library.json', entry, 'Missing entryId or tracks array');
          report.counts.quarantined++;
          report.quarantinedItems.push({ source: 'library.json', reason: 'Missing entryId/tracks' });
          continue;
        }

        const importedPlId = deterministicUuid(`entry:${entry.entryId}`);
        await createUserPlaylist(tx, ownerUserId, {
          id: importedPlId,
          name: entry.playlist?.name || 'Imported Playlist',
          sourceType: 'imported',
          externalUrl: entry.playlist?.url || null,
          coverUrl: entry.playlist?.coverUrl || null,
        });
        report.counts.playlistsImported++;
        report.idMaps.playlists[entry.entryId] = importedPlId;

        for (const t of entry.tracks) {
          if (!t?.title || !t?.fileName) {
            await quarantineRecord(tx, 'library.json', t, 'Malformed track missing title or fileName');
            report.counts.quarantined++;
            report.quarantinedItems.push({ source: 'library.json', reason: 'Missing title/fileName' });
            continue;
          }

          const legacyKey = `${entry.entryId}::${t.fileName}`;
          const trackId = deterministicUuid(`track:${legacyKey}`);
          const mediaId = deterministicUuid(`media:${legacyKey}`);
          const norm = normalizeTrackKey(t.artist || 'Unknown', t.title);
          if (seenTrackNorm.has(norm)) report.counts.duplicatesDetected++;
          seenTrackNorm.add(norm);

          const ext = path.extname(t.fileName).replace('.', '').toLowerCase();
          const format = ['mp3', 'm4a', 'flac', 'wav'].includes(ext) ? ext : 'mp3';

          await createTrackWithMedia(tx, ownerUserId, {
            trackId,
            mediaId,
            externalSource: entry.playlist?.platform || 'spotify',
            externalTrackId: t.id || null,
            title: t.title,
            artistName: t.artist || 'Unknown Artist',
            albumName: t.album || entry.playlist?.name || 'Playlist',
            durationMs: Number(t.durationMs) || 0,
            coverUrl: t.coverUrl || entry.playlist?.coverUrl || null,
            objectKey: `legacy/${ownerUserId}/${mediaId}.${format}`,
            originalFilename: t.fileName,
            format,
            sizeBytes: Number(t.sizeBytes) || 0,
            hasEmbeddedLyrics: Boolean(t.hasLyrics),
          });

          await addTrackToPlaylist(tx, ownerUserId, importedPlId, trackId, mediaId);
          report.idMaps.tracks[legacyKey] = { trackId, mediaId };
          report.counts.tracksImported++;
        }
      }
    }

    // 3. Migrate collections.json (favorites + custom playlists)
    if (!colRes.ok || typeof colRes.data !== 'object') {
      await quarantineRecord(tx, 'collections.json', colRes.data, 'Invalid collections.json');
      report.counts.quarantined++;
    } else {
      for (const favKey of colRes.data.favorites || []) {
        const mapped = report.idMaps.tracks[favKey];
        if (!mapped) {
          await quarantineRecord(
            tx,
            'collections.json',
            { favoriteKey: favKey },
            'Orphaned favorite referencing missing track in library.json'
          );
          report.counts.quarantined++;
          report.quarantinedItems.push({ source: 'collections.json', favoriteKey: favKey });
          continue;
        }
        await toggleUserFavorite(tx, ownerUserId, mapped.trackId);
        report.counts.favoritesImported++;
      }

      for (const pl of colRes.data.playlists || []) {
        if (!pl?.id || !pl?.name) {
          await quarantineRecord(tx, 'collections.json', pl, 'Malformed custom playlist');
          report.counts.quarantined++;
          continue;
        }
        const plUuid = deterministicUuid(`custom-pl:${pl.id}`);
        await createUserPlaylist(tx, ownerUserId, {
          id: plUuid,
          name: pl.name,
          sourceType: 'manual',
        });
        report.counts.playlistsImported++;
        report.idMaps.playlists[pl.id] = plUuid;

        for (const item of pl.items || []) {
          const itemKey = `${item.entryId}::${item.fileName}`;
          const mapped = report.idMaps.tracks[itemKey];
          if (!mapped) {
            await quarantineRecord(
              tx,
              'collections.json',
              { playlistId: pl.id, item },
              'Orphaned playlist item referencing missing track'
            );
            report.counts.quarantined++;
            continue;
          }
          await addTrackToPlaylist(tx, ownerUserId, plUuid, mapped.trackId, mapped.mediaId);
        }
      }
    }

    // 4. Migrate watched.json
    if (!watchRes.ok || !Array.isArray(watchRes.data)) {
      await quarantineRecord(tx, 'watched.json', watchRes.data, 'Invalid watched.json');
      report.counts.quarantined++;
    } else {
      for (const w of watchRes.data) {
        if (!w?.url || !w?.name) {
          await quarantineRecord(tx, 'watched.json', w, 'Malformed watched playlist');
          report.counts.quarantined++;
          continue;
        }
        await upsertWatchedSource(tx, ownerUserId, {
          id: deterministicUuid(`watched:${w.watchId || w.url}`),
          sourceUrl: w.url,
          platform: w.platform || 'spotify',
          name: w.name,
          coverUrl: w.coverUrl || null,
          bitrate: w.bitrate || '192',
          audioFormat: w.audioFormat || 'mp3',
          normalizeAudio: Boolean(w.normalizeAudio),
          knownTrackIds: Array.isArray(w.knownTrackIds) ? w.knownTrackIds : [],
        });
        report.counts.watchedImported++;
      }
    }
  });

  // 5. Post-migration count verification
  const trackVerify = await pool.query(
    'SELECT COUNT(*)::int AS cnt FROM tracks WHERE user_id = $1 AND deleted_at IS NULL',
    [ownerUserId]
  );
  const plVerify = await pool.query(
    'SELECT COUNT(*)::int AS cnt FROM playlists WHERE user_id = $1 AND deleted_at IS NULL',
    [ownerUserId]
  );

  report.verifiedDbCounts = {
    tracks: Number(trackVerify.rows[0]?.cnt || 0),
    playlists: Number(plVerify.rows[0]?.cnt || 0),
  };
  report.finishedAt = new Date().toISOString();
  return report;
}

export async function rollbackLegacyMigration(pool, ownerUserId) {
  await withTransaction(pool, async (tx) => {
    await tx.query('DELETE FROM profiles WHERE id = $1', [ownerUserId]);
    await tx.query('DELETE FROM legacy_migration_quarantine');
  });
}

// CLI execution entrypoint
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pool = createDbPool();
  if (!pool) {
    console.error('DATABASE_URL is required to run migration.');
    process.exit(1);
  }
  try {
    await runMigrations(pool);
    const report = await migrateLegacyJsonToPg({ pool });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await closeDbPool();
  }
}
