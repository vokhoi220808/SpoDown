import { fetchSpotifyCollection } from './spotify.js';
import { fetchYouTubeCollection, isYouTubeUrl } from './youtube.js';

/**
 * Inspect either a Spotify URL or a YouTube / YouTube Music URL.
 */
export async function fetchCollection(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) {
    throw new Error('Vui lòng nhập link Spotify hoặc YouTube.');
  }
  if (isYouTubeUrl(input)) {
    return fetchYouTubeCollection(input);
  }
  return fetchSpotifyCollection(input);
}
