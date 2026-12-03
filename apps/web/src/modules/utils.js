export const FALLBACK_COVER =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="%231b2430"/></svg>';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatDuration(ms) {
  const totalSec = Math.round((Number(ms) || 0) / 1000);
  if (totalSec <= 0) return '0:00';
  const min = Math.floor(totalSec / 60);
  const sec = String(totalSec % 60).padStart(2, '0');
  return `${min}:${sec}`;
}

export function formatSeconds(secRaw) {
  const secTotal = Math.max(0, Math.floor(Number(secRaw) || 0));
  const min = Math.floor(secTotal / 60);
  const sec = String(secTotal % 60).padStart(2, '0');
  return `${min}:${sec}`;
}

export function formatSize(bytes) {
  if (!bytes) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function parseLrc(syncedLyrics) {
  if (!syncedLyrics) return [];
  const lines = [];
  for (const rawLine of syncedLyrics.split(/\r?\n/)) {
    const match = rawLine.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    if (!match) continue;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    const msStr = (match[3] || '0').padEnd(3, '0').slice(0, 3);
    const timeSec = min * 60 + sec + Number(msStr) / 1000;
    const text = match[4].trim() || '♪ ♪ ♪';
    lines.push({ timeSec, text });
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}
