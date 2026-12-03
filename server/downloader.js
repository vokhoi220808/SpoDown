import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import NodeID3 from 'node-id3';
import { VALID_FORMATS, transcodeAudio } from './audioTools.js';
import { fetchLyrics } from './lyrics.js';

const VALID_BITRATES = new Set(['128', '192', '256', '320']);
const PYTHON_BIN =
  process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');

/**
 * Remove characters invalid on Windows/macOS/Linux filesystems while preserving Unicode.
 */
export function sanitizeFileName(name, maxLength = 120) {
  return (
    String(name || 'untitled')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/, '')
      .slice(0, maxLength) || 'untitled'
  );
}

function buildTargetLocation({
  outputDir,
  track,
  playlistName,
  fileTemplate = '{index} - {artist} - {title}',
  folderStructure = 'flat',
  format = 'mp3',
}) {
  const paddedIndex = String(track.index).padStart(2, '0');
  const safeArtist = sanitizeFileName(track.artist, 60);
  const safeAlbum = sanitizeFileName(track.album || playlistName || 'Playlist', 60);
  const safeTitle = sanitizeFileName(track.title, 80);

  const rawName = fileTemplate
    .replaceAll('{index}', paddedIndex)
    .replaceAll('{artist}', safeArtist)
    .replaceAll('{title}', safeTitle)
    .replaceAll('{album}', safeAlbum);

  const baseName = sanitizeFileName(rawName, 140);

  let subParts = [];
  if (folderStructure === 'artist') subParts = [safeArtist];
  else if (folderStructure === 'album') subParts = [safeAlbum];
  else if (folderStructure === 'artist-album') subParts = [safeArtist, safeAlbum];

  const targetDir = path.join(outputDir, ...subParts);
  const fileName = `${baseName}.${format}`;
  const relativePath = path.join(...subParts, fileName);

  return {
    targetDir,
    baseName,
    fileName,
    relativePath,
    finalPath: path.join(targetDir, fileName),
    rawPrefix: `${baseName}.raw.${track.index}`,
    rawTemplate: path.join(targetDir, `${baseName}.raw.${track.index}.%(ext)s`),
  };
}

function runCommand(cmd, args, { signal, onLine } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(new Error('CANCELLED'));
    }

    const child = spawn(cmd, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const onAbort = () => {
      if (!settled) {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const processChunk = (chunk, isErr) => {
      const text = chunk.toString('utf8');
      if (isErr) stderr += text;
      else stdout += text;

      if (onLine) {
        for (const line of text.split(/[\r\n]+/)) {
          const trimmed = line.trim();
          if (trimmed) onLine(trimmed);
        }
      }
    };

    child.stdout.on('data', (d) => processChunk(d, false));
    child.stderr.on('data', (d) => processChunk(d, true));

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) {
        return reject(new Error('CANCELLED'));
      }
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const msg = stderr.trim() || stdout.trim() || `Exit code ${code}`;
        reject(new Error(msg));
      }
    });
  });
}

function rankCandidates(entries, track) {
  const valid = (entries || []).filter((e) => e && e.id);
  const targetSec = (track.durationMs || 0) / 1000;
  const wantLive = /\blive\b/i.test(track.title);
  const wantRemix = /\bremix\b/i.test(track.title);

  return [...valid]
    .map((entry) => {
      const dur = Number(entry.duration) || 0;
      const title = String(entry.title || '');
      let score = 0;

      if (targetSec > 0 && dur > 0) {
        score += Math.abs(dur - targetSec);
      } else if (dur > 900) {
        score += 500;
      }

      if (!wantLive && /\blive\b/i.test(title)) score += 35;
      if (!wantRemix && /\bremix\b/i.test(title)) score += 25;
      if (/\b(official audio|audio|lyrics|topic)\b/i.test(title)) score -= 8;

      return { entry, score };
    })
    .sort((a, b) => a.score - b.score)
    .map((x) => x.entry);
}

async function findYouTubeCandidates(track, signal) {
  if (track.sourceUrl) {
    return [track.sourceUrl];
  }
  const query = `${track.artist} - ${track.title} audio`;
  const args = [
    '-m',
    'yt_dlp',
    '--js-runtimes',
    `node:${process.execPath}`,
    '--no-playlist',
    '--flat-playlist',
    '--dump-single-json',
    '--no-warnings',
    `ytsearch5:${query}`,
  ];

  const { stdout } = await runCommand(PYTHON_BIN, args, { signal });
  const data = JSON.parse(stdout);
  const ranked = rankCandidates(data.entries, track);
  if (ranked.length === 0) {
    throw new Error(`Không tìm thấy nguồn nhạc cho "${track.title}"`);
  }
  return ranked.slice(0, 2).map((c) => `https://www.youtube.com/watch?v=${c.id}`);
}

