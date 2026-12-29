/**
 * Row-level security shows no organization data unless a transaction declares
 * whose data it needs. The settings last for that transaction only, so they
 * cannot leak to the next user of a pooled connection.
 */

/** Only pass an organization ID whose access has already been verified. */
export function withOrganization(prisma, organizationId, work) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
    return work(tx);
  });
}

/** Read access to the user's own memberships and those organizations. */
export function withUser(prisma, userId, work) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    return work(tx);
  });
}
