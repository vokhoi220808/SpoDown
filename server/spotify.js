import { getConfig } from './config.js';

const SPOTIFY_URL_REGEX =
  /(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album|track)\/|spotify:(playlist|album|track):)([a-zA-Z0-9]{10,32})/;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

let cachedApiToken = null;
let cachedApiTokenExpiresAt = 0;

/**
 * Resolve shortened Spotify links (spotify.link / spotify.app.link) and extract type + id.
 */
export async function parseSpotifyUrl(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) {
    throw new Error('Vui lòng nhập link Spotify playlist, album hoặc bài hát.');
  }

  let candidate = input;
  if (/^https?:\/\/(spotify\.link|spotify\.app\.link)\//i.test(candidate)) {
    const res = await fetch(candidate, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT },
    });
    candidate = res.url || candidate;
  }

  const match = candidate.match(SPOTIFY_URL_REGEX);
  if (!match) {
    throw new Error(
      'Link Spotify không hợp lệ. Ví dụ đúng: https://open.spotify.com/playlist/...'
    );
  }

  const type = match[1] || match[2];
  const id = match[3];
  return {
    type,
    id,
    canonicalUrl: `https://open.spotify.com/${type}/${id}`,
  };
}

function pickCoverUrl(entity) {
  const viImages = entity?.visualIdentity?.image;
  if (Array.isArray(viImages) && viImages.length > 0) {
    const sorted = [...viImages].sort(
      (a, b) => (b.maxWidth || 0) - (a.maxWidth || 0)
    );
    if (sorted[0]?.url) return sorted[0].url;
  }
  const coverSources = entity?.coverArt?.sources;
  if (Array.isArray(coverSources) && coverSources.length > 0) {
    const sorted = [...coverSources].sort(
      (a, b) => (b.width || 0) - (a.width || 0)
    );
    if (sorted[0]?.url) return sorted[0].url;
  }
  return null;
}

function extractThemeColor(entity) {
  const bg = entity?.visualIdentity?.backgroundBase;
  if (bg && Number.isFinite(bg.red) && Number.isFinite(bg.green) && Number.isFinite(bg.blue)) {
    return { r: bg.red, g: bg.green, b: bg.blue };
  }
  return null;
}

