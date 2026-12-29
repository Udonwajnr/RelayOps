const PUBLIC_USER = { id: true, email: true, name: true, createdAt: true };

export const authRepository = {
  createUser: (db, data) => db.user.create({ data, select: PUBLIC_USER }),

  findUserByEmail: (db, email) =>
    db.user.findUnique({
      where: { email },
      select: { ...PUBLIC_USER, passwordHash: true, disabledAt: true },
    }),

  createRefreshToken: (db, data) => db.refreshToken.create({ data }),

  findRefreshToken: (db, tokenHash) =>
    db.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { ...PUBLIC_USER, disabledAt: true } } },
    }),

  markRefreshTokenUsed: (db, id, usedAt) =>
    db.refreshToken.update({ where: { id }, data: { usedAt } }),

  revokeFamily: (db, familyId) =>
    db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),

  /**
   * Makes rotation and revocation of one session take turns. Without it, a
   * revocation could miss a token that is being issued at the same moment.
   */
  lockFamily: (db, familyId) =>
    db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${familyId}, 0))`,

  /** A session is active while it has an unused, unrevoked, unexpired token. */
  findActiveSessionUser: async (db, { userId, sessionId }) => {
    // One statement, because this runs for every request. Prisma would send two.
    const [user] = await db.$queryRaw`
      SELECT u.id, u.email, u.name, u.created_at AS "createdAt"
      FROM users u
      WHERE u.id = ${userId}::uuid AND u.disabled_at IS NULL AND EXISTS (
        SELECT FROM refresh_tokens t
        WHERE t.family_id = ${sessionId}::uuid AND t.user_id = u.id
          AND t.used_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > now())`;
    return user ?? null;
  },
};
