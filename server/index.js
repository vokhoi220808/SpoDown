import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import archiver from 'archiver';
import express from 'express';
import QRCode from 'qrcode';
import { closeDbPool, getDbPool } from '@spodown/database';
import {
  createHttpObservabilityMiddleware,
  createLogger,
  createMetricsRegistry,
} from '@spodown/observability';
import {
  createJobEventBroker,
  createQueueRegistry,
  createRedisConnection,
} from '@spodown/queue';
import { createR2StorageClient } from '@spodown/storage';
import {
  VALID_FORMATS,
  getAudioMimeType,
  probeAudioFile,
  readTrackTags,
  transcodeAudio,
  trimAudioClip,
  updateTrackTags,
} from './audioTools.js';
import {
  addTrackToCustomPlaylist,
  createCustomPlaylist,
  deleteCustomPlaylist,
  getUserCollections,
  removeTrackFromCustomPlaylist,
  toggleFavorite,
} from './collections.js';
import {
  DEFAULT_DOWNLOADS_DIR,
  VALID_FILE_TEMPLATES,
  VALID_FOLDER_STRUCTURES,
  getConfig,
  getPublicConfig,
  saveConfig,
} from './config.js';
import {
  downloadTrackToMp3,
  fetchCoverBuffer,
  sanitizeFileName,
} from './downloader.js';
import {
  deleteLibraryEntry,
  deleteLibraryTrack,
  getLibraryEntry,
  listLibraryEntries,
  resolveLibraryTrackPath,
  updateLibraryTrackMeta,
  upsertLibraryEntry,
} from './library.js';
import { fetchLyrics } from './lyrics.js';
import {
  AUTO_CLEANUP_HOURS,
  PUBLIC_MODE,
  createRateLimiter,
  getLanUrls,
  hasAdminAccess,
  isLocalClient,
  securityHeaders,
} from './security.js';
import { fetchCollection } from './sources.js';
import {
  addWatchedPlaylist,
  checkWatchedPlaylist,
  findLibraryDuplicates,
  listWatchedPlaylists,
  removeDuplicateTracks,
  removeWatchedPlaylist,
} from './sync.js';

import { corsMiddleware } from '../apps/api/src/middleware/cors.js';
import { errorHandler } from '../apps/api/src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../apps/api/src/middleware/requestId.js';
import { createHealthRouter } from '../apps/api/src/routes/health.js';
import { createV2Router } from '../apps/api/src/routes/v2.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const WEB_DIST_DIR = path.join(ROOT_DIR, 'apps', 'web', 'dist');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const CONCURRENCY = Math.max(1, Math.min(5, Number(process.env.CONCURRENCY) || 3));
const SHUTDOWN_TIMEOUT_MS = Math.max(1000, Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10_000);

export function createServerApp({
  dbPool = getDbPool(),
  jwtConfig = () => ({}),
  redisClient = undefined,
  queueRegistry = undefined,
  eventBroker = undefined,
  storageClient = undefined,
  logger = undefined,
  metricsRegistry = undefined,
} = {}) {
  const ownsRedis = redisClient === undefined && Boolean(process.env.REDIS_URL);
  const activeRedisClient =
    redisClient !== undefined ? redisClient : ownsRedis ? createRedisConnection() : null;
  const activeQueueRegistry =
    queueRegistry !== undefined
      ? queueRegistry
      : activeRedisClient
        ? createQueueRegistry(activeRedisClient)
        : null;
  const activeEventBroker =
    eventBroker !== undefined
      ? eventBroker
      : createJobEventBroker({ pubClient: activeRedisClient || null });
  const activeStorageClient =
    storageClient !== undefined ? storageClient : createR2StorageClient();
  const activeLogger =
    logger !== undefined ? logger : createLogger({ service: 'spodown-api' });
  const activeMetrics =
    metricsRegistry !== undefined
      ? metricsRegistry
      : createMetricsRegistry({ service: 'spodown-api' });
const app = express();
app.use(requestIdMiddleware);
app.use(createHttpObservabilityMiddleware({ logger: activeLogger, metrics: activeMetrics }));
app.use(securityHeaders);
app.use(corsMiddleware);
app.use(express.json({ limit: '8mb' }));
const staticRoot = fs.existsSync(path.join(WEB_DIST_DIR, 'index.html'))
  ? WEB_DIST_DIR
  : PUBLIC_DIR;
app.use(express.static(staticRoot));

const inspectLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Bạn phân tích link quá nhanh. Vui lòng đợi 1 phút rồi thử lại.',
});

const jobLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 12,
  message: 'Bạn đã tạo quá nhiều tác vụ tải liên tiếp. Vui lòng đợi ít phút.',
});

const inspectCache = new Map();
const jobs = new Map();

function requireAdmin(req, res, next) {
  if (!hasAdminAccess(req)) {
    return res.status(403).json({
      error: 'Chức năng này chỉ khả dụng ở chế độ máy chủ cục bộ hoặc khi có quyền Admin.',
    });
  }
  next();
}

