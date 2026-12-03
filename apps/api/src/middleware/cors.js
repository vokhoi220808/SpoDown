function parseAllowedOrigins() {
  const raw = String(process.env.CORS_ORIGIN || '').trim();
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(list);
}

export function isOriginAllowed(origin, env = process.env) {
  if (!origin) return true; // Non-browser clients / same-origin requests without Origin header

  const allowed = parseAllowedOrigins();
  if (allowed.has(origin)) return true;

  if (env.NODE_ENV !== 'production') {
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      return true;
    }
  }

  if (env.ALLOW_VERCEL_PREVIEWS === 'true') {
    const slug = String(env.VERCEL_PROJECT_SLUG || '').trim();
    if (slug) {
      const escaped = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const previewRe = new RegExp(`^https:\\/\\/${escaped}(-[a-z0-9-]+)?\\.vercel\\.app$`, 'i');
      if (previewRe.test(origin)) return true;
    }
  }

  return false;
}

export function corsMiddleware(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();

  if (isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET,POST,PUT,DELETE,OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type,Authorization,X-Request-Id,X-Admin-Token,Last-Event-ID'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'X-Request-Id,Content-Disposition'
    );
    res.setHeader('Access-Control-Max-Age', '600');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  }

  if (req.method === 'OPTIONS') {
    return res.status(403).json({
      error: {
        code: 'CORS_FORBIDDEN',
        message: 'Origin không nằm trong danh sách cho phép.',
        requestId: req.requestId || null,
      },
    });
  }
  return next();
}
