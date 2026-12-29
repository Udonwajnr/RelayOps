import { createHash, randomBytes } from 'node:crypto';

export function generateToken() {
  return randomBytes(32).toString('base64url');
}

/** A fast hash is enough here: the input is 256 random bits, not a password. */
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}
