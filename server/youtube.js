import { spawn } from 'node:child_process';
import { validateExternalSourceUrl } from '@spodown/shared';

const YOUTUBE_URL_REGEX =
  /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i;
const PYTHON_BIN =
  process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');

export function isYouTubeUrl(rawUrl) {
  return YOUTUBE_URL_REGEX.test(String(rawUrl || '').trim());
}

function cleanChannelName(channel) {
  return String(channel || 'YouTube')
    .replace(/\s*-\s*Topic$/i, '')
    .trim();
}

function splitArtistAndTitle(rawTitle, fallbackChannel) {
  const title = String(rawTitle || 'Unknown Track').trim();
  const sepIdx = title.indexOf(' - ');
  if (sepIdx > 1 && sepIdx < title.length - 3) {
    const artistPart = title.slice(0, sepIdx).trim();
    const songPart = title.slice(sepIdx + 3).trim();
    return { artist: artistPart, title: songPart };
  }
  return { artist: cleanChannelName(fallbackChannel), title };
}

function runYtDlpJson(url) {
  const safeUrl = validateExternalSourceUrl(url).value;
  return new Promise((resolve, reject) => {
    const args = [
      '-m',
      'yt_dlp',
      '--js-runtimes',
      `node:${process.execPath}`,
      '--flat-playlist',
      '--dump-single-json',
      '--no-warnings',
      '--',
      safeUrl,
    ];
    const child = spawn(PYTHON_BIN, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString('utf8')));
    child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0 && stdout.trim()) {
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error('Không thể phân tích dữ liệu JSON từ YouTube.'));
        }
      } else {
        reject(new Error(stderr.trim() || 'Không thể đọc link YouTube này.'));
      }
    });
  });
}

function pickThumbnail(obj) {
  if (obj?.thumbnail) return obj.thumbnail;
  const thumbs = obj?.thumbnails;
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    return thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || null;
  }
  return null;
}

/**
 * Fetch playlist or single video metadata from YouTube / YouTube Music.
 */
export async function fetchYouTubeCollection(rawUrl) {
  const url = String(rawUrl || '').trim();
  const data = await runYtDlpJson(url);

  const isPlaylist = Array.isArray(data.entries) && data.entries.length > 0;
  const collectionCover = pickThumbnail(data);

  if (!isPlaylist) {
    const { artist, title } = splitArtistAndTitle(
      data.track || data.title,
      data.artist || data.uploader || data.channel
    );
    const trackTitle = data.track ? String(data.track).trim() : title;
    const trackArtist = data.artist ? cleanChannelName(data.artist) : artist;
    const videoId = data.id;
    const sourceUrl = data.webpage_url || `https://www.youtube.com/watch?v=${videoId}`;

    return {
      id: videoId || 'yt-track',
      type: 'track',
      platform: 'youtube',
      url: sourceUrl,
      name: trackTitle,
      creator: trackArtist,
      coverUrl: collectionCover,
      themeColor: { r: 229, g: 57, b: 53 },
      totalTracks: 1,
      isCappedAt100: false,
      source: 'youtube',
      tracks: [
        {
          index: 1,
          id: videoId || 'yt-1',
          title: trackTitle,
          artist: trackArtist,
          album: data.album || 'YouTube',
          durationMs: (Number(data.duration) || 0) * 1000,
          coverUrl: collectionCover,
          previewUrl: null,
          sourceUrl,
        },
      ],
    };
  }

  const playlistName = data.title || 'YouTube Playlist';
  const creator = cleanChannelName(data.uploader || data.channel || 'YouTube');

  const tracks = data.entries
    .filter((e) => e && e.id && e.title !== '[Deleted video]' && e.title !== '[Private video]')
    .slice(0, 200)
    .map((entry, idx) => {
      const parsed = splitArtistAndTitle(
        entry.title,
        entry.uploader || entry.channel || creator
      );
      const videoUrl = entry.url?.startsWith('http')
        ? entry.url
        : `https://www.youtube.com/watch?v=${entry.id}`;
      return {
        index: idx + 1,
        id: entry.id,
        title: parsed.title,
        artist: parsed.artist,
        album: playlistName,
        durationMs: (Number(entry.duration) || 0) * 1000,
        coverUrl: pickThumbnail(entry) || collectionCover,
        previewUrl: null,
        sourceUrl: videoUrl,
      };
    });

  if (tracks.length === 0) {
    throw new Error('Playlist YouTube này không có video hợp lệ hoặc đang ở chế độ riêng tư.');
  }

  return {
    id: data.id || 'yt-playlist',
    type: 'playlist',
    platform: 'youtube',
    url,
    name: playlistName,
    creator,
    coverUrl: collectionCover || tracks[0]?.coverUrl || null,
    themeColor: { r: 229, g: 57, b: 53 },
    totalTracks: tracks.length,
    isCappedAt100: false,
    source: 'youtube',
    tracks,
  };
}
