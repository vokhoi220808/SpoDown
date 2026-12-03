export * from './logger.js';
export * from './metrics.js';

export function createHttpObservabilityMiddleware({
  logger = null,
  metrics = null,
  logRequests = process.env.LOG_HTTP_REQUESTS === 'true',
} = {}) {
  return (req, res, next) => {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const route = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : req.originalUrl || req.url;

      if (metrics) {
        metrics.recordHttpRequest({
          method: req.method,
          route,
          statusCode: res.statusCode,
          durationMs,
        });
      }

      if (logger && (logRequests || res.statusCode >= 500)) {
        const lvl = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
        logger[lvl]('http.request', {
          requestId: req.requestId || null,
          userId: req.user?.id || null,
          method: req.method,
          path: route,
          statusCode: res.statusCode,
          durationMs: Number(durationMs.toFixed(2)),
        });
      }
    });
    next();
  };
}
