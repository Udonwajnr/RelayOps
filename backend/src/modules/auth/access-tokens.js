import jwt from 'jsonwebtoken';

const ALGORITHM = 'HS256';
const ISSUER = 'relayops';
const AUDIENCE = 'relayops-api';

export function createAccessTokens({ secret, ttlSeconds }) {
  return {
    ttlSeconds,

    sign: ({ userId, sessionId }) =>
      jwt.sign({ sid: sessionId }, secret, {
        algorithm: ALGORITHM,
        issuer: ISSUER,
        audience: AUDIENCE,
        subject: userId,
        expiresIn: ttlSeconds,
      }),

    /** Returns the token's IDs, or null if it is invalid or expired. */
    verify: (token) => {
      try {
        const { sub, sid } = jwt.verify(token, secret, {
          algorithms: [ALGORITHM],
          issuer: ISSUER,
          audience: AUDIENCE,
        });
        return { userId: sub, sessionId: sid };
      } catch (err) {
        if (err instanceof jwt.JsonWebTokenError) return null;
        throw err;
      }
    },
  };
}