function broadcastJobEvent(job, eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of job.sseClients) {
    res.write(data);
  }
}

function serializeJob(job) {
  return {
    jobId: job.jobId,
    status: job.status,
    playlist: {
      name: job.playlist.name,
      creator: job.playlist.creator,
      coverUrl: job.playlist.coverUrl,
      type: job.playlist.type,
      platform: job.playlist.platform || 'spotify',
      url: job.playlist.url,
      themeColor: job.playlist.themeColor || null,
    },
    bitrate: job.bitrate,
    audioFormat: job.audioFormat,
    normalizeAudio: job.normalizeAudio,
    fileTemplate: job.fileTemplate,
    folderStructure: job.folderStructure,
    embedLyrics: job.embedLyrics,
    total: job.tracks.length,
    completed: job.tracks.filter((t) => t.status === 'done').length,
    failed: job.tracks.filter((t) => t.status === 'error').length,
    outputDir: job.isPublicSafe ? null : job.outputDir,
    tracks: job.tracks.map((t) => ({
      index: t.index,
      id: t.id,
      title: t.title,
      artist: t.artist,
      album: t.album || job.playlist.name,
      durationMs: t.durationMs,
      coverUrl: t.coverUrl || job.playlist.coverUrl,
      previewUrl: t.previewUrl || null,
      status: t.status,
      progress: t.progress,
      fileName: t.fileName || null,
      relativePath: t.relativePath || t.fileName || null,
      sizeBytes: t.sizeBytes || null,
      hasLyrics: Boolean(t.hasLyrics),
      error: t.error || null,
    })),
  };
}

function streamZipResponse(res, archiveTitle, fileEntries, onFinish = null) {
  const zipName = `${sanitizeFileName(archiveTitle, 80)}.zip`;
  const encodedName = encodeURIComponent(zipName);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="playlist.zip"; filename*=UTF-8''${encodedName}`
  );

  // Store mode (level 0) streams audio files instantaneously with minimal CPU.
  const archive = archiver('zip', { zlib: { level: 0 } });
  archive.on('error', (err) => {
    console.error('Archive error:', err);
    if (!res.headersSent) res.status(500).end();
    onFinish?.();
  });
  res.on('close', () => onFinish?.());

  archive.pipe(res);
  for (const item of fileEntries) {
    archive.file(item.filePath, { name: item.relativePath || item.fileName });
  }
  archive.finalize();
}

function sendPlaylistExport(res, title, tracks, formatRaw) {
  const format = String(formatRaw || 'm3u8').toLowerCase();
  const baseName = sanitizeFileName(title, 80);

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(`${baseName}.json`)}`
    );
    return res.send(JSON.stringify({ playlist: title, tracks }, null, 2));
  }

  if (format === 'csv') {
    const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Index', 'Title', 'Artist', 'Album', 'DurationSec', 'FileName', 'SizeBytes'].join(','),
      ...tracks.map((t, i) =>
        [
          i + 1,
          csvEscape(t.title),
          csvEscape(t.artist),
          csvEscape(t.album || title),
          Math.round((Number(t.durationMs) || 0) / 1000),
          csvEscape(t.fileName || ''),
          t.sizeBytes || 0,
        ].join(',')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(`${baseName}.csv`)}`
    );
    return res.send('\uFEFF' + rows.join('\r\n'));
  }

  // Default: M3U8 playlist compatible with VLC / Foobar2000 / MusicBee
  const lines = ['#EXTM3U', `#PLAYLIST:${title}`];
  for (const t of tracks) {
    const sec = Math.round((Number(t.durationMs) || 0) / 1000);
    lines.push(`#EXTINF:${sec},${t.artist} - ${t.title}`);
    lines.push(t.relativePath || t.fileName || `${t.artist} - ${t.title}.mp3`);
  }
  res.setHeader('Content-Type', 'application/x-mpegurl; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename*=UTF-8''${encodeURIComponent(`${baseName}.m3u8`)}`
  );
  return res.send(lines.join('\r\n'));
}

async function resolveOutputBase(requestedDir, allowCustom) {
  if (!allowCustom) return DEFAULT_DOWNLOADS_DIR;
  const cfg = await getConfig();
  const raw = String(requestedDir || cfg.defaultOutputDir || '').trim();
  if (!raw) return DEFAULT_DOWNLOADS_DIR;
  if (!path.isAbsolute(raw)) {
    throw new Error('Thư mục lưu phải là đường dẫn tuyệt đối (ví dụ: D:\\Music\\Spotify).');
  }
  return path.resolve(raw);
}

