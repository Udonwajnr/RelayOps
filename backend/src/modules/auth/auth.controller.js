import { parse } from 'cookie';

const REFRESH_COOKIE = 'relayops_refresh';

export function createAuthController({ authService, config }) {
  const cookieOptions = {
    httpOnly: true,
    secure: config.env === 'production',
    sameSite: 'strict',
    path: '/api/v1/auth',
  };

  const readRefreshToken = (req) => parse(req.get('cookie') ?? '')[REFRESH_COOKIE];

  function sendSession(res, status, { refreshToken, refreshTokenExpiresAt, ...body }) {
    res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOptions, expires: refreshTokenExpiresAt });
    res.status(status).json({ data: body });
  }

  return {
    async register(req, res) {
      sendSession(res, 201, await authService.register(req.validated.body));
    },
    async login(req, res) {
      sendSession(res, 200, await authService.login(req.validated.body));
    },
    async refresh(req, res) {
      sendSession(res, 200, await authService.refresh(readRefreshToken(req)));
    },
    async logout(req, res) {
      await authService.logout(readRefreshToken(req));
      res.clearCookie(REFRESH_COOKIE, cookieOptions);
      res.status(204).end();
    },
    me(req, res) {
      res.json({ data: req.user });
    },
  };
}
