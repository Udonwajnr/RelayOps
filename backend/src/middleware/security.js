import cors from 'cors';
import helmet from 'helmet';

export function securityHeaders() {
  return helmet({
    // This service only returns JSON, so nothing should ever load or frame it.
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
  });
}

export function corsPolicy(origin) {
  return cors({
    origin: [origin],
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
  });
}