async function runJobQueue(job) {
  job.status = 'running';
  broadcastJobEvent(job, 'job', serializeJob(job));

  const coverCache = new Map();
  const getCover = async (url) => {
    const target = url || job.playlist.coverUrl;
    if (!target) return null;
    if (!coverCache.has(target)) {
      coverCache.set(target, await fetchCoverBuffer(target));
    }
    return coverCache.get(target);
  };

  const queue = job.tracks.filter(
    (t) => t.status === 'queued' || t.status === 'error'
  );

  let cursor = 0;

  async function worker() {
    while (cursor < queue.length) {
      if (job.abortController.signal.aborted) return;
      const trackState = queue[cursor++];
      if (!trackState) return;

      trackState.error = null;
      trackState.status = 'searching';
      trackState.progress = 5;
      broadcastJobEvent(job, 'track', trackState);

      try {
        const coverBuffer = await getCover(trackState.coverUrl);
        const result = await downloadTrackToMp3({
          track: trackState,
          playlistName: job.playlist.name,
          outputDir: job.outputDir,
          bitrate: job.bitrate,
          audioFormat: job.audioFormat,
          normalizeAudio: job.normalizeAudio,
          fileTemplate: job.fileTemplate,
          folderStructure: job.folderStructure,
          embedLyrics: job.embedLyrics,
          coverBuffer,
          signal: job.abortController.signal,
          onProgress: ({ status, progress }) => {
            trackState.status = status;
            trackState.progress = progress;
            broadcastJobEvent(job, 'track', trackState);
          },
        });

        trackState.status = 'done';
        trackState.progress = 100;
        trackState.filePath = result.filePath;
        trackState.fileName = result.fileName;
        trackState.relativePath = result.relativePath;
        trackState.sizeBytes = result.sizeBytes;
        trackState.hasLyrics = result.hasLyrics;
        broadcastJobEvent(job, 'track', trackState);
      } catch (err) {
        if (err.message === 'CANCELLED' || job.abortController.signal.aborted) {
          trackState.status = 'cancelled';
          trackState.error = 'Đã huỷ';
        } else {
          trackState.status = 'error';
          trackState.error = err.message || 'Lỗi tải bài hát';
        }
        broadcastJobEvent(job, 'track', trackState);
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(CONCURRENCY, Math.max(1, queue.length)) },
    () => worker()
  );
  await Promise.all(workers);

  if (job.abortController.signal.aborted) {
    for (const t of job.tracks) {
      if (t.status === 'queued' || t.status === 'searching' || t.status === 'downloading') {
        t.status = 'cancelled';
        t.error = 'Đã huỷ';
      }
    }
    job.status = 'cancelled';
  } else {
    const anyDone = job.tracks.some((t) => t.status === 'done');
    const anyError = job.tracks.some((t) => t.status === 'error');
    if (anyDone && !anyError) job.status = 'completed';
    else if (anyDone && anyError) job.status = 'partial';
    else job.status = 'failed';
  }

  await upsertLibraryEntry(job).catch((err) => {
    console.error('Failed to persist library entry:', err);
  });

  broadcastJobEvent(job, 'job', serializeJob(job));
}

async function createAndRunJob({
  collection,
  selectedIndexes,
  bitrate = '192',
  audioFormat,
  normalizeAudio,
  customDir,
  fileTemplate,
  folderStructure,
  embedLyrics,
  allowCustomDir = true,
}) {
  const cfg = await getConfig();
  const baseOutputDir = await resolveOutputBase(customDir, allowCustomDir);

  let chosenTracks = collection.tracks;
  if (Array.isArray(selectedIndexes) && selectedIndexes.length > 0) {
    const allowed = new Set(selectedIndexes.map(Number));
    chosenTracks = collection.tracks.filter((t) => allowed.has(t.index));
  }

  if (chosenTracks.length === 0) {
    throw new Error('Chưa chọn bài hát nào để tải.');
  }

  const jobId = crypto.randomBytes(6).toString('hex');
  const folderName = `${sanitizeFileName(collection.name, 60)}_${jobId}`;
  const outputDir = path.join(baseOutputDir, folderName);
  await fsp.mkdir(outputDir, { recursive: true });

  const job = {
    jobId,
    status: 'queued',
    isPublicSafe: !allowCustomDir,
    playlist: collection,
    bitrate: String(bitrate || '192'),
    audioFormat: VALID_FORMATS.has(audioFormat) ? audioFormat : cfg.audioFormat,
    normalizeAudio:
      typeof normalizeAudio === 'boolean' ? normalizeAudio : cfg.normalizeAudio,
    fileTemplate: VALID_FILE_TEMPLATES.has(fileTemplate)
      ? fileTemplate
      : cfg.fileTemplate,
    folderStructure: VALID_FOLDER_STRUCTURES.has(folderStructure)
      ? folderStructure
      : cfg.folderStructure,
    embedLyrics: typeof embedLyrics === 'boolean' ? embedLyrics : cfg.embedLyrics,
    outputDir,
    abortController: new AbortController(),
    sseClients: new Set(),
    createdAt: Date.now(),
    tracks: chosenTracks.map((t) => ({
      ...t,
      status: 'queued',
      progress: 0,
      filePath: null,
      fileName: null,
      relativePath: null,
      sizeBytes: null,
      hasLyrics: false,
      error: null,
    })),
  };

  jobs.set(jobId, job);
  runJobQueue(job).catch((err) => {
    console.error('Job queue fatal error:', err);
    job.status = 'failed';
    broadcastJobEvent(job, 'job', serializeJob(job));
  });

  return job;
}

/* ---------------- Health, Info, QR & Config ---------------- */

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    publicMode: PUBLIC_MODE,
    activeJobs: Array.from(jobs.values()).filter((j) => j.status === 'running').length,
  });
});

