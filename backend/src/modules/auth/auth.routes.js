import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { hashToken } from '../../utils/secure-token.js';
import { createAuthController } from './auth.controller.js';
import { loginSchema, registerSchema } from './auth.schemas.js';

export function authRouter({ authService, config, rateLimiter }) {
  const router = Router();
  const controller = createAuthController({ authService, config });
  // One shared budget for the endpoints that accept a password. The others need
  // a 256-bit token, which cannot be guessed, and use the general API limit.
  const passwordLimit = rateLimiter({ name: 'auth', ...config.authRateLimit });

  // Slows down guessing one account's password from many addresses. Only failures
  // count, so that signing in often is not a problem.
  const accountLimit = rateLimiter({
    name: 'auth-account',
    ...config.accountRateLimit,
    key: (req) => hashToken(req.validated.body.email),
    onlyFailures: true,
  });
  authService.warmUp();

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/register', passwordLimit, validate({ body: registerSchema }), controller.register);
  router.post('/login', passwordLimit, validate({ body: loginSchema }), accountLimit, controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', authenticate(authService), controller.me);

  return router;
}
