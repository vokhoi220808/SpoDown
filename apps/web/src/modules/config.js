const rawBase = import.meta.env?.VITE_API_BASE_URL || '';
export const API_BASE_URL = String(rawBase).trim().replace(/\/+$/, '');
export const APP_ENV = import.meta.env?.VITE_APP_ENV || 'development';

/**
 * Resolve an API endpoint path against the configured Railway API origin (or same-origin locally).
 */
export function apiUrl(path) {
  if (!path) return API_BASE_URL;
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}