app.get('/api/server-info', (req, res) => {
  const local = isLocalClient(req);
  const admin = hasAdminAccess(req);
  res.json({
    publicMode: PUBLIC_MODE,
    isLocalClient: local,
    isAdmin: admin,
    port: PORT,
    lanUrls: admin ? getLanUrls(PORT) : [],
  });
});

app.get('/api/qr', async (req, res) => {
  try {
    const text = String(req.query.text || '').trim();
    if (!text || text.length > 512) {
      return res.status(400).send('Invalid QR text');
    }
    const svg = await QRCode.toString(text, {
      type: 'svg',
      margin: 1,
      width: 220,
      color: { dark: '#f3f6f9', light: '#0000' },
    });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(svg);
  } catch {
    res.status(500).send('QR error');
  }
});

app.get('/api/config', async (req, res) => {
  const cfg = await getPublicConfig();
  if (!hasAdminAccess(req)) {
    return res.json({
      hasSpotifyApi: cfg.hasSpotifyApi,
      fileTemplate: cfg.fileTemplate,
      folderStructure: cfg.folderStructure,
      embedLyrics: cfg.embedLyrics,
      audioFormat: cfg.audioFormat,
      normalizeAudio: cfg.normalizeAudio,
      isCustomDefaultDir: false,
      defaultOutputDir: '',
      spotifyClientId: '',
    });
  }
  res.json(cfg);
});

app.post('/api/config', requireAdmin, async (req, res) => {
  try {
    const {
      spotifyClientId,
      spotifyClientSecret,
      defaultOutputDir,
      fileTemplate,
      folderStructure,
      embedLyrics,
      audioFormat,
      normalizeAudio,
    } = req.body || {};
    if (defaultOutputDir && !path.isAbsolute(String(defaultOutputDir).trim())) {
      return res.status(400).json({
        error: 'Thư mục lưu mặc định phải là đường dẫn tuyệt đối (ví dụ: D:\\Music).',
      });
    }
    await saveConfig({
      spotifyClientId,
      spotifyClientSecret,
      defaultOutputDir,
      fileTemplate,
      folderStructure,
      embedLyrics,
      audioFormat,
      normalizeAudio,
    });
    inspectCache.clear();
    res.json(await getPublicConfig());
  } catch (err) {
    res.status(400).json({ error: err.message || 'Không thể lưu cấu hình.' });
  }
});

/* ---------------- Inspect & Jobs ---------------- */

app.post('/api/inspect', inspectLimiter, async (req, res) => {
  try {
    const { url } = req.body || {};
    const collection = await fetchCollection(url);
    inspectCache.set(String(url).trim(), { data: collection, cachedAt: Date.now() });
    inspectCache.set(collection.url, { data: collection, cachedAt: Date.now() });
    res.json(collection);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Không thể phân tích link nhạc.' });
  }
});

app.post('/api/jobs', jobLimiter, async (req, res) => {
  try {
    const {
      url,
      selectedIndexes,
      bitrate = '192',
      audioFormat,
      normalizeAudio,
      customDir,
      fileTemplate,
      folderStructure,
      embedLyrics,
    } = req.body || {};
    if (!url) {
      return res.status(400).json({ error: 'Thiếu link playlist hoặc bài hát.' });
    }

    let collection;
    const cached = inspectCache.get(String(url).trim());
    if (cached && Date.now() - cached.cachedAt < 10 * 60 * 1000) {
      collection = cached.data;
    } else {
      collection = await fetchCollection(url);
      inspectCache.set(collection.url, {
        data: collection,
        cachedAt: Date.now(),
      });
    }

    const job = await createAndRunJob({
      collection,
      selectedIndexes,
      bitrate,
      audioFormat,
      normalizeAudio,
      customDir,
      fileTemplate,
      folderStructure,
      embedLyrics,
      allowCustomDir: hasAdminAccess(req),
    });

    res.json({ jobId: job.jobId, job: serializeJob(job) });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Không thể khởi tạo tác vụ tải.' });
  }
});

app.get('/api/jobs/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tác vụ tải.' });
  res.json(serializeJob(job));
});

app.get('/api/jobs/:jobId/events', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tác vụ tải.' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  job.sseClients.add(res);
  res.write(`event: job\ndata: ${JSON.stringify(serializeJob(job))}\n\n`);

  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    job.sseClients.delete(res);
  });
});

app.post('/api/jobs/:jobId/cancel', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tác vụ tải.' });
  job.abortController.abort();
  res.json({ ok: true });
});

