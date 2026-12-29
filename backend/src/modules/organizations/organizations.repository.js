import { pageArgs } from '../../utils/pagination.js';

const MEMBER_FIELDS = {
  id: true,
  role: true,
  createdAt: true,
  user: { select: { id: true, name: true, email: true } },
};

/**
 * Queries on organization data always filter by organizationId, even though
 * row-level security does too. Either one alone would contain a mistake.
 */
export const organizationsRepository = {
  create: (db, data) => db.organization.create({ data }),
  findById: (db, organizationId) => db.organization.findUnique({ where: { id: organizationId } }),
  update: (db, organizationId, data) =>
    db.organization.update({ where: { id: organizationId }, data }),

  /** Serializes membership changes, so two owners cannot demote each other at once. */
  lock: (db, organizationId) =>
    db.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR UPDATE`,

  listForUser: (db, userId, page) => {
    const { afterId, take } = pageArgs(page);
    return db.organization.findMany({
      where: { id: afterId, members: { some: { userId } } },
      include: { members: { where: { userId }, select: { role: true } } },
      orderBy: { id: 'asc' },
      take,
    });
  },

  findMembership: (db, organizationId, userId) =>
    db.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { id: true, role: true },
    }),
  /** The same in one statement and without a transaction, for every request. */
  findAccess: async (db, organizationId, userId) => {
    const [membership] = await db.$queryRaw`
      SELECT id, role FROM find_membership(${userId}::uuid, ${organizationId}::uuid)`;
    return membership ?? null;
  },
  addMember: (db, data) => db.organizationMember.create({ data }),
  listMembers: (db, organizationId, page) => {
    const { afterId, take } = pageArgs(page);
    return db.organizationMember.findMany({
      where: { organizationId, id: afterId },
      select: MEMBER_FIELDS,
      orderBy: { id: 'asc' },
      take,
    });
  },
  findMember: (db, organizationId, memberId) =>
    db.organizationMember.findUnique({
      where: { id: memberId, organizationId },
      select: MEMBER_FIELDS,
    }),
  isMemberEmail: async (db, organizationId, email) =>
    (await db.organizationMember.count({ where: { organizationId, user: { email } } })) > 0,
  updateMemberRole: (db, organizationId, memberId, role) =>
    db.organizationMember.update({
      where: { id: memberId, organizationId },
      data: { role },
      select: MEMBER_FIELDS,
    }),
  removeMember: (db, organizationId, memberId) =>
    db.organizationMember.delete({ where: { id: memberId, organizationId } }),
  countOwners: (db, organizationId) =>
    db.organizationMember.count({ where: { organizationId, role: 'OWNER' } }),
};
