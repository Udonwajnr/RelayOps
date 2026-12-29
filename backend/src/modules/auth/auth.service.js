import { randomUUID } from 'node:crypto';
import { isUniqueViolation } from '../../database/client.js';
import { AppError } from '../../utils/app-error.js';
import { generateToken, hashToken } from '../../utils/secure-token.js';
import { createAccessTokens } from './access-tokens.js';
import { unauthenticated } from './auth.errors.js';
import { authRepository as repository } from './auth.repository.js';
import { createPasswordHasher } from './passwords.js';

// Two browser tabs can send the same token at once. Within this window a repeat
// is refused but not treated as theft. It never yields a new token.
const CONCURRENT_REFRESH_MS = 10_000;

export function createAuthService({ prisma, config, logger }) {
  const passwords = createPasswordHasher(config.bcryptCost);
  const accessTokens = createAccessTokens(config.accessToken);

  async function issueTokens(db, { user, familyId, expiresAt }) {
    const refreshToken = generateToken();
    await repository.createRefreshToken(db, {
      userId: user.id,
      familyId,
      tokenHash: hashToken(refreshToken),
      expiresAt,
    });
    const { id, email, name, createdAt } = user;
    return {
      user: { id, email, name, createdAt },
      accessToken: accessTokens.sign({ userId: id, sessionId: familyId }),
      expiresIn: accessTokens.ttlSeconds,
      refreshToken,
      refreshTokenExpiresAt: expiresAt,
    };
  }

  function startSession(db, user) {
    const expiresAt = new Date(Date.now() + config.refreshTokenTtlMs);
    return issueTokens(db, { user, familyId: randomUUID(), expiresAt });
  }

  return {
    /** Optional. See createPasswordHasher. */
    warmUp: passwords.warmUp,

    async register({ email, password, name }) {
      const passwordHash = await passwords.hash(password);
      try {
        return await prisma.$transaction(async (tx) => {
          const user = await repository.createUser(tx, { email, name, passwordHash });
          return startSession(tx, user);
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new AppError(409, 'CONFLICT', 'An account with this email already exists');
        }
        throw err;
      }
    },

    async login({ email, password }) {
      const user = await repository.findUserByEmail(prisma, email);
      const valid = await passwords.verify(password, user?.passwordHash);
      if (!valid || user.disabledAt) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
      }
      return startSession(prisma, user);
    },

    /** Exchanges a refresh token for a new pair. Each token works once. */
    async refresh(presentedToken) {
      if (!presentedToken) throw unauthenticated();
      const tokenHash = hashToken(presentedToken);
      const known = await repository.findRefreshToken(prisma, tokenHash);
      if (!known) throw unauthenticated();
      const { familyId, userId } = known;

      // Failures are returned, not thrown: throwing would roll back the revocation.
      const { outcome, tokens } = await prisma.$transaction(async (tx) => {
        await repository.lockFamily(tx, familyId);
        const current = await repository.findRefreshToken(tx, tokenHash);
        const now = new Date();

        if (current.revokedAt || current.expiresAt <= now || current.user.disabledAt) {
          return { outcome: 'invalid' };
        }
        if (current.usedAt) {
          if (now - current.usedAt < CONCURRENT_REFRESH_MS) return { outcome: 'concurrent' };
          await repository.revokeFamily(tx, familyId);
          return { outcome: 'reused' };
        }
        await repository.markRefreshTokenUsed(tx, current.id, now);
        // Expiry is inherited, so refreshing cannot extend a session forever.
        const { user, expiresAt } = current;
        return { outcome: 'rotated', tokens: await issueTokens(tx, { user, familyId, expiresAt }) };
      });

      if (outcome === 'rotated') return tokens;
      if (outcome === 'concurrent') {
        throw new AppError(409, 'REFRESH_CONFLICT', 'This session was just refreshed, try again');
      }
      if (outcome === 'reused') {
        logger.warn({ userId, sessionId: familyId }, 'Refresh token reused, session revoked');
      }
      throw unauthenticated();
    },

    /** Ends the session. Unknown tokens are ignored, so logout always succeeds. */
    async logout(presentedToken) {
      if (!presentedToken) return;
      const known = await repository.findRefreshToken(prisma, hashToken(presentedToken));
      if (!known) return;
      await prisma.$transaction(async (tx) => {
        await repository.lockFamily(tx, known.familyId);
        await repository.revokeFamily(tx, known.familyId);
      });
    },

    /**
     * Returns the user for an access token. The session is checked in the
     * database, so logout takes effect at once instead of at token expiry.
     */
    async authenticate(accessToken) {
      const claims = accessTokens.verify(accessToken);
      const user = claims && (await repository.findActiveSessionUser(prisma, claims));
      if (!user) throw unauthenticated();
      return user;
    },
  };
}
