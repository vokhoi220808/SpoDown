import dns from 'node:dns/promises';
import net from 'node:net';
import {
  ALLOWED_SOURCE_HOSTS,
  VALID_BITRATES,
  VALID_FILE_TEMPLATES,
  VALID_FOLDER_STRUCTURES,
  VALID_FORMATS,
} from './constants.js';
import { ValidationError } from './errors.js';

const MAX_URL_LENGTH = 2048;
const SPOTIFY_URI_REGEX = /^spotify:(playlist|album|track):([a-zA-Z0-9]{10,32})$/;

/**
 * Remove characters invalid on Windows/macOS/Linux filesystems while preserving Unicode.
 */
export function sanitizeFileName(name, maxLength = 120) {
  return (
    String(name || 'untitled')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\.{2,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/, '')
      .slice(0, maxLength) || 'untitled'
  );
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to loopback, private, link-local, or reserved ranges.
 */
export function isPrivateOrReservedIp(ipRaw) {
  const ip = String(ipRaw || '').trim().toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIp(mapped);
    }
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const bare = ip.split('%')[0];
    if (bare === '::' || bare === '::1') return true;
    if (bare.startsWith('fc') || bare.startsWith('fd')) return true; // ULA fc00::/7
    if (
      bare.startsWith('fe8') ||
      bare.startsWith('fe9') ||
      bare.startsWith('fea') ||
      bare.startsWith('feb')
    ) {
      return true; // Link-local fe80::/10
    }
    if (bare.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

/**
 * Strictly validate an incoming media source URL or Spotify URI before network access.
 */
export function validateExternalSourceUrl(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) {
    throw new ValidationError('Vui lòng nhập link Spotify hoặc YouTube.');
  }
  if (input.length > MAX_URL_LENGTH) {
    throw new ValidationError('Đường dẫn quá dài (tối đa 2048 ký tự).');
  }

  if (SPOTIFY_URI_REGEX.test(input)) {
    return { kind: 'spotify-uri', value: input, url: null };
  }

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw new ValidationError('Định dạng đường dẫn không hợp lệ.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ValidationError('Chỉ hỗ trợ giao thức HTTP/HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError('Đường dẫn không được chứa thông tin đăng nhập.');
  }
  if (parsed.port && parsed.port !== '443' && parsed.port !== '80') {
    throw new ValidationError('Cổng kết nối không được phép.');
  }

  const host = parsed.hostname.toLowerCase();
  if (net.isIP(host) || !ALLOWED_SOURCE_HOSTS.has(host)) {
    throw new ValidationError(
      'Tên miền không nằm trong danh sách hỗ trợ (Spotify / YouTube).'
    );
  }

  return { kind: 'http-url', value: parsed.toString(), url: parsed };
}

/**
 * Resolve DNS of an allowlisted host and verify none of its IPs are private/reserved.
 */
export async function assertSafePublicHost(hostname) {
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new ValidationError('Không cho phép kết nối tới địa chỉ IP nội bộ.');
    }
    return;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new ValidationError('Không phân giải được tên miền nguồn.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new ValidationError('Tên miền trỏ tới địa chỉ IP nội bộ bị chặn.');
    }
  }
}

/**
 * Safely follow up to maxRedirects hops for allowlisted shortlinks with DNS/IP SSRF guards.
 */
export async function resolveSafeUrlWithRedirects(
  rawUrl,
  { maxRedirects = 3, userAgent = 'SpoDown/2.0', timeoutMs = 6000 } = {}
) {
  let current = validateExternalSourceUrl(rawUrl).value;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = validateExternalSourceUrl(current);
    if (!validated.url) return current;

    await assertSafePublicHost(validated.url.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': userAgent },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) break;
        const nextUrl = new URL(location, current).toString();
        current = validateExternalSourceUrl(nextUrl).value;
        continue;
      }
      return current;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new ValidationError('Quá số lần chuyển hướng URL cho phép.');
}

export function validateMediaOptions(input = {}) {
  const audioFormat = input.audioFormat ?? 'mp3';
  const bitrate = String(input.bitrate ?? '192');
  const fileTemplate = input.fileTemplate ?? '{index} - {artist} - {title}';
  const folderStructure = input.folderStructure ?? 'flat';

  if (!VALID_FORMATS.has(audioFormat)) {
    throw new ValidationError('Định dạng âm thanh không hợp lệ.');
  }
  if (!VALID_BITRATES.has(bitrate)) {
    throw new ValidationError('Bitrate không hợp lệ (chỉ hỗ trợ 128, 192, 256, 320).');
  }
  if (!VALID_FILE_TEMPLATES.has(fileTemplate)) {
    throw new ValidationError('Mẫu đặt tên file không hợp lệ.');
  }
  if (!VALID_FOLDER_STRUCTURES.has(folderStructure)) {
    throw new ValidationError('Cấu trúc thư mục không hợp lệ.');
  }

  return {
    audioFormat,
    bitrate,
    fileTemplate,
    folderStructure,
    normalizeAudio: Boolean(input.normalizeAudio),
    embedLyrics: input.embedLyrics !== undefined ? Boolean(input.embedLyrics) : true,
  };
}
