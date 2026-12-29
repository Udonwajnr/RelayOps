import { unauthenticated } from '../modules/auth/auth.errors.js';

/** Requires a valid bearer token and sets req.user. */
export function authenticate(authService) {
  return async (req, res, next) => {
    const [, token] = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') ?? '') ?? [];
    if (!token) throw unauthenticated();
    req.user = await authService.authenticate(token);
    next();
  };
}
