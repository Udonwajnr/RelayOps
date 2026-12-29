import { createHash } from 'node:crypto';

/** Identifies a request, to tell a repeat from a different one. */
export const fingerprint = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