app.post('/api/jobs/:jobId/retry', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tác vụ tải.' });
  if (job.status === 'running') {
    return res.status(409).json({ error: 'Tác vụ đang chạy.' });
  }
  const hasFailed = job.tracks.some(
    (t) => t.status === 'error' || t.status === 'cancelled'
  );
  if (!hasFailed) {
    return res.status(400).json({ error: 'Không có bài hát lỗi nào cần tải lại.' });
  }

  for (const t of job.tracks) {
    if (t.status === 'error' || t.status === 'cancelled') {
      t.status = 'queued';
      t.progress = 0;
      t.error = null;
    }
  }
  job.abortController = new AbortController();
  runJobQueue(job).catch((err) => {
    console.error('Retry queue error:', err);
  });
  res.json({ ok: true, job: serializeJob(job) });
});

app.get('/api/jobs/:jobId/tracks/:index/download', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tác vụ tải.' });

  const trackIndex = Number(req.params.index);
  const track = job.tracks.find((t) => t.index === trackIndex);
  if (!track || track.status !== 'done' || !track.filePath || !fs.existsSync(track.filePath)) {
    return res.status(404).json({ error: 'File âm thanh chưa sẵn sàng.' });
  }

  res.download(track.filePath, track.fileName);
});

app.get('/api/jobs/:jobId/tracks/:index/stream', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tác vụ tải.' });

  const trackIndex = Number(req.params.index);
  const track = job.tracks.find((t) => t.index === trackIndex);
  if (!track || track.status !== 'done' || !track.filePath || !fs.existsSync(track.filePath)) {
    return res.status(404).json({ error: 'File âm thanh chưa sẵn sàng.' });
  }

  res.sendFile(track.filePath, {
    headers: { 'Content-Type': getAudioMimeType(track.fileName) },
  });
});

app.get('/api/jobs/:jobId/download-zip', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tác vụ tải.' });

  const doneTracks = job.tracks.filter(
    (t) => t.status === 'done' && t.filePath && fs.existsSync(t.filePath)
  );
  if (doneTracks.length === 0) {
    return res.status(400).json({ error: 'Chưa có bài hát nào hoàn tất.' });
  }

  streamZipResponse(res, job.playlist.name, doneTracks);
});

/* ---------------- Library, Pro Tools, Duplicates & Export ---------------- */

app.get('/api/library', async (req, res) => {
  const entries = await listLibraryEntries();
  if (!hasAdminAccess(req)) {
    return res.json({
      entries: entries.map((e) => ({ ...e, outputDir: null })),
    });
  }
  res.json({ entries });
});

app.get('/api/library/duplicates', async (_req, res) => {
  res.json(await findLibraryDuplicates());
});

