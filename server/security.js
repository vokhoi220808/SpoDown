import os from 'node:os';

export const PUBLIC_MODE = process.env.PUBLIC_MODE === 'true';
export const ADMIN_TOKEN = String(process.env.ADMIN_TOKEN || '').trim();
export const AUTO_CLEANUP_HOURS = Math.max(
  0,
  Number(process.env.AUTO_CLEANUP_HOURS ?? (PUBLIC_MODE ? 12 : 0))
);

export function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

export function isLoopbackIp(ip) {
  return (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip === '::ffff:127.0.0.1' ||
    ip === 'localhost'
  );
}

/**
 * Returns true only when the server is NOT forced into PUBLIC_MODE
 * and the request originates directly from the host loopback interface.
 */
export function isLocalClient(req) {
  if (PUBLIC_MODE) return false;
  if (req.headers['x-forwarded-for']) return false;
  return isLoopbackIp(req.socket?.remoteAddress || '');
}

/**
 * Guard admin-only actions (OS folder dialogs, server config edits, library deletion in public mode).
 */
export function hasAdminAccess(req) {
  if (isLocalClient(req)) return true;
  if (ADMIN_TOKEN && req.headers['x-admin-token'] === ADMIN_TOKEN) return true;
  return false;
}

export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

/**
 * Sliding-window per-IP rate limiter for public-facing API endpoints.
 */
export function createRateLimiter({ windowMs, max, message }) {
  const hits = new Map();

  // Periodically prune expired entries to prevent unbounded memory growth
  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) hits.delete(ip);
      else hits.set(ip, fresh);
    }
  }, Math.min(windowMs, 60_000));
  timer.unref();

  return (req, res, next) => {
    if (isLocalClient(req)) return next();

    const ip = getClientIp(req);
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(ip) || []).filter((ts) => ts > cutoff);

    if (recent.length >= max) {
      return res.status(429).json({
        error:
          message ||
          'Bạn gửi quá nhiều yêu cầu liên tiếp. Vui lòng đợi một lát rồi thử lại.',
      });
    }

    recent.push(now);
    hits.set(ip, recent);
    next();
  };
}

export function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const ifaceList of Object.values(nets)) {
    for (const iface of ifaceList || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}
