export const VALID_FORMATS = new Set(['mp3', 'm4a', 'flac', 'wav']);
export const VALID_BITRATES = new Set(['128', '192', '256', '320']);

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

export const JOB_STATES = Object.freeze({
  QUEUED: 'queued',
  RESOLVING: 'resolving',
  DOWNLOADING: 'downloading',
  PROCESSING: 'processing',
  TAGGING: 'tagging',
  VERIFYING: 'verifying',
  UPLOADING: 'uploading',
  COMPLETED: 'completed',
  RETRY_WAIT: 'retry_wait',
  PAUSED: 'paused',
  CANCELLING: 'cancelling',
  CANCELLED: 'cancelled',
  FAILED: 'failed',
});

export const ALLOWED_SOURCE_HOSTS = new Set([
  'open.spotify.com',
  'spotify.link',
  'spotify.app.link',
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

export const SPOTIFY_SHORT_HOSTS = new Set(['spotify.link', 'spotify.app.link']);