function normalizeArtist(subtitle, fallback = 'Unknown Artist') {
  if (!subtitle) return fallback;
  return String(subtitle)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function getSpotifyApiToken(clientId, clientSecret) {
  if (cachedApiToken && Date.now() < cachedApiTokenExpiresAt - 30_000) {
    return cachedApiToken;
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) {
    throw new Error(`Spotify API auth HTTP ${res.status}`);
  }
  const data = await res.json();
  cachedApiToken = data.access_token;
  cachedApiTokenExpiresAt = Date.now() + (data.expires_in || 3600) * 1000;
  return cachedApiToken;
}

async function fetchViaSpotifyApi(type, id, canonicalUrl, token) {
  const headers = { Authorization: `Bearer ${token}` };

  if (type === 'track') {
    const res = await fetch(`https://api.spotify.com/v1/tracks/${id}`, { headers });
    if (!res.ok) throw new Error(`Spotify API HTTP ${res.status}`);
    const t = await res.json();
    const coverUrl = t.album?.images?.[0]?.url || null;
    const artist = (t.artists || []).map((a) => a.name).join(', ') || 'Unknown Artist';
    return {
      id,
      type,
      url: canonicalUrl,
      name: t.name,
      creator: artist,
      coverUrl,
      themeColor: null,
      totalTracks: 1,
      isCappedAt100: false,
      source: 'api',
      tracks: [
        {
          index: 1,
          id: t.id,
          title: t.name,
          artist,
          album: t.album?.name || t.name,
          durationMs: t.duration_ms || 0,
          coverUrl,
          previewUrl: t.preview_url || null,
        },
      ],
    };
  }

  if (type === 'album') {
    const res = await fetch(`https://api.spotify.com/v1/albums/${id}`, { headers });
    if (!res.ok) throw new Error(`Spotify API HTTP ${res.status}`);
    const album = await res.json();
    const coverUrl = album.images?.[0]?.url || null;
    const creator = (album.artists || []).map((a) => a.name).join(', ') || 'Spotify';
    const items = [...(album.tracks?.items || [])];
    let nextUrl = album.tracks?.next || null;
    while (nextUrl && items.length < 1000) {
      const pageRes = await fetch(nextUrl, { headers });
      if (!pageRes.ok) break;
      const page = await pageRes.json();
      items.push(...(page.items || []));
      nextUrl = page.next || null;
    }
    const tracks = items.map((t, idx) => ({
      index: idx + 1,
      id: t.id || `${id}-${idx + 1}`,
      title: t.name,
      artist: (t.artists || []).map((a) => a.name).join(', ') || creator,
      album: album.name,
      durationMs: t.duration_ms || 0,
      coverUrl,
      previewUrl: t.preview_url || null,
    }));
    return {
      id,
      type,
      url: canonicalUrl,
      name: album.name,
      creator,
      coverUrl,
      themeColor: null,
      totalTracks: tracks.length,
      isCappedAt100: false,
      source: 'api',
      tracks,
    };
  }

  // Playlist (paginated up to 1000 tracks)
  const plRes = await fetch(`https://api.spotify.com/v1/playlists/${id}`, { headers });
  if (!plRes.ok) throw new Error(`Spotify API HTTP ${plRes.status}`);
  const pl = await plRes.json();
  const coverUrl = pl.images?.[0]?.url || null;
  const creator = pl.owner?.display_name || 'Spotify';

  const rawItems = [...(pl.tracks?.items || [])];
  let nextUrl = pl.tracks?.next || null;
  while (nextUrl && rawItems.length < 1000) {
    const pageRes = await fetch(nextUrl, { headers });
    if (!pageRes.ok) break;
    const page = await pageRes.json();
    rawItems.push(...(page.items || []));
    nextUrl = page.next || null;
  }

  const tracks = rawItems
    .map((entry) => entry?.track)
    .filter((t) => t && t.name && !t.is_local)
    .map((t, idx) => ({
      index: idx + 1,
      id: t.id || `${id}-${idx + 1}`,
      title: t.name,
      artist: (t.artists || []).map((a) => a.name).join(', ') || creator,
      album: t.album?.name || pl.name,
      durationMs: t.duration_ms || 0,
      coverUrl: t.album?.images?.[0]?.url || coverUrl,
      previewUrl: t.preview_url || null,
    }));

  return {
    id,
    type,
    url: canonicalUrl,
    name: pl.name,
    creator,
    coverUrl,
    themeColor: null,
    totalTracks: tracks.length,
    isCappedAt100: false,
    source: 'api',
    tracks,
  };
}

async function fetchViaEmbed(type, id, canonicalUrl) {
  const embedUrl = `https://open.spotify.com/embed/${type}/${id}`;
  const response = await fetch(embedUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(
        'Không tìm thấy playlist/bài hát này (có thể link sai hoặc playlist đang ở chế độ Private).'
      );
    }
    throw new Error(`Spotify trả về lỗi HTTP ${response.status}.`);
  }

  const html = await response.text();
  const nextDataMatch = html.match(
    /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/
  );

  if (!nextDataMatch) {
    throw new Error(
      'Không thể đọc dữ liệu từ trang Spotify. Playlist có thể bị đặt ở chế độ riêng tư.'
    );
  }

  let nextData;
  try {
    nextData = JSON.parse(nextDataMatch[1]);
  } catch {
    throw new Error('Dữ liệu Spotify trả về không đúng định dạng JSON.');
  }

  const entity = nextData?.props?.pageProps?.state?.data?.entity;
  if (!entity) {
    throw new Error(
      'Không tìm thấy thông tin playlist. Hãy chắc chắn playlist đang ở chế độ Public.'
    );
  }

  const coverUrl = pickCoverUrl(entity);
  const themeColor = extractThemeColor(entity);
  const collectionName = entity.name || entity.title || 'Spotify Playlist';
  const creator = normalizeArtist(entity.subtitle, 'Spotify');

  let rawTracks = [];
  if (type === 'track') {
    const artistNames = Array.isArray(entity.artists)
      ? entity.artists.map((a) => a.name).filter(Boolean).join(', ')
      : normalizeArtist(entity.subtitle);
    rawTracks = [
      {
        uri: entity.uri || `spotify:track:${id}`,
        title: entity.name || entity.title || 'Unknown Track',
        subtitle: artistNames,
        duration: entity.duration || 0,
        audioPreview: entity.audioPreview || null,
      },
    ];
  } else {
    rawTracks = Array.isArray(entity.trackList) ? entity.trackList : [];
  }

  const tracks = rawTracks
    .filter((item) => item && (item.title || item.name))
    .map((item, idx) => {
      const uriParts = String(item.uri || '').split(':');
      const trackId = uriParts[2] || `${id}-${idx + 1}`;
      return {
        index: idx + 1,
        id: trackId,
        title: String(item.title || item.name).trim(),
        artist: normalizeArtist(item.subtitle, creator),
        album: collectionName,
        durationMs: Number(item.duration) || 0,
        coverUrl,
        previewUrl: item.audioPreview?.url || null,
      };
    });

  if (tracks.length === 0) {
    throw new Error('Playlist này hiện không có bài hát nào hoặc đang bị ẩn.');
  }

  return {
    id,
    type,
    url: canonicalUrl,
    name: collectionName,
    creator,
    coverUrl,
    themeColor,
    totalTracks: tracks.length,
    isCappedAt100: type === 'playlist' && tracks.length >= 100,
    source: 'embed',
    tracks,
  };
}

/**
 * Fetch playlist / album / track metadata using Spotify API (if configured) or public embed fallback.
 */
export async function fetchSpotifyCollection(rawUrl) {
  const { type, id, canonicalUrl } = await parseSpotifyUrl(rawUrl);
  const cfg = await getConfig();

  if (cfg.spotifyClientId && cfg.spotifyClientSecret) {
    try {
      const token = await getSpotifyApiToken(
        cfg.spotifyClientId,
        cfg.spotifyClientSecret
      );
      const apiCollection = await fetchViaSpotifyApi(type, id, canonicalUrl, token);
      // Enrich themeColor from embed if helpful (non-blocking best-effort)
      try {
        const embedMeta = await fetchViaEmbed(type, id, canonicalUrl);
        if (embedMeta.themeColor) apiCollection.themeColor = embedMeta.themeColor;
        // Fill any missing previewUrl from embed track list
        const previewById = new Map(
          embedMeta.tracks.filter((t) => t.previewUrl).map((t) => [t.id, t.previewUrl])
        );
        for (const t of apiCollection.tracks) {
          if (!t.previewUrl && previewById.has(t.id)) {
            t.previewUrl = previewById.get(t.id);
          }
        }
      } catch {
        // Ignore embed enrichment failure
      }
      return apiCollection;
    } catch {
      // Fall back to embed for editorial playlists (37i9dQZF...) or transient API errors
    }
  }

  return fetchViaEmbed(type, id, canonicalUrl);
}
