import { formatApiError } from '@spodown/shared';

export function errorHandler(err, req, res, _next) {
  const isProd = process.env.NODE_ENV === 'production';
  const { statusCode, payload } = formatApiError(err, req.requestId, isProd);

  if (statusCode >= 500) {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'error',
        requestId: req.requestId || null,
        method: req.method,
        path: req.originalUrl,
        message: err?.message || 'Internal error',
      })
    );
  }

  if (res.headersSent) return;
  res.status(statusCode).json(payload);
}
