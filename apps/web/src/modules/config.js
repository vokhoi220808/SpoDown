const STORAGE_API_KEY = 'spodown_api_base_url';
const ENV_API_BASE = String(import.meta.env?.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

export const APP_ENV = import.meta.env?.VITE_APP_ENV || 'development';

export function getApiBaseUrl() {
  try {
    const saved = window.localStorage?.getItem(STORAGE_API_KEY);
    if (saved && /^https?:\/\//i.test(saved.trim())) {
      return saved.trim().replace(/\/+$/, '');
    }
  } catch {
    // ignore storage access issues
  }
  return ENV_API_BASE;
}

export function setApiBaseUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  try {
    if (!clean) {
      window.localStorage?.removeItem(STORAGE_API_KEY);
    } else if (/^https?:\/\//i.test(clean)) {
      window.localStorage?.setItem(STORAGE_API_KEY, clean);
    }
  } catch {
    // ignore
  }
  return getApiBaseUrl();
}

export function isRemoteStaticHostWithoutBackend() {
  if (getApiBaseUrl()) return false;
  if (typeof window === 'undefined') return false;
  const host = String(window.location?.hostname || '').toLowerCase();
  return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
}

export const API_BASE_URL = ENV_API_BASE;

/**
 * Resolve an API endpoint path against the configured Railway API origin (or same-origin locally).
 */
export function apiUrl(path) {
  const base = getApiBaseUrl();
  if (!path) return base;
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

/**
 * Safely parse JSON from fetch responses, returning a descriptive error instead of
 * crashing with "Unexpected end of JSON input" when a static host returns empty or HTML.
 */
export async function parseJsonResponse(res) {
  const rawText = await res.text().catch(() => '');
  const trimmed = String(rawText || '').trim();

  if (!trimmed || trimmed.startsWith('<')) {
    if (isRemoteStaticHostWithoutBackend()) {
      throw new Error(
        'Frontend Vercel chưa kết nối Backend API (Railway). Hãy bấm ⚙ Cài đặt để nhập URL Backend API hoặc cấu hình VITE_API_BASE_URL.'
      );
    }
    throw new Error(
      res.ok
        ? 'Máy chủ trả về dữ liệu không phải JSON.'
        : `Máy chủ không phản hồi JSON hợp lệ (HTTP ${res.status}).`
    );
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error(`Dữ liệu JSON từ máy chủ bị lỗi (HTTP ${res.status}).`);
  }
}