export async function fetchCoverBuffer(coverUrl) {
  if (!coverUrl) return null;
  try {
    const res = await fetch(coverUrl);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    return Buffer.from(arrayBuf);
  } catch {
    return null;
  }
}

async function findDownloadedRawFile(dir, prefix) {
  const files = await fs.readdir(dir);
  const match = files.find((f) => f.startsWith(`${prefix}.`) && !f.endsWith('.part'));
  return match ? path.join(dir, match) : null;
}

/**
 * Download and convert a track into MP3/M4A/FLAC/WAV with optional loudnorm & ID3 tags.
 */
export async function downloadTrackToMp3({
  track,
  playlistName,
  outputDir,
  bitrate = '192',
  audioFormat = 'mp3',
  normalizeAudio = false,
  fileTemplate = '{index} - {artist} - {title}',
  folderStructure = 'flat',
  embedLyrics = true,
  coverBuffer = null,
  signal,
  onProgress,
}) {
  const safeBitrate = VALID_BITRATES.has(String(bitrate)) ? String(bitrate) : '192';
  const safeFormat = VALID_FORMATS.has(audioFormat) ? audioFormat : 'mp3';

  const loc = buildTargetLocation({
    outputDir,
    track,
    playlistName,
    fileTemplate,
    folderStructure,
    format: safeFormat,
  });

  await fs.mkdir(loc.targetDir, { recursive: true });

  onProgress?.({ status: 'searching', progress: 5 });
  const [candidateUrls, lyricsResult] = await Promise.all([
    findYouTubeCandidates(track, signal),
    embedLyrics && safeFormat === 'mp3'
      ? fetchLyrics({
          title: track.title,
          artist: track.artist,
          durationMs: track.durationMs,
        })
      : Promise.resolve({ found: false, plainLyrics: null, syncedLyrics: null }),
  ]);

  let lastError = null;
  let downloadedRawPath = null;

  for (const videoUrl of candidateUrls) {
    onProgress?.({ status: 'downloading', progress: 15 });

    const ytdlpArgs = [
      '-m',
      'yt_dlp',
      '--js-runtimes',
      `node:${process.execPath}`,
      '--no-playlist',
      '--no-warnings',
      '--newline',
      '-f',
      'bestaudio/best',
      '-o',
      loc.rawTemplate,
      videoUrl,
    ];

    try {
      await runCommand(PYTHON_BIN, ytdlpArgs, {
        signal,
        onLine: (line) => {
          const pctMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
          if (pctMatch) {
            const rawPct = parseFloat(pctMatch[1]);
            const mapped = Math.min(82, Math.round(15 + rawPct * 0.67));
            onProgress?.({ status: 'downloading', progress: mapped });
          }
        },
      });
      downloadedRawPath = await findDownloadedRawFile(loc.targetDir, loc.rawPrefix);
      if (!downloadedRawPath) {
        throw new Error('Không tìm thấy tệp âm thanh tạm sau khi tải.');
      }
      lastError = null;
      break;
    } catch (err) {
      if (err.message === 'CANCELLED' || signal?.aborted) throw err;
      lastError = err;
    }
  }

  if (lastError || !downloadedRawPath) {
    throw lastError || new Error('Tải âm thanh thất bại.');
  }

  onProgress?.({ status: 'converting', progress: 88 });
  try {
    await transcodeAudio({
      inputPath: downloadedRawPath,
      outputPath: loc.finalPath,
      format: safeFormat,
      bitrate: safeBitrate,
      normalizeAudio,
      metadata: {
        title: track.title,
        artist: track.artist,
        album: track.album || playlistName || 'Playlist',
        trackNumber: String(track.index),
      },
      signal,
    });
  } finally {
    await fs.rm(downloadedRawPath, { force: true }).catch(() => {});
  }

  await fs.access(loc.finalPath);

  if (safeFormat === 'mp3') {
    onProgress?.({ status: 'converting', progress: 96 });
    const tags = {
      title: track.title,
      artist: track.artist,
      album: track.album || playlistName || 'Playlist',
      trackNumber: String(track.index),
    };
    if (coverBuffer) {
      tags.image = {
        mime: 'image/jpeg',
        type: { id: 3, name: 'front cover' },
        description: 'Cover',
        imageBuffer: coverBuffer,
      };
    }
    if (lyricsResult?.plainLyrics) {
      tags.unsynchronisedLyrics = {
        language: 'eng',
        text: lyricsResult.plainLyrics,
      };
    }
    NodeID3.write(tags, loc.finalPath);
  }

  const stat = await fs.stat(loc.finalPath);
  onProgress?.({ status: 'done', progress: 100 });

  return {
    filePath: loc.finalPath,
    fileName: loc.fileName,
    relativePath: loc.relativePath,
    sizeBytes: stat.size,
    format: safeFormat,
    hasLyrics: Boolean(lyricsResult?.found),
  };
}