app.post('/api/library/deduplicate', requireAdmin, async (req, res) => {
  try {
    const { items } = req.body || {};
    res.json(await removeDuplicateTracks(items));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/library/:entryId/export', async (req, res) => {
  const entry = await getLibraryEntry(req.params.entryId);
  if (!entry) return res.status(404).json({ error: 'Không tìm thấy playlist trong thư viện.' });
  sendPlaylistExport(res, entry.playlist.name, entry.tracks, req.query.format);
});

app.post('/api/library/:entryId/convert', async (req, res) => {
  const entry = await getLibraryEntry(req.params.entryId);
  if (!entry) return res.status(404).json({ error: 'Không tìm thấy playlist trong thư viện.' });

  const format = VALID_FORMATS.has(req.body?.format) ? req.body.format : 'mp3';
  const bitrate = String(req.body?.bitrate || '192');
  const normalizeAudio = Boolean(req.body?.normalizeAudio);

  const tmpDir = path.join(os.tmpdir(), `spodown-conv-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  await fsp.mkdir(tmpDir, { recursive: true });

  try {
    const convertedFiles = [];
    for (const t of entry.tracks) {
      const srcPath = path.join(entry.outputDir, t.relativePath || t.fileName);
      if (!fs.existsSync(srcPath)) continue;
      const base = path.basename(t.fileName, path.extname(t.fileName));
      const outFileName = `${base}.${format}`;
      const outPath = path.join(tmpDir, outFileName);
      await transcodeAudio({
        inputPath: srcPath,
        outputPath: outPath,
        format,
        bitrate,
        normalizeAudio,
        metadata: { title: t.title, artist: t.artist, album: t.album || entry.playlist.name },
      });
      convertedFiles.push({ filePath: outPath, fileName: outFileName, relativePath: outFileName });
    }

    if (convertedFiles.length === 0) {
      await fsp.rm(tmpDir, { recursive: true, force: true });
      return res.status(400).json({ error: 'Không có file hợp lệ để chuyển đổi.' });
    }

    streamZipResponse(
      res,
      `${entry.playlist.name} (${format.toUpperCase()})`,
      convertedFiles,
      () => fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
    );
  } catch (err) {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    res.status(500).json({ error: err.message || 'Lỗi chuyển đổi hàng loạt.' });
  }
});

app.get('/api/library/:entryId/download-zip', async (req, res) => {
  const entry = await getLibraryEntry(req.params.entryId);
  if (!entry) return res.status(404).json({ error: 'Không tìm thấy playlist trong thư viện.' });

  const fileEntries = [];
  for (const t of entry.tracks) {
    const filePath = path.join(entry.outputDir, t.relativePath || t.fileName);
    if (fs.existsSync(filePath)) {
      fileEntries.push({
        filePath,
        fileName: t.fileName,
        relativePath: t.relativePath || t.fileName,
      });
    }
  }
  if (fileEntries.length === 0) {
    return res.status(404).json({ error: 'Không còn file nhạc nào trên ổ đĩa.' });
  }

  streamZipResponse(res, entry.playlist.name, fileEntries);
});

app.get('/api/library/:entryId/tracks/:fileName/download', async (req, res) => {
  const resolved = await resolveLibraryTrackPath(req.params.entryId, req.params.fileName);
  if (!resolved) return res.status(404).json({ error: 'Không tìm thấy file nhạc.' });
  res.download(resolved.fullPath, resolved.track.fileName);
});

app.get('/api/library/:entryId/tracks/:fileName/stream', async (req, res) => {
  const resolved = await resolveLibraryTrackPath(req.params.entryId, req.params.fileName);
  if (!resolved) return res.status(404).json({ error: 'Không tìm thấy file nhạc.' });
  res.sendFile(resolved.fullPath, {
    headers: { 'Content-Type': getAudioMimeType(resolved.track.fileName) },
  });
});

app.get('/api/library/:entryId/tracks/:fileName/probe', async (req, res) => {
  const resolved = await resolveLibraryTrackPath(req.params.entryId, req.params.fileName);
  if (!resolved) return res.status(404).json({ error: 'Không tìm thấy file nhạc.' });
  try {
    res.json(await probeAudioFile(resolved.fullPath));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/library/:entryId/tracks/:fileName/tags', async (req, res) => {
  const resolved = await resolveLibraryTrackPath(req.params.entryId, req.params.fileName);
  if (!resolved) return res.status(404).json({ error: 'Không tìm thấy file nhạc.' });
  try {
    const tags = await readTrackTags(resolved.fullPath);
    res.json({
      ...tags,
      title: tags.title || resolved.track.title,
      artist: tags.artist || resolved.track.artist,
      album: tags.album || resolved.track.album,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/library/:entryId/tracks/:fileName/tags', requireAdmin, async (req, res) => {
  const resolved = await resolveLibraryTrackPath(req.params.entryId, req.params.fileName);
  if (!resolved) return res.status(404).json({ error: 'Không tìm thấy file nhạc.' });
  try {
    const { title, artist, album, lyrics, coverDataUrl } = req.body || {};
    const updatedTags = await updateTrackTags(resolved.fullPath, {
      title,
      artist,
      album,
      lyrics,
      coverDataUrl,
    });
    const st = await fsp.stat(resolved.fullPath);
    await updateLibraryTrackMeta(req.params.entryId, req.params.fileName, {
      title: updatedTags.title || resolved.track.title,
      artist: updatedTags.artist || resolved.track.artist,
      album: updatedTags.album || resolved.track.album,
      hasLyrics: Boolean(updatedTags.lyrics),
      sizeBytes: st.size,
    });
    res.json({ ok: true, tags: updatedTags });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Không thể cập nhật thẻ ID3.' });
  }
});

app.post('/api/library/:entryId/tracks/:fileName/trim', async (req, res) => {
  const resolved = await resolveLibraryTrackPath(req.params.entryId, req.params.fileName);
  if (!resolved) return res.status(404).json({ error: 'Không tìm thấy file nhạc.' });
  try {
    const { startSec, endSec, fadeIn = true, fadeOut = true } = req.body || {};
    const clipBuffer = await trimAudioClip({
      inputPath: resolved.fullPath,
      startSec,
      endSec,
      fadeIn: Boolean(fadeIn),
      fadeOut: Boolean(fadeOut),
    });

    const outName = `${sanitizeFileName(resolved.track.title, 70)} (Ringtone).mp3`;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="ringtone.mp3"; filename*=UTF-8''${encodeURIComponent(outName)}`
    );
    res.send(clipBuffer);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Không thể cắt đoạn âm thanh.' });
  }
});

app.delete('/api/library/:entryId', requireAdmin, async (req, res) => {
  const ok = await deleteLibraryEntry(req.params.entryId, true);
  if (!ok) return res.status(404).json({ error: 'Không tìm thấy mục thư viện.' });
  res.json({ ok: true });
});

app.delete('/api/library/:entryId/tracks/:fileName', requireAdmin, async (req, res) => {
  const ok = await deleteLibraryTrack(req.params.entryId, req.params.fileName);
  if (!ok) return res.status(404).json({ error: 'Không tìm thấy bài hát.' });
  res.json({ ok: true });
});

/* ---------------- Auto-Sync Watched Playlists ---------------- */

app.get('/api/watched', async (_req, res) => {
  res.json({ watched: await listWatchedPlaylists() });
});

