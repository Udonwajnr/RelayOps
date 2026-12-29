import { withOrganization } from '../../database/access-context.js';
import { isUniqueViolation } from '../../database/client.js';
import { AppError } from '../../utils/app-error.js';
import { toPage } from '../../utils/pagination.js';
import { generateToken, hashToken } from '../../utils/secure-token.js';
import { organizationsRepository } from './organizations.repository.js';
import { invitationsRepository as repository } from './invitations.repository.js';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const invalidInvitation = () =>
  new AppError(404, 'NOT_FOUND', 'This invitation is invalid or has expired');

const unknownInvitation = () => new AppError(404, 'NOT_FOUND', 'Invitation not found');

const withStatus = (invitation) => ({
  ...invitation,
  status: invitation.expiresAt > new Date() ? 'PENDING' : 'EXPIRED',
});

export function createInvitationService({ prisma, config }) {
  /**
   * RelayOps sends no email: the inviter passes the link on. It is returned only
   * when issued, because the database keeps just the hash. The token is in the
   * URL fragment, which browsers do not send to servers or in Referer headers.
   */
  const withLink = (invitation, token) => ({
    ...withStatus(invitation),
    token,
    url: `${config.corsOrigin}/invitations/accept#token=${token}`,
  });

  return {
    /** Inviting the same address again replaces the earlier invitation. */
    async create({ organizationId, email, role, invitedById }) {
      const token = generateToken();
      try {
        const invitation = await withOrganization(prisma, organizationId, async (tx) => {
          if (await organizationsRepository.isMemberEmail(tx, organizationId, email)) {
            throw new AppError(409, 'CONFLICT', 'This person is already a member');
          }
          await repository.deletePending(tx, organizationId, email);
          return repository.create(tx, {
            organizationId,
            email,
            role,
            invitedById,
            tokenHash: hashToken(token),
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
          });
        });
        return withLink(invitation, token);
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new AppError(409, 'CONFLICT', 'This person was just invited');
        }
        throw err;
      }
    },

    async list(organizationId, page) {
      const rows = await withOrganization(prisma, organizationId, (tx) =>
        repository.listPending(tx, organizationId, page),
      );
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(withStatus), nextCursor };
    },

    /** Issues a new link and expiry. The previous link stops working. */
    async resend({ organizationId, invitationId }) {
      const token = generateToken();
      const invitation = await withOrganization(prisma, organizationId, (tx) =>
        repository.renewPending(tx, organizationId, invitationId, {
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        }),
      );
      if (!invitation) throw unknownInvitation();
      return withLink(invitation, token);
    },

    async cancel({ organizationId, invitationId }) {
      const cancelled = await withOrganization(prisma, organizationId, (tx) =>
        repository.cancelPending(tx, organizationId, invitationId),
      );
      if (!cancelled) throw unknownInvitation();
    },

    async accept({ user, token }) {
      const tokenHash = hashToken(token);
      const organizationId = await repository.findOrganizationId(prisma, tokenHash);
      if (!organizationId) throw invalidInvitation();

      try {
        // Holding a valid token is what authorizes access to this organization.
        return await withOrganization(prisma, organizationId, async (tx) => {
          const invitation = await repository.findByTokenHash(tx, organizationId, tokenHash);
          if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date()) {
            throw invalidInvitation();
          }
          if (invitation.email !== user.email) {
            throw new AppError(403, 'FORBIDDEN', 'This invitation is for another email address');
          }
          if (!(await repository.markAccepted(tx, organizationId, invitation.id))) {
            throw invalidInvitation();
          }
          const { role } = invitation;
          await organizationsRepository.addMember(tx, { organizationId, userId: user.id, role });
          const { id, name, slug } = await organizationsRepository.findById(tx, organizationId);
          return { organization: { id, name, slug, role } };
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new AppError(409, 'CONFLICT', 'You are already a member of this organization');
        }
        throw err;
      }
    },
  };
}
