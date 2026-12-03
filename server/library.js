import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const LIBRARY_PATH = path.join(DATA_DIR, 'library.json');

async function readStore() {
  try {
    const raw = await fs.readFile(LIBRARY_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeStore(entries) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(LIBRARY_PATH, JSON.stringify(entries, null, 2), 'utf8');
}

function resolveInside(baseDir, relOrName) {
  const baseResolved = path.resolve(baseDir);
  const fullPath = path.resolve(baseResolved, relOrName);
  if (!fullPath.startsWith(baseResolved + path.sep)) return null;
  return fullPath;
}

/**
 * Save or update a completed/partial job in the persistent download library.
 */
export async function upsertLibraryEntry(job) {
  const doneTracks = job.tracks.filter((t) => t.status === 'done' && t.fileName);
  if (doneTracks.length === 0) return null;

  const entries = await readStore();
  const entry = {
    entryId: job.jobId,
    createdAt: job.createdAt || Date.now(),
    updatedAt: Date.now(),
    playlist: {
      name: job.playlist.name,
      creator: job.playlist.creator,
      coverUrl: job.playlist.coverUrl,
      type: job.playlist.type,
      url: job.playlist.url,
      platform: job.playlist.platform || 'spotify',
      themeColor: job.playlist.themeColor || null,
    },
    bitrate: job.bitrate,
    outputDir: job.outputDir,
    tracks: doneTracks.map((t) => ({
      index: t.index,
      id: t.id,
      title: t.title,
      artist: t.artist,
      album: t.album || job.playlist.name,
      durationMs: t.durationMs,
      coverUrl: t.coverUrl || job.playlist.coverUrl,
      fileName: t.fileName,
      relativePath: t.relativePath || t.fileName,
      sizeBytes: t.sizeBytes || 0,
      hasLyrics: Boolean(t.hasLyrics),
    })),
  };

  const idx = entries.findIndex((e) => e.entryId === entry.entryId);
  if (idx >= 0) entries[idx] = entry;
  else entries.unshift(entry);

  await writeStore(entries.slice(0, 100));
  return entry;
}

/**
 * List library entries and prune tracks whose files no longer exist on disk.
 */
export async function listLibraryEntries() {
  const entries = await readStore();
  const active = [];
  let changed = false;

  for (const entry of entries) {
    const existingTracks = [];
    for (const t of entry.tracks || []) {
      const fullPath = resolveInside(entry.outputDir, t.relativePath || t.fileName);
      if (!fullPath) {
        changed = true;
        continue;
      }
      try {
        const st = await fs.stat(fullPath);
        existingTracks.push({ ...t, sizeBytes: st.size });
      } catch {
        changed = true;
      }
    }
    if (existingTracks.length > 0) {
      const totalBytes = existingTracks.reduce((s, t) => s + (t.sizeBytes || 0), 0);
      active.push({
        ...entry,
        tracks: existingTracks,
        trackCount: existingTracks.length,
        totalBytes,
      });
    } else {
      changed = true;
    }
  }

  if (changed) {
    await writeStore(active);
  }
  return active;
}

export async function getLibraryEntry(entryId) {
  const entries = await listLibraryEntries();
  return entries.find((e) => e.entryId === entryId) || null;
}

export async function resolveLibraryTrackPath(entryId, fileName) {
  const entry = await getLibraryEntry(entryId);
  if (!entry) return null;
  const safeName = path.basename(fileName);
  const track = entry.tracks.find((t) => t.fileName === safeName);
  if (!track) return null;
  const fullPath = resolveInside(entry.outputDir, track.relativePath || track.fileName);
  if (!fullPath) return null;
  return { entry, track, fullPath };
}

export async function updateLibraryTrackMeta(entryId, fileName, updates) {
  const entries = await readStore();
  const entry = entries.find((e) => e.entryId === entryId);
  if (!entry) return null;
  const safeName = path.basename(fileName);
  const track = (entry.tracks || []).find((t) => t.fileName === safeName);
  if (!track) return null;

  if (updates.title !== undefined) track.title = String(updates.title);
  if (updates.artist !== undefined) track.artist = String(updates.artist);
  if (updates.album !== undefined) track.album = String(updates.album);
  if (updates.hasLyrics !== undefined) track.hasLyrics = Boolean(updates.hasLyrics);
  if (updates.sizeBytes !== undefined) track.sizeBytes = Number(updates.sizeBytes);

  entry.updatedAt = Date.now();
  await writeStore(entries);
  return track;
}

export async function deleteLibraryTrack(entryId, fileName) {
  const resolved = await resolveLibraryTrackPath(entryId, fileName);
  if (!resolved) return false;
  await fs.rm(resolved.fullPath, { force: true });
  const entries = await readStore();
  const idx = entries.findIndex((e) => e.entryId === entryId);
  if (idx >= 0) {
    entries[idx].tracks = entries[idx].tracks.filter(
      (t) => t.fileName !== resolved.track.fileName
    );
    if (entries[idx].tracks.length === 0) {
      entries.splice(idx, 1);
    }
    await writeStore(entries);
  }
  return true;
}

export async function deleteLibraryEntry(entryId, deleteFiles = true) {
  const entries = await readStore();
  const idx = entries.findIndex((e) => e.entryId === entryId);
  if (idx === -1) return false;
  const [removed] = entries.splice(idx, 1);
  await writeStore(entries);

  if (deleteFiles && removed?.outputDir) {
    for (const t of removed.tracks || []) {
      const p = resolveInside(removed.outputDir, t.relativePath || t.fileName);
      if (p) await fs.rm(p, { force: true });
    }
    try {
      const remaining = await fs.readdir(removed.outputDir);
      if (remaining.length === 0) {
        await fs.rmdir(removed.outputDir);
      }
    } catch {
      // ignore if subfolders remain or non-empty
    }
  }
  return true;
}
