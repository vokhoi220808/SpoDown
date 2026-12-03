import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { listLibraryEntries, resolveLibraryTrackPath } from './library.js';

const COLLECTIONS_PATH = path.join(DATA_DIR, 'collections.json');

async function readStore() {
  try {
    const raw = await fs.readFile(COLLECTIONS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
    };
  } catch {
    return { favorites: [], playlists: [] };
  }
}

async function writeStore(data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(COLLECTIONS_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function makeKey(entryId, fileName) {
  return `${entryId}::${fileName}`;
}

export async function getUserCollections() {
  const store = await readStore();
  const libEntries = await listLibraryEntries();
  const validTrackMap = new Map();

  for (const entry of libEntries) {
    for (const track of entry.tracks) {
      validTrackMap.set(makeKey(entry.entryId, track.fileName), {
        entryId: entry.entryId,
        fileName: track.fileName,
        track,
        playlistName: entry.playlist.name,
      });
    }
  }

  const favorites = store.favorites.filter((k) => validTrackMap.has(k));
  const playlists = store.playlists.map((pl) => ({
    ...pl,
    items: (pl.items || [])
      .map((item) => validTrackMap.get(makeKey(item.entryId, item.fileName)))
      .filter(Boolean),
  }));

  return { favorites, playlists };
}

export async function toggleFavorite(entryId, fileName) {
  const resolved = await resolveLibraryTrackPath(entryId, fileName);
  if (!resolved) throw new Error('Không tìm thấy bài hát trong thư viện.');

  const store = await readStore();
  const key = makeKey(entryId, resolved.track.fileName);
  const idx = store.favorites.indexOf(key);
  let isFavorite = false;
  if (idx >= 0) {
    store.favorites.splice(idx, 1);
  } else {
    store.favorites.unshift(key);
    isFavorite = true;
  }
  await writeStore(store);
  return { isFavorite, favorites: store.favorites };
}

export async function createCustomPlaylist(name) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Vui lòng nhập tên playlist.');

  const store = await readStore();
  const playlist = {
    id: crypto.randomBytes(5).toString('hex'),
    name: cleanName.slice(0, 80),
    createdAt: Date.now(),
    items: [],
  };
  store.playlists.unshift(playlist);
  await writeStore(store);
  return playlist;
}

export async function deleteCustomPlaylist(id) {
  const store = await readStore();
  const before = store.playlists.length;
  store.playlists = store.playlists.filter((p) => p.id !== id);
  if (store.playlists.length === before) return false;
  await writeStore(store);
  return true;
}

export async function addTrackToCustomPlaylist(id, entryId, fileName) {
  const resolved = await resolveLibraryTrackPath(entryId, fileName);
  if (!resolved) throw new Error('Không tìm thấy bài hát trong thư viện.');

  const store = await readStore();
  const pl = store.playlists.find((p) => p.id === id);
  if (!pl) throw new Error('Không tìm thấy playlist cá nhân.');

  const exists = (pl.items || []).some(
    (i) => i.entryId === entryId && i.fileName === resolved.track.fileName
  );
  if (!exists) {
    pl.items.push({ entryId, fileName: resolved.track.fileName });
    await writeStore(store);
  }
  return pl;
}

export async function removeTrackFromCustomPlaylist(id, entryId, fileName) {
  const store = await readStore();
  const pl = store.playlists.find((p) => p.id === id);
  if (!pl) return false;
  pl.items = (pl.items || []).filter(
    (i) => !(i.entryId === entryId && i.fileName === fileName)
  );
  await writeStore(store);
  return true;
}
