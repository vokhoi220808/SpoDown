/**
 * Fetch plain and LRC-synchronized lyrics from LRCLIB.
 * @param {{ title: string, artist?: string, durationMs?: number }} params
 */
export async function fetchLyrics({ title, artist = '', durationMs = 0 }) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    return { found: false, plainLyrics: null, syncedLyrics: null };
  }

  const primaryArtist = String(artist || '').split(',')[0].trim();
  const params = new URLSearchParams({
    track_name: cleanTitle,
    artist_name: primaryArtist,
  });
  if (durationMs > 0) {
    params.set('duration', String(Math.round(durationMs / 1000)));
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const lrcRes = await fetch(`https://lrclib.net/api/get?${params}`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'SpoDown/2.1' },
    });
    clearTimeout(timer);

    if (lrcRes.ok) {
      const data = await lrcRes.json();
      if (data.plainLyrics || data.syncedLyrics) {
        return {
          found: true,
          plainLyrics: data.plainLyrics || stripLrcTimestamps(data.syncedLyrics),
          syncedLyrics: data.syncedLyrics || null,
        };
      }
    }

    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), 5000);
    const searchRes = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${primaryArtist} ${cleanTitle}`.trim())}`,
      {
        signal: controller2.signal,
        headers: { 'User-Agent': 'SpoDown/2.1' },
      }
    );
    clearTimeout(timer2);

    if (searchRes.ok) {
      const list = await searchRes.json();
      const first = Array.isArray(list)
        ? list.find((x) => x.syncedLyrics || x.plainLyrics)
        : null;
      if (first) {
        return {
          found: true,
          plainLyrics: first.plainLyrics || stripLrcTimestamps(first.syncedLyrics),
          syncedLyrics: first.syncedLyrics || null,
        };
      }
    }
  } catch {
    // Graceful fallback if network or LRCLIB is unavailable
  }

  return { found: false, plainLyrics: null, syncedLyrics: null };
}

function stripLrcTimestamps(synced) {
  if (!synced) return null;
  return String(synced)
    .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s*/g, '')
    .trim();
}
