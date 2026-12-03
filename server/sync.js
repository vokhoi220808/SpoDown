import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { deleteLibraryTrack, listLibraryEntries } from './library.js';
import { fetchCollection } from './sources.js';

const WATCHED_PATH = path.join(DATA_DIR, 'watched.json');

async function readWatched() {
  try {
    const raw = await fs.readFile(WATCHED_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeWatched(list) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(WATCHED_PATH, JSON.stringify(list, null, 2), 'utf8');
}

export async function listWatchedPlaylists() {
  return readWatched();
}

export async function addWatchedPlaylist({
  url,
  bitrate = '192',
  audioFormat = 'mp3',
  normalizeAudio = false,
}) {
  const collection = await fetchCollection(url);
  const list = await readWatched();
  const existingIdx = list.findIndex((w) => w.url === collection.url);

  const entry = {
    watchId:
      existingIdx >= 0
        ? list[existingIdx].watchId
        : crypto.randomBytes(5).toString('hex'),
    url: collection.url,
    name: collection.name,
    creator: collection.creator,
    coverUrl: collection.coverUrl,
    platform: collection.platform || 'spotify',
    bitrate: String(bitrate || '192'),
    audioFormat: String(audioFormat || 'mp3'),
    normalizeAudio: Boolean(normalizeAudio),
    knownTrackIds: collection.tracks.map((t) => String(t.id)),
    totalKnown: collection.tracks.length,
    lastCheckedAt: Date.now(),
    createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : Date.now(),
  };

  if (existingIdx >= 0) list[existingIdx] = entry;
  else list.unshift(entry);

  await writeWatched(list);
  return entry;
}

export async function removeWatchedPlaylist(watchId) {
  const list = await readWatched();
  const next = list.filter((w) => w.watchId !== watchId);
  if (next.length === list.length) return false;
  await writeWatched(next);
  return true;
}

/**
 * Check a watched playlist for newly added tracks compared to knownTrackIds.
 */
export async function checkWatchedPlaylist(watchId, markSeen = false) {
  const list = await readWatched();
  const idx = list.findIndex((w) => w.watchId === watchId);
  if (idx === -1) throw new Error('Không tìm thấy playlist theo dõi.');

  const watched = list[idx];
  const collection = await fetchCollection(watched.url);
  const known = new Set(watched.knownTrackIds || []);
  const newTracks = collection.tracks.filter((t) => !known.has(String(t.id)));

  watched.lastCheckedAt = Date.now();
  watched.name = collection.name;
  watched.coverUrl = collection.coverUrl;
  if (markSeen && newTracks.length > 0) {
    for (const t of newTracks) known.add(String(t.id));
    watched.knownTrackIds = Array.from(known);
    watched.totalKnown = watched.knownTrackIds.length;
  }

  list[idx] = watched;
  await writeWatched(list);

  return {
    watched,
    collection,
    newTracks,
  };
}

function normalizeTrackKey(artist, title) {
  const clean = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, '')
      .replace(/[^a-z0-9\u00c0-\u1ef9]+/gi, ' ')
      .trim();
  return `${clean(artist)}::${clean(title)}`;
}

/**
 * Scan library entries to detect duplicate tracks across downloaded folders.
 */
export async function findLibraryDuplicates() {
  const entries = await listLibraryEntries();
  const groupsMap = new Map();

  for (const entry of entries) {
    for (const track of entry.tracks) {
      const key = normalizeTrackKey(track.artist, track.title);
      if (!groupsMap.has(key)) groupsMap.set(key, []);
      groupsMap.get(key).push({
        entryId: entry.entryId,
        playlistName: entry.playlist.name,
        createdAt: entry.createdAt,
        fileName: track.fileName,
        title: track.title,
        artist: track.artist,
        sizeBytes: track.sizeBytes || 0,
      });
    }
  }

  const duplicateGroups = [];
  let reclaimableBytes = 0;

  for (const [key, items] of groupsMap.entries()) {
    if (items.length < 2) continue;
    // Keep newest or largest item first, mark others as removable duplicates
    const sorted = [...items].sort((a, b) => b.sizeBytes - a.sizeBytes);
    const keep = sorted[0];
    const extras = sorted.slice(1);
    reclaimableBytes += extras.reduce((s, x) => s + x.sizeBytes, 0);
    duplicateGroups.push({
      key,
      title: keep.title,
      artist: keep.artist,
      keep,
      extras,
    });
  }

  return {
    groupCount: duplicateGroups.length,
    extraCount: duplicateGroups.reduce((s, g) => s + g.extras.length, 0),
    reclaimableBytes,
    groups: duplicateGroups,
  };
}

export async function removeDuplicateTracks(targets) {
  let deleted = 0;
  for (const item of targets || []) {
    if (item?.entryId && item?.fileName) {
      const ok = await deleteLibraryTrack(item.entryId, item.fileName);
      if (ok) deleted++;
    }
  }
  return { deleted };
}