app.post('/api/watched', requireAdmin, async (req, res) => {
  try {
    const { url, bitrate, audioFormat, normalizeAudio } = req.body || {};
    const entry = await addWatchedPlaylist({
      url,
      bitrate,
      audioFormat,
      normalizeAudio,
    });
    res.json({ watched: entry });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Không thể theo dõi playlist này.' });
  }
});

app.delete('/api/watched/:watchId', requireAdmin, async (req, res) => {
  const ok = await removeWatchedPlaylist(req.params.watchId);
  if (!ok) return res.status(404).json({ error: 'Không tìm thấy mục theo dõi.' });
  res.json({ ok: true });
});

app.post('/api/watched/:watchId/sync', requireAdmin, async (req, res) => {
  try {
    const { watched, collection, newTracks } = await checkWatchedPlaylist(
      req.params.watchId,
      true
    );
    if (newTracks.length === 0) {
      return res.json({ newCount: 0, jobId: null, watched });
    }
    const job = await createAndRunJob({
      collection,
      selectedIndexes: newTracks.map((t) => t.index),
      bitrate: watched.bitrate,
      audioFormat: watched.audioFormat,
      normalizeAudio: watched.normalizeAudio,
      allowCustomDir: true,
    });
    res.json({ newCount: newTracks.length, jobId: job.jobId, job: serializeJob(job), watched });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Không thể đồng bộ playlist.' });
  }
});

/* ---------------- Favorites & Custom Playlists ---------------- */

app.get('/api/user-collections', async (_req, res) => {
  res.json(await getUserCollections());
});

app.post('/api/favorites/toggle', async (req, res) => {
  try {
    const { entryId, fileName } = req.body || {};
    res.json(await toggleFavorite(entryId, fileName));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/playlists', async (req, res) => {
  try {
    const playlist = await createCustomPlaylist(req.body?.name);
    res.json({ playlist });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/playlists/:id', async (req, res) => {
  const ok = await deleteCustomPlaylist(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Không tìm thấy playlist.' });
  res.json({ ok: true });
});

app.post('/api/playlists/:id/tracks', async (req, res) => {
  try {
    const { entryId, fileName } = req.body || {};
    const playlist = await addTrackToCustomPlaylist(req.params.id, entryId, fileName);
    res.json({ playlist });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/playlists/:id/tracks', async (req, res) => {
  const { entryId, fileName } = req.body || {};
  const ok = await removeTrackFromCustomPlaylist(req.params.id, entryId, fileName);
  if (!ok) return res.status(404).json({ error: 'Không tìm thấy playlist.' });
  res.json({ ok: true });
});

app.get('/api/playlists/:id/export', async (req, res) => {
  const { playlists } = await getUserCollections();
  const pl = playlists.find((p) => p.id === req.params.id);
  if (!pl) return res.status(404).json({ error: 'Không tìm thấy playlist.' });
  sendPlaylistExport(
    res,
    pl.name,
    pl.items.map((i) => i.track),
    req.query.format
  );
});

app.get('/api/playlists/:id/download-zip', async (req, res) => {
  const { playlists } = await getUserCollections();
  const pl = playlists.find((p) => p.id === req.params.id);
  if (!pl) return res.status(404).json({ error: 'Không tìm thấy playlist.' });

  const fileEntries = [];
  for (const item of pl.items) {
    const resolved = await resolveLibraryTrackPath(item.entryId, item.fileName);
    if (resolved && fs.existsSync(resolved.fullPath)) {
      fileEntries.push({
        filePath: resolved.fullPath,
        fileName: resolved.track.fileName,
        relativePath: resolved.track.fileName,
      });
    }
  }
  if (fileEntries.length === 0) {
    return res.status(404).json({ error: 'Playlist này chưa có bài hát nào.' });
  }
  streamZipResponse(res, pl.name, fileEntries);
});

/* ---------------- Lyrics & OS Folder Helpers ---------------- */

app.get('/api/lyrics', async (req, res) => {
  const title = String(req.query.title || '').trim();
  const artist = String(req.query.artist || '').trim();
  const durationMs = Number(req.query.durationMs) || 0;
  if (!title) {
    return res.status(400).json({ error: 'Thiếu tên bài hát.' });
  }
  res.json(await fetchLyrics({ title, artist, durationMs }));
});

app.post('/api/open-folder', requireAdmin, async (req, res) => {
  try {
    const target = String(req.body?.folderPath || '').trim();
    if (!target || !path.isAbsolute(target)) {
      return res.status(400).json({ error: 'Đường dẫn thư mục không hợp lệ.' });
    }
    const stat = await fsp.stat(target);
    if (!stat.isDirectory()) {
      return res.status(400).json({ error: 'Đường dẫn không phải thư mục.' });
    }

    const cmd =
      process.platform === 'win32'
        ? 'explorer.exe'
        : process.platform === 'darwin'
        ? 'open'
        : 'xdg-open';
    const child = spawn(cmd, [target], { detached: true, stdio: 'ignore' });
    child.unref();
    res.json({ ok: true });
  } catch {
    res.status(400).json({ error: 'Không thể mở thư mục này.' });
  }
});

app.post('/api/pick-folder', requireAdmin, async (_req, res) => {
  if (process.platform !== 'win32') {
    return res.status(400).json({
      error: 'Hộp thoại chọn thư mục hiện hỗ trợ trên Windows. Hãy nhập đường dẫn trực tiếp.',
    });
  }

  const psScript = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$dlg.Description = "Chọn thư mục lưu nhạc"',
    '$dlg.UseDescriptionForTitle = $true',
    'if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Write-Output $dlg.SelectedPath }',
    '$owner.Dispose()',
  ].join('; ');

  try {
    const selectedPath = await new Promise((resolve, reject) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-STA', '-Command', psScript],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
      );
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d.toString('utf8')));
      child.stderr.on('data', (d) => (err += d.toString('utf8')));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve(out.trim());
        else reject(new Error(err.trim() || 'Không mở được hộp thoại chọn thư mục.'));
      });
    });

    if (!selectedPath) {
      return res.json({ cancelled: true, folderPath: null });
    }
    res.json({ cancelled: false, folderPath: selectedPath });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ---------------- V2 Versioned Routes & Health ---------------- */

