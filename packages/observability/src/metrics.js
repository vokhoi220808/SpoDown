const MAX_ROUTE_SAMPLES = 500;

function computePercentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Number(sorted[idx].toFixed(2));
}

export function normalizeRouteLabel(rawUrl) {
  const pathOnly = String(rawUrl || '/').split('?')[0];
  return pathOnly
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:num');
}

export function createMetricsRegistry({ service = 'spodown-api' } = {}) {
  const startedAt = Date.now();
  let totalRequests = 0;
  const statusClasses = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
  const routeLatencies = new Map(); // routeKey -> { count, errors, samples: number[] }
  const counters = new Map();

  return {
    recordHttpRequest({ method = 'GET', route = '/', statusCode = 200, durationMs = 0 }) {
      totalRequests += 1;
      const cls = `${Math.floor(statusCode / 100)}xx`;
      if (cls in statusClasses) statusClasses[cls] += 1;

      const key = `${method.toUpperCase()} ${normalizeRouteLabel(route)}`;
      if (!routeLatencies.has(key)) {
        routeLatencies.set(key, { count: 0, errors: 0, samples: [] });
      }
      const stat = routeLatencies.get(key);
      stat.count += 1;
      if (statusCode >= 500) stat.errors += 1;
      stat.samples.push(Math.max(0, Number(durationMs) || 0));
      if (stat.samples.length > MAX_ROUTE_SAMPLES) {
        stat.samples.shift();
      }
    },

    incrementCounter(name, delta = 1) {
      counters.set(name, (counters.get(name) || 0) + Number(delta || 1));
    },

    getSnapshot() {
      const allSamples = [];
      const routes = {};

      for (const [key, stat] of routeLatencies.entries()) {
        const sorted = [...stat.samples].sort((a, b) => a - b);
        allSamples.push(...sorted);
        const avg =
          sorted.length > 0
            ? Number((sorted.reduce((a, b) => a + b, 0) / sorted.length).toFixed(2))
            : 0;
        routes[key] = {
          count: stat.count,
          errors5xx: stat.errors,
          avgMs: avg,
          p50Ms: computePercentile(sorted, 50),
          p95Ms: computePercentile(sorted, 95),
          p99Ms: computePercentile(sorted, 99),
        };
      }

      allSamples.sort((a, b) => a - b);
      const overallP95 = computePercentile(allSamples, 95);
      const errorRate5xx =
        totalRequests > 0 ? Number((statusClasses['5xx'] / totalRequests).toFixed(4)) : 0;

      const alerts = [];
      if (totalRequests >= 20 && errorRate5xx > 0.05) {
        alerts.push({
          severity: 'critical',
          code: 'HIGH_5XX_ERROR_RATE',
          message: `5xx error rate ${(errorRate5xx * 100).toFixed(1)}% exceeds 5% SLO`,
        });
      }
      if (allSamples.length >= 20 && overallP95 > 2000) {
        alerts.push({
          severity: 'warning',
          code: 'HIGH_P95_LATENCY',
          message: `API p95 latency ${overallP95}ms exceeds 2000ms SLO`,
        });
      }

      const mem = process.memoryUsage();
      return {
        service,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        memory: {
          rssMb: Math.round(mem.rss / (1024 * 1024)),
          heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
          heapTotalMb: Math.round(mem.heapTotal / (1024 * 1024)),
        },
        http: {
          totalRequests,
          statusClasses: { ...statusClasses },
          errorRate5xx,
          p50Ms: computePercentile(allSamples, 50),
          p95Ms: overallP95,
          p99Ms: computePercentile(allSamples, 99),
        },
        counters: Object.fromEntries(counters.entries()),
        routes,
        alerts,
      };
    },

    toPrometheusText() {
      const snap = this.getSnapshot();
      const lines = [
        '# HELP spodown_http_requests_total Total HTTP requests handled',
        '# TYPE spodown_http_requests_total counter',
        `spodown_http_requests_total{service="${service}"} ${snap.http.totalRequests}`,
        '# HELP spodown_http_requests_5xx_total Total HTTP 5xx responses',
        '# TYPE spodown_http_requests_5xx_total counter',
        `spodown_http_requests_5xx_total{service="${service}"} ${snap.http.statusClasses['5xx']}`,
        '# HELP spodown_http_request_duration_ms_p95 95th percentile HTTP latency in ms',
        '# TYPE spodown_http_request_duration_ms_p95 gauge',
        `spodown_http_request_duration_ms_p95{service="${service}"} ${snap.http.p95Ms}`,
        '# HELP spodown_process_rss_bytes Resident set size memory in bytes',
        '# TYPE spodown_process_rss_bytes gauge',
        `spodown_process_rss_bytes{service="${service}"} ${process.memoryUsage().rss}`,
      ];
      for (const [name, val] of Object.entries(snap.counters)) {
        const safeName = name.replace(/[^a-zA-Z0-9_]/g, '_');
        lines.push(`# TYPE spodown_${safeName} counter`);
        lines.push(`spodown_${safeName}{service="${service}"} ${val}`);
      }
      return `${lines.join('\n')}\n`;
    },
  };
}
