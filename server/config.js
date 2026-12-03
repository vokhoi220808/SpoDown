import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VALID_FORMATS } from './audioTools.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const DEFAULT_DOWNLOADS_DIR = path.join(ROOT_DIR, 'downloads');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

export const VALID_FILE_TEMPLATES = new Set([
  '{index} - {artist} - {title}',
  '{artist} - {title}',
  '{title} - {artist}',
  '{title}',
]);

export const VALID_FOLDER_STRUCTURES = new Set([
  'flat',
  'artist',
  'album',
  'artist-album',
]);

const DEFAULT_CONFIG = {
  spotifyClientId: '',
  spotifyClientSecret: '',
  defaultOutputDir: '',
  fileTemplate: '{index} - {artist} - {title}',
  folderStructure: 'flat',
  embedLyrics: true,
  audioFormat: 'mp3',
  normalizeAudio: false,
};

let cachedConfig = null;

export async function getConfig() {
  if (!cachedConfig) {
    try {
      const raw = await fs.readFile(CONFIG_PATH, 'utf8');
      cachedConfig = { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch {
      cachedConfig = { ...DEFAULT_CONFIG };
    }
  }
  return {
    ...cachedConfig,
    spotifyClientId:
      process.env.SPOTIFY_CLIENT_ID?.trim() || cachedConfig.spotifyClientId,
    spotifyClientSecret:
      process.env.SPOTIFY_CLIENT_SECRET?.trim() || cachedConfig.spotifyClientSecret,
  };
}

export async function saveConfig(partial) {
  const current = await getConfig();
  const next = {
    spotifyClientId:
      partial.spotifyClientId !== undefined
        ? String(partial.spotifyClientId).trim()
        : current.spotifyClientId,
    spotifyClientSecret:
      partial.spotifyClientSecret !== undefined
        ? String(partial.spotifyClientSecret).trim()
        : current.spotifyClientSecret,
    defaultOutputDir:
      partial.defaultOutputDir !== undefined
        ? String(partial.defaultOutputDir).trim()
        : current.defaultOutputDir,
    fileTemplate: VALID_FILE_TEMPLATES.has(partial.fileTemplate)
      ? partial.fileTemplate
      : current.fileTemplate,
    folderStructure: VALID_FOLDER_STRUCTURES.has(partial.folderStructure)
      ? partial.folderStructure
      : current.folderStructure,
    embedLyrics:
      typeof partial.embedLyrics === 'boolean'
        ? partial.embedLyrics
        : current.embedLyrics,
    audioFormat: VALID_FORMATS.has(partial.audioFormat)
      ? partial.audioFormat
      : current.audioFormat,
    normalizeAudio:
      typeof partial.normalizeAudio === 'boolean'
        ? partial.normalizeAudio
        : current.normalizeAudio,
  };
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  cachedConfig = next;
  return next;
}

export async function getPublicConfig() {
  const cfg = await getConfig();
  return {
    hasSpotifyApi: Boolean(cfg.spotifyClientId && cfg.spotifyClientSecret),
    spotifyClientId: cfg.spotifyClientId,
    spotifyClientSecretMasked: cfg.spotifyClientSecret
      ? `${cfg.spotifyClientSecret.slice(0, 4)}••••${cfg.spotifyClientSecret.slice(-4)}`
      : '',
    defaultOutputDir: cfg.defaultOutputDir || DEFAULT_DOWNLOADS_DIR,
    isCustomDefaultDir: Boolean(cfg.defaultOutputDir),
    fileTemplate: cfg.fileTemplate,
    folderStructure: cfg.folderStructure,
    embedLyrics: cfg.embedLyrics,
    audioFormat: cfg.audioFormat,
    normalizeAudio: cfg.normalizeAudio,
  };
}