const runtimeState = {
  isShuttingDown: false,
  publicMode: PUBLIC_MODE,
  dbPool,
  redisClient: activeRedisClient,
  storageClient: activeStorageClient,
  getActiveJobsCount: () =>
    Array.from(jobs.values()).filter((j) => j.status === 'running').length,
};

app.use('/api/v2/health', createHealthRouter(runtimeState));
app.use(
  '/api/v2',
  createV2Router({
    inspectLimiter,
    jobLimiter,
    fetchCollection,
    inspectCache,
    createAndRunJob,
    serializeJob,
    jobs,
    listLibraryEntries,
    fetchLyrics,
    getPublicConfig,
    hasAdminAccess,
    isLocalClient,
    getLanUrls,
    PUBLIC_MODE,
    PORT,
    runtimeState,
    dbPool,
    jwtConfig,
    queueRegistry: activeQueueRegistry,
    eventBroker: activeEventBroker,
    storageClient: activeStorageClient,
    logger: activeLogger,
    metricsRegistry: activeMetrics,
  })
);

app.use(errorHandler);

/* ---------------- Auto-Cleanup TTL (Public Mode) ---------------- */

let cleanupTimer = null;
if (AUTO_CLEANUP_HOURS > 0) {
  const ttlMs = AUTO_CLEANUP_HOURS * 60 * 60 * 1000;
  cleanupTimer = setInterval(async () => {
    const now = Date.now();
    const entries = await listLibraryEntries().catch(() => []);
    for (const entry of entries) {
      if (now - (entry.createdAt || now) > ttlMs) {
        await deleteLibraryEntry(entry.entryId, true).catch(() => {});
      }
    }
  }, 30 * 60 * 1000);
  cleanupTimer.unref();
}

let server = null;

async function shutdown(signalName = 'SIGTERM') {
  if (runtimeState.isShuttingDown) return;
  runtimeState.isShuttingDown = true;
  console.log(`Received ${signalName}, starting graceful shutdown...`);

  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }

  for (const job of jobs.values()) {
    if (job.status === 'running' || job.status === 'queued') {
      job.abortController.abort();
    }
    for (const sseRes of job.sseClients) {
      try {
        sseRes.write(`event: shutdown\ndata: ${JSON.stringify({ reason: signalName })}\n\n`);
        sseRes.end();
      } catch {
        // ignore closed streams
      }
    }
    job.sseClients.clear();
  }

  if (!server) return;
  await new Promise((resolve) => {
    const forceTimer = setTimeout(() => {
      console.warn('Graceful shutdown timeout reached; forcing exit.');
      resolve();
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    server.close(() => {
      clearTimeout(forceTimer);
      resolve();
    });
  });

  if (dbPool && dbPool === getDbPool()) {
    await closeDbPool().catch(() => {});
  }
  await activeQueueRegistry?.close?.().catch(() => {});
  await activeEventBroker?.close?.().catch(() => {});
  if (ownsRedis && activeRedisClient) {
    await activeRedisClient.quit().catch(() => {});
  }
}

function start(port = PORT, host = HOST) {
  return new Promise((resolve) => {
    server = app.listen(port, host, () => {
      const lan = getLanUrls(port);
      console.log(
        `SpoDown server running at http://localhost:${port}${PUBLIC_MODE ? ' [PUBLIC MODE]' : ''}`
      );
      if (lan.length > 0) {
        console.log(`LAN access: ${lan.join(', ')}`);
      }
      resolve(server);
    });
  });
}

return { app, start, shutdown, runtimeState };
}

export function runStandalone() {
  const instance = createServerApp();
  const handleSignal = (sig) => {
    instance.shutdown(sig).finally(() => process.exit(0));
  };
  process.once('SIGTERM', () => handleSignal('SIGTERM'));
  process.once('SIGINT', () => handleSignal('SIGINT'));
  return instance.start();
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runStandalone();
}
