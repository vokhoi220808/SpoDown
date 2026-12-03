import crypto from 'node:crypto';

const SAFE_REQ_ID = /^[a-zA-Z0-9._-]{8,64}$/;

export function requestIdMiddleware(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && SAFE_REQ_ID.test(incoming.trim())
      ? incoming.trim()
      : crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
