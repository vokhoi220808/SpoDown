import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import NodeID3 from 'node-id3';

const FFMPEG_BIN =
  process.env.FFMPEG_PATH ||
  (ffmpegPath && fsSync.existsSync(ffmpegPath) ? ffmpegPath : 'ffmpeg');

export const VALID_FORMATS = new Set(['mp3', 'm4a', 'flac', 'wav']);

export function getAudioMimeType(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (ext === '.flac') return 'audio/flac';
  if (ext === '.m4a') return 'audio/mp4';
  if (ext === '.wav') return 'audio/wav';
  return 'audio/mpeg';
}

export function runFfmpeg(args, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('CANCELLED'));
    const child = spawn(FFMPEG_BIN, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(new Error('CANCELLED'));
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `FFmpeg exit code ${code}`));
    });
  });
}

/**
 * Transcode downloaded raw audio into MP3, M4A, FLAC, or WAV with optional -14 LUFS loudnorm.
 */
export async function transcodeAudio({
  inputPath,
  outputPath,
  format = 'mp3',
  bitrate = '192',
  normalizeAudio = false,
  metadata = {},
  signal,
}) {
  const args = ['-y', '-i', inputPath];

  if (normalizeAudio) {
    args.push('-af', 'loudnorm=I=-14:TP=-1.5:LRA=11');
  }

  args.push('-vn');

  if (format === 'mp3') {
    args.push('-c:a', 'libmp3lame', '-b:a', `${bitrate}k`);
  } else if (format === 'm4a') {
    args.push('-c:a', 'aac', '-b:a', `${bitrate}k`, '-movflags', '+faststart');
  } else if (format === 'flac') {
    args.push('-c:a', 'flac');
  } else if (format === 'wav') {
    args.push('-c:a', 'pcm_s16le');
  }

  if (metadata.title) args.push('-metadata', `title=${metadata.title}`);
  if (metadata.artist) args.push('-metadata', `artist=${metadata.artist}`);
  if (metadata.album) args.push('-metadata', `album=${metadata.album}`);
  if (metadata.trackNumber) args.push('-metadata', `track=${metadata.trackNumber}`);

  args.push(outputPath);
  await runFfmpeg(args, signal);
}

/**
 * Read ID3 tags from an MP3 file (graceful fallback for non-MP3 formats).
 */
export async function readTrackTags(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext !== '.mp3') {
    return {
      editable: false,
      title: '',
      artist: '',
      album: '',
      lyrics: '',
      coverDataUrl: null,
    };
  }
  const tags = NodeID3.read(filePath) || {};
  let coverDataUrl = null;
  if (tags.image?.imageBuffer) {
    const mime = tags.image.mime || 'image/jpeg';
    coverDataUrl = `data:${mime};base64,${Buffer.from(tags.image.imageBuffer).toString('base64')}`;
  }
  return {
    editable: true,
    title: tags.title || '',
    artist: tags.artist || '',
    album: tags.album || '',
    lyrics: tags.unsynchronisedLyrics?.text || '',
    coverDataUrl,
  };
}

/**
 * Update ID3 tags on an MP3 file.
 */
export async function updateTrackTags(filePath, { title, artist, album, lyrics, coverDataUrl }) {
  if (path.extname(filePath).toLowerCase() !== '.mp3') {
    throw new Error('Chỉnh sửa thẻ ID3 trực tiếp hiện chỉ hỗ trợ file .MP3.');
  }
  const existing = NodeID3.read(filePath) || {};
  const next = { ...existing };

  if (title !== undefined) next.title = String(title);
  if (artist !== undefined) next.artist = String(artist);
  if (album !== undefined) next.album = String(album);
  if (lyrics !== undefined) {
    const text = String(lyrics);
    if (text.trim()) {
      next.unsynchronisedLyrics = { language: 'eng', text };
    } else {
      delete next.unsynchronisedLyrics;
    }
  }
  if (coverDataUrl && typeof coverDataUrl === 'string') {
    const m = coverDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (m) {
      next.image = {
        mime: m[1],
        type: { id: 3, name: 'front cover' },
        description: 'Cover',
        imageBuffer: Buffer.from(m[2], 'base64'),
      };
    }
  }

  const ok = NodeID3.write(next, filePath);
  if (!ok) {
    throw new Error('Không thể ghi thẻ ID3 vào file MP3.');
  }
  return readTrackTags(filePath);
}

/**
 * Trim a segment from an audio file into a temporary MP3 clip (for ringtone/excerpt export).
 */
export async function trimAudioClip({
  inputPath,
  startSec = 0,
  endSec = 30,
  fadeIn = true,
  fadeOut = true,
}) {
  const start = Math.max(0, Number(startSec) || 0);
  const end = Math.max(start + 1, Number(endSec) || start + 30);
  const duration = end - start;

  const tempOut = path.join(
    os.tmpdir(),
    `spodown-trim-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`
  );

  const filters = [];
  if (fadeIn && duration >= 2) {
    filters.push('afade=t=in:st=0:d=1');
  }
  if (fadeOut && duration >= 2) {
    const fadeStart = Math.max(0, duration - 1).toFixed(2);
    filters.push(`afade=t=out:st=${fadeStart}:d=1`);
  }

  const args = ['-y', '-ss', String(start), '-to', String(end), '-i', inputPath];
  if (filters.length > 0) {
    args.push('-af', filters.join(','));
  }
  args.push('-c:a', 'libmp3lame', '-b:a', '192k', tempOut);

  await runFfmpeg(args);
  const buf = await fs.readFile(tempOut);
  await fs.rm(tempOut, { force: true });
  return buf;
}

/**
 * Inspect actual audio codec, sample rate, channels, bitrate, and duration using ffmpeg.
 */
export async function probeAudioFile(filePath) {
  const stat = await fs.stat(filePath);
  const stderr = await new Promise((resolve) => {
    const child = spawn(FFMPEG_BIN, ['-hide_banner', '-i', filePath], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let errText = '';
    child.stderr.on('data', (d) => (errText += d.toString('utf8')));
    child.on('close', () => resolve(errText));
    child.on('error', () => resolve(''));
  });

  const durMatch = stderr.match(/Duration:\s*(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/);
  const bitrateMatch = stderr.match(/bitrate:\s*(\d+)\s*kb\/s/i);
  const streamMatch = stderr.match(
    /Audio:\s*([a-zA-Z0-9_]+)(?:[^,]*),\s*(\d+)\s*Hz,\s*([^,]+)/i
  );

  return {
    fileName: path.basename(filePath),
    format: path.extname(filePath).replace('.', '').toUpperCase() || 'MP3',
    sizeBytes: stat.size,
    duration: durMatch ? durMatch[1] : null,
    bitrateKbps: bitrateMatch ? Number(bitrateMatch[1]) : null,
    codec: streamMatch ? streamMatch[1] : null,
    sampleRateHz: streamMatch ? Number(streamMatch[2]) : null,
    channels: streamMatch ? streamMatch[3].trim() : null,
  };
}
