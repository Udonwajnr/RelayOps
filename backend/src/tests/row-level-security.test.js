import { withOrganization, withUser } from '../database/access-context.js';
import { assertRestrictedDatabaseUser, createPrismaClient } from '../database/client.js';
import { createApi } from './helpers/api.js';
import { createTestApp } from './helpers/test-app.js';
import { OWNER_URL, testEnv } from './helpers/test-env.js';

/**
 * These queries deliberately omit the organization filter, as a buggy
 * repository would, to show that the database contains the mistake.
 */
const prisma = createPrismaClient(testEnv.DATABASE_URL);
const ownerDb = createPrismaClient(OWNER_URL);
const api = createApi(createTestApp({ prisma }).app);
let userA;
let orgA;
let orgB;

beforeAll(async () => {
  userA = await api.registerUser('a');
  orgA = await api.createOrganization(userA);
  const userB = await api.registerUser('b');
  orgB = await api.createOrganization(userB);
  await api.as(userB).post(`/organizations/${orgB.id}/invitations`, { email: userA.email });
});
afterAll(() => Promise.all([prisma.$disconnect(), ownerDb.$disconnect()]));

test('without a context nothing is visible, even on a connection used before', async () => {
  await withOrganization(prisma, orgA.id, (tx) => tx.organization.count());
  expect(await prisma.organization.count()).toBe(0);
  expect(await prisma.organizationMember.count()).toBe(0);
  expect(await prisma.invitation.count()).toBe(0);
});

test('an organization context shows only that organization', async () => {
  await withOrganization(prisma, orgA.id, async (tx) => {
    expect((await tx.organization.findMany()).map(({ id }) => id)).toEqual([orgA.id]);
    const members = await tx.organizationMember.findMany();
    expect(members.map((member) => member.organizationId)).toEqual([orgA.id]);
    expect(await tx.invitation.count()).toBe(0);
  });
});

test('writes to another organization change nothing or fail', async () => {
  await withOrganization(prisma, orgA.id, async (tx) => {
    const updated = await tx.organization.updateMany({
      where: { id: orgB.id },
      data: { name: 'Hacked' },
    });
    const deleted = await tx.organizationMember.deleteMany({ where: { organizationId: orgB.id } });
    expect([updated.count, deleted.count]).toEqual([0, 0]);
  });
  const joinB = { organizationId: orgB.id, userId: userA.id, role: 'OWNER' };
  await expect(
    withOrganization(prisma, orgA.id, (tx) => tx.organizationMember.create({ data: joinB })),
  ).rejects.toThrow(/row-level security/);
});

test('a user context can read, but not change, the user’s memberships', async () => {
  await withUser(prisma, userA.id, async (tx) => {
    expect((await tx.organization.findMany()).map(({ id }) => id)).toEqual([orgA.id]);
    expect(await tx.organizationMember.count()).toBe(1);
    const promoted = await tx.organizationMember.updateMany({ data: { role: 'MEMBER' } });
    expect(promoted.count).toBe(0);
  });
});

test('startup check accepts the restricted user and refuses a superuser', async () => {
  await expect(assertRestrictedDatabaseUser(prisma)).resolves.toBeUndefined();
  await expect(assertRestrictedDatabaseUser(ownerDb)).rejects.toThrow(/restricted user/);
});

test('every table with an organization_id is protected, except by explicit decision', async () => {
  const unprotected = await ownerDb.$queryRaw`
    SELECT c.relname AS name FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id'
    WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
      AND (NOT c.relrowsecurity OR NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = c.oid))`;
  expect(unprotected).toEqual([]);
});

test('the database refuses a webhook that points at another organization’s integration', async () => {
  const integration = await withOrganization(prisma, orgB.id, (tx) =>
    tx.integration.create({
      data: { organizationId: orgB.id, connectorKey: 'rest', name: 'b', config: {} },
    }),
  );
  await withOrganization(prisma, orgA.id, async (tx) => {
    expect(await tx.integration.count()).toBe(0);
  });
  const endpoint = {
    organizationId: orgA.id,
    integrationId: integration.id,
    name: 'x',
    tokenHash: 'cross-tenant',
    verification: {},
    secretCiphertext: 'x',
    keyVersion: 1,
  };
  await expect(
    withOrganization(prisma, orgA.id, (tx) => tx.webhookEndpoint.create({ data: endpoint })),
  ).rejects.toMatchObject({ code: 'P2003' });
});

describe('lists by status', () => {
  const functions = (organizationId) => [
    (tx) => tx.$queryRaw`
      SELECT * FROM integration_execution_ids(${organizationId}::uuid, 'FAILED', NULL, NULL, 10) AS id`,
    (tx) => tx.$queryRaw`
      SELECT * FROM background_job_ids(${organizationId}::uuid, 'FAILED', NULL, NULL, NULL, NULL, 10) AS id`,
  ];
  let expected;

  beforeAll(async () => {
    const integration = await ownerDb.integration.create({
      data: { organizationId: orgB.id, connectorKey: 'rest', name: 'status lists', config: {} },
    });
    const execution = await ownerDb.integrationExecution.create({
      data: {
        organizationId: orgB.id,
        integrationId: integration.id,
        trigger: 'MANUAL',
        method: 'GET',
        url: 'https://example.com/',
        requestMeta: {},
        requestFingerprint: 'x',
        status: 'FAILED',
        errorCode: 'TIMEOUT',
        finishedAt: new Date(),
      },
    });
    const job = await ownerDb.backgroundJob.create({
      data: {
        organizationId: orgB.id,
        queue: 'integration-executions',
        type: 'integration.execute',
        status: 'FAILED',
        errorCode: 'TIMEOUT',
        maxAttempts: 1,
        finishedAt: new Date(),
      },
    });
    expected = [[{ id: execution.id }], [{ id: job.id }]];
  });

  test('the functions answer only for the declared organization', async () => {
    const run = (contextId, organizationId) =>
      withOrganization(prisma, contextId, async (tx) => {
        const results = [];
        for (const call of functions(organizationId)) results.push(await call(tx));
        return results;
      });
    expect(await run(orgB.id, orgB.id)).toEqual(expected);
    expect(await run(orgA.id, orgB.id)).toEqual([[], []]);
    for (const call of functions(orgB.id)) expect(await call(prisma)).toEqual([]);
  });
});
