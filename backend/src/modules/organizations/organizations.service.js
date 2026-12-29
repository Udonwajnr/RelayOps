import { randomUUID } from 'node:crypto';
import { withOrganization, withUser } from '../../database/access-context.js';
import { isUniqueViolation } from '../../database/client.js';
import { AppError } from '../../utils/app-error.js';
import { toPage } from '../../utils/pagination.js';
import { organizationsRepository as repository } from './organizations.repository.js';
import { assertCan } from './permissions.js';

const toOrganization = ({ id, name, slug, createdAt, updatedAt }, role) => ({
  id,
  name,
  slug,
  role,
  createdAt,
  updatedAt,
});

const toMember = ({ id, role, createdAt, user }) => ({ id, role, joinedAt: createdAt, user });

async function rejectDuplicateSlug(work) {
  try {
    return await work();
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError(409, 'CONFLICT', 'This slug is already in use');
    throw err;
  }
}

export function createOrganizationService({ prisma }) {
  /** Loads both sides of a membership change under a lock, with current roles. */
  async function loadForChange(tx, { organizationId, actorId, memberId }) {
    await repository.lock(tx, organizationId);
    const actor = await repository.findMembership(tx, organizationId, actorId);
    if (!actor) throw new AppError(404, 'NOT_FOUND', 'Organization not found');
    const target = await repository.findMember(tx, organizationId, memberId);
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Member not found');
    return { actor, target };
  }

  async function assertNotLastOwner(tx, organizationId, target) {
    if (target.role === 'OWNER' && (await repository.countOwners(tx, organizationId)) === 1) {
      throw new AppError(409, 'LAST_OWNER', 'An organization must keep at least one owner');
    }
  }

  return {
    findMembership: (userId, organizationId) =>
      repository.findAccess(prisma, organizationId, userId),

    create(userId, { name, slug }) {
      // The ID is chosen here because the insert is only permitted for the
      // organization that the transaction has declared.
      const id = randomUUID();
      return rejectDuplicateSlug(() =>
        withOrganization(prisma, id, async (tx) => {
          const organization = await repository.create(tx, { id, name, slug });
          await repository.addMember(tx, { organizationId: id, userId, role: 'OWNER' });
          return toOrganization(organization, 'OWNER');
        }),
      );
    },

    async list(userId, page) {
      const rows = await withUser(prisma, userId, (tx) =>
        repository.listForUser(tx, userId, page),
      );
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map((org) => toOrganization(org, org.members[0].role)), nextCursor };
    },

    async get(organizationId, role) {
      const organization = await withOrganization(prisma, organizationId, (tx) =>
        repository.findById(tx, organizationId),
      );
      return toOrganization(organization, role);
    },

    async update(organizationId, role, changes) {
      const organization = await rejectDuplicateSlug(() =>
        withOrganization(prisma, organizationId, (tx) =>
          repository.update(tx, organizationId, changes),
        ),
      );
      return toOrganization(organization, role);
    },

    async listMembers(organizationId, page) {
      const rows = await withOrganization(prisma, organizationId, (tx) =>
        repository.listMembers(tx, organizationId, page),
      );
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(toMember), nextCursor };
    },

    updateMemberRole({ organizationId, actorId, memberId, role }) {
      return withOrganization(prisma, organizationId, async (tx) => {
        const { actor, target } = await loadForChange(tx, { organizationId, actorId, memberId });
        assertCan(actor.role, 'member:update');
        // Only owners may create owners or change an existing one.
        if (role === 'OWNER' || target.role === 'OWNER') assertCan(actor.role, 'owner:manage');
        if (role !== 'OWNER') await assertNotLastOwner(tx, organizationId, target);
        return toMember(await repository.updateMemberRole(tx, organizationId, memberId, role));
      });
    },

    /** Any member may leave. Removing someone else needs permission. */
    removeMember({ organizationId, actorId, memberId }) {
      return withOrganization(prisma, organizationId, async (tx) => {
        const { actor, target } = await loadForChange(tx, { organizationId, actorId, memberId });
        if (target.user.id !== actorId) {
          assertCan(actor.role, 'member:remove');
          if (target.role === 'OWNER') assertCan(actor.role, 'owner:manage');
        }
        await assertNotLastOwner(tx, organizationId, target);
        await repository.removeMember(tx, organizationId, memberId);
      });
    },
  };
}
