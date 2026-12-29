import { pageArgs } from '../../utils/pagination.js';

const INVITATION_FIELDS = {
  id: true,
  email: true,
  role: true,
  expiresAt: true,
  createdAt: true,
};

export const invitationsRepository = {
  deletePending: (db, organizationId, email) =>
    db.invitation.deleteMany({ where: { organizationId, email, acceptedAt: null } }),

  create: (db, data) =>
    db.invitation.create({ data, select: INVITATION_FIELDS }),

  listPending: (db, organizationId, page) => {
    const { afterId, take } = pageArgs(page);
    return db.invitation.findMany({
      where: { organizationId, id: afterId, acceptedAt: null },
      select: INVITATION_FIELDS,
      orderBy: { id: 'asc' },
      take,
    });
  },

  /** Returns null if the invitation is unknown or already accepted. */
  renewPending: async (db, organizationId, id, data) => {
    const [invitation] = await db.invitation.updateManyAndReturn({
      where: { id, organizationId, acceptedAt: null },
      data,
      select: INVITATION_FIELDS,
    });
    return invitation ?? null;
  },

  cancelPending: async (db, organizationId, id) => {
    const { count } = await db.invitation.deleteMany({
      where: { id, organizationId, acceptedAt: null },
    });
    return count === 1;
  },

  /** The only lookup possible before the organization is known. */
  findOrganizationId: async (db, tokenHash) => {
    const [row] = await db.$queryRaw`
      SELECT find_invitation_organization(${tokenHash}) AS "organizationId"`;
    return row.organizationId;
  },

  findByTokenHash: (db, organizationId, tokenHash) =>
    db.invitation.findUnique({ where: { tokenHash, organizationId } }),

  /** Returns false if another request accepted it first. */
  markAccepted: async (db, organizationId, id) => {
    const { count } = await db.invitation.updateMany({
      where: { id, organizationId, acceptedAt: null },
      data: { acceptedAt: new Date() },
    });
    return count === 1;
  },
};
