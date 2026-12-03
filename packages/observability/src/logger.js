const SENSITIVE_KEY_RE =
  /^(authorization|cookie|set-cookie|password|secret|token|jwt|api[_-]?key|client[_-]?secret|access[_-]?key[_-]?id|secret[_-]?access[_-]?key|service[_-]?role[_-]?key)$/i;

const LEVEL_PRIORITY = Object.freeze({
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
});

function sanitizeString(value) {
  return String(value)
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&]X-Amz-Signature=)[^&\s]+/gi, '$1[REDACTED]');
}

export function redactLogData(input, depth = 0) {
  if (input === null || input === undefined) return input;
  if (depth > 5) return '[TRUNCATED]';
  if (typeof input === 'string') return sanitizeString(input);
  if (typeof input !== 'object') return input;
  if (input instanceof Error) {
    return {
      name: input.name,
      message: sanitizeString(input.message),
      code: input.code || undefined,
    };
  }
  if (Array.isArray(input)) {
    return input.slice(0, 25).map((item) => redactLogData(item, depth + 1));
  }
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactLogData(v, depth + 1);
    }
  }
  return out;
}

export function createLogger({
  service = 'spodown-api',
  level = process.env.LOG_LEVEL || 'info',
  bindings = {},
  writeFn = null,
} = {}) {
  const minPriority = LEVEL_PRIORITY[level] || LEVEL_PRIORITY.info;

  const emit = (lvl, msg, meta = {}) => {
    if ((LEVEL_PRIORITY[lvl] || 20) < minPriority) return null;
    const entry = {
      ts: new Date().toISOString(),
      level: lvl,
      service,
      msg: sanitizeString(msg),
      ...redactLogData(bindings),
      ...redactLogData(meta),
    };
    const line = JSON.stringify(entry);
    if (typeof writeFn === 'function') {
      writeFn(line, entry);
    } else if (lvl === 'error') {
      console.error(line);
    } else if (lvl === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
    return entry;
  };

  return {
    debug: (msg, meta) => emit('debug', msg, meta),
    info: (msg, meta) => emit('info', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    error: (msg, meta) => emit('error', msg, meta),
    child: (extraBindings = {}) =>
      createLogger({
        service,
        level,
        bindings: { ...bindings, ...extraBindings },
        writeFn,
      }),
  };
}
