import { randomUUID } from 'node:crypto';

// Caller-supplied IDs end up in logs, so only accept a safe, bounded format.
const VALID_REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;

export function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}
