import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '../database/client.js';
import { createApi, duringTransaction, uniqueEmail, uniqueSlug } from './helpers/api.js';
import { createTestApp } from './helpers/test-app.js';
import { OWNER_URL, testEnv } from './helpers/test-env.js';

const prisma = createPrismaClient(testEnv.DATABASE_URL);
const ownerDb = createPrismaClient(OWNER_URL);
const { as, registerUser, createOrganization, addMember } = createApi(createTestApp({ prisma }).app);

afterAll(() => Promise.all([prisma.$disconnect(), ownerDb.$disconnect()]));

const pathOf = (organization) => `/organizations/${organization.id}`;
async function memberIdOf(organization, user) {
  const res = await as(user).get(`${pathOf(organization)}/members`).expect(200);
  return res.body.data.find((member) => member.user.id === user.id).id;
}

describe('organizations', () => {
  test('the creator becomes the owner', async () => {
    const user = await registerUser('ada');
    const slug = uniqueSlug();
    const res = await as(user).post('/organizations', { name: 'Acme', slug }).expect(201);
    expect(res.body.data).toMatchObject({ name: 'Acme', slug, role: 'OWNER' });

    const members = await as(user).get(`${pathOf(res.body.data)}/members`).expect(200);
    expect(members.body).toEqual({
      data: [
        {
          id: expect.any(String),
          role: 'OWNER',
          joinedAt: expect.any(String),
          user: { id: user.id, name: 'ada', email: user.email },
        },
      ],
      meta: { nextCursor: null },
    });
  });

  test('a slug can be used once', async () => {
    const user = await registerUser();
    const { slug } = await createOrganization(user);
    await as(user).post('/organizations', { name: 'Other', slug }).expect(409);
    const second = await createOrganization(user);
    await as(user).patch(pathOf(second), { slug }).expect(409);
  });

  test.each([{ name: 'A' }, { name: 'A', slug: 'Bad Slug' }, { name: 'A', slug: 'abc', id: 'x' }])(
    'rejects invalid input %j',
    async (body) => {
      await as(await registerUser()).post('/organizations', body).expect(400);
    },
  );

  test('lists only the caller’s organizations, page by page', async () => {
    const user = await registerUser();
    await createOrganization(await registerUser());
    const created = [];
    for (let i = 0; i < 3; i += 1) created.push((await createOrganization(user)).id);

    const first = await as(user).get('/organizations?limit=2').expect(200);
    expect(first.body.data).toHaveLength(2);
    const { nextCursor } = first.body.meta;
    const second = await as(user).get(`/organizations?limit=2&cursor=${nextCursor}`).expect(200);
    expect(second.body.meta.nextCursor).toBeNull();
    const ids = [...first.body.data, ...second.body.data].map((org) => org.id);
    expect(ids.sort()).toEqual(created.sort());
    await as(user).get('/organizations?limit=101').expect(400);
  });
});

describe('role permissions', () => {
  const users = {};
  let organization;
  let target;

  beforeAll(async () => {
    users.OWNER = await registerUser('owner');
    organization = await createOrganization(users.OWNER);
    users.ADMIN = await addMember(organization, users.OWNER, 'ADMIN');
    users.MEMBER = await addMember(organization, users.OWNER, 'MEMBER');
    target = await addMember(organization, users.OWNER, 'MEMBER');
    users.OUTSIDER = await registerUser('outsider');
  });

  const requests = {
    read: (user) => as(user).get(pathOf(organization)),
    'list members': (user) => as(user).get(`${pathOf(organization)}/members`),
    update: (user) => as(user).patch(pathOf(organization), { name: 'Renamed' }),
    invite: (user) =>
      as(user).post(`${pathOf(organization)}/invitations`, { email: uniqueEmail() }),
    'change a role': (user) =>
      as(user).patch(`${pathOf(organization)}/members/${target.memberId}`, { role: 'MEMBER' }),
  };

  test.each([
    ['read', 200, 200, 200],
    ['list members', 200, 200, 200],
    ['update', 200, 200, 403],
    ['invite', 201, 201, 403],
    ['change a role', 200, 200, 403],
  ])('%s: owner %i, admin %i, member %i, outsider 404, anonymous 401', async (action, ...expected) => {
    const send = requests[action];
    const statuses = [];
    for (const role of ['OWNER', 'ADMIN', 'MEMBER']) statuses.push((await send(users[role])).status);
    expect(statuses).toEqual(expected);
    await send(users.OUTSIDER).expect(404);
    await send(undefined).expect(401);
  });

  test('a role change applies to the next request', async () => {
    const user = await addMember(organization, users.OWNER, 'ADMIN');
    await requests.update(user).expect(200);
    await as(users.OWNER)
      .patch(`${pathOf(organization)}/members/${user.memberId}`, { role: 'MEMBER' })
      .expect(200);
    await requests.update(user).expect(403);
  });

  test('admins cannot create, change or remove owners', async () => {
    const ownerMemberId = await memberIdOf(organization, users.OWNER);
    const members = `${pathOf(organization)}/members`;
    const admin = as(users.ADMIN);
    await admin.patch(`${members}/${users.ADMIN.memberId}`, { role: 'OWNER' }).expect(403);
    await admin.patch(`${members}/${target.memberId}`, { role: 'OWNER' }).expect(403);
    await admin.patch(`${members}/${ownerMemberId}`, { role: 'MEMBER' }).expect(403);
    await admin.delete(`${members}/${ownerMemberId}`).expect(403);
  });

  test('members can leave but not remove others; removal ends access', async () => {
    const leaver = await addMember(organization, users.OWNER, 'MEMBER');
    const removed = await addMember(organization, users.OWNER, 'MEMBER');
    const members = `${pathOf(organization)}/members`;
    await as(leaver).delete(`${members}/${removed.memberId}`).expect(403);
    await as(leaver).delete(`${members}/${leaver.memberId}`).expect(204);
    await as(users.ADMIN).delete(`${members}/${removed.memberId}`).expect(204);
    await requests.read(leaver).expect(404);
    await requests.read(removed).expect(404);
  });
});

describe('last owner', () => {
  test('cannot leave or be demoted', async () => {
    const owner = await registerUser();
    const organization = await createOrganization(owner);
    const path = `${pathOf(organization)}/members/${await memberIdOf(organization, owner)}`;
    const demoted = await as(owner).patch(path, { role: 'MEMBER' }).expect(409);
    expect(demoted.body.error.code).toBe('LAST_OWNER');
    await as(owner).delete(path).expect(409);
  });

  test('two owners leaving at once cannot both succeed', async () => {
    const first = await registerUser();
    const organization = await createOrganization(first);
    const second = await addMember(organization, first, 'OWNER');
    const firstId = await memberIdOf(organization, first);
    const results = await Promise.all([
      as(first).delete(`${pathOf(organization)}/members/${firstId}`),
      as(second).delete(`${pathOf(organization)}/members/${second.memberId}`),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([204, 409]);
  });
});

test('an owner cannot leave while the other owner is being demoted', async () => {
  const first = await registerUser();
  const organization = await createOrganization(first);
  const second = await addMember(organization, first, 'OWNER');
  const firstId = await memberIdOf(organization, first);
  const res = await duringTransaction(
    ownerDb,
    async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM organizations WHERE id = ${organization.id}::uuid FOR UPDATE`;
      await tx.organizationMember.update({
        where: { id: second.memberId },
        data: { role: 'MEMBER' },
      });
    },
    () => as(first).delete(`${pathOf(organization)}/members/${firstId}`),
  );
  expect(res.status).toBe(409);
});

describe('invitations', () => {
  let owner;
  let organization;
  beforeAll(async () => {
    owner = await registerUser('owner');
    organization = await createOrganization(owner);
  });
  const invite = (email, role) =>
    as(owner).post(`${pathOf(organization)}/invitations`, { email, role });
  const accept = (user, token) => as(user).post('/invitations/accept', { token });

  test('let the invited person join once, with the given role', async () => {
    const guest = await registerUser('guest');
    const { token } = (await invite(guest.email, 'ADMIN').expect(201)).body.data;
    const res = await accept(guest, token).expect(200);
    expect(res.body.data.organization).toMatchObject({ id: organization.id, role: 'ADMIN' });
    await accept(guest, token).expect(404);
    await invite(guest.email).expect(409);
  });

  test('cannot be used by someone else', async () => {
    const thief = await registerUser('thief');
    const { token } = (await invite(uniqueEmail()).expect(201)).body.data;
    await accept(thief, token).expect(403);
    await as(thief).get(pathOf(organization)).expect(404);
  });

  test('expire, and are replaced by a newer invitation', async () => {
    const guest = await registerUser('guest');
    const old = (await invite(guest.email).expect(201)).body.data;
    const current = (await invite(guest.email).expect(201)).body.data;
    await accept(guest, old.token).expect(404);
    await ownerDb.invitation.update({
      where: { id: current.id },
      data: { expiresAt: new Date(0) },
    });
    await accept(guest, current.token).expect(404);
    await accept(guest, 'unknown').expect(404);
  });

  test('the link is shown once, and only a hash is stored', async () => {
    const email = uniqueEmail();
    const { id, token, url } = (await invite(email).expect(201)).body.data;
    expect(url).toBe(`http://localhost:3000/invitations/accept#token=${token}`);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);

    const stored = await ownerDb.invitation.findUnique({ where: { id } });
    expect(JSON.stringify(stored)).not.toContain(token);
    const list = await as(owner).get(`${pathOf(organization)}/invitations?limit=100`).expect(200);
    expect(list.text).not.toContain(token);
    expect(list.body.data.find((invitation) => invitation.id === id)).toEqual({
      id,
      email,
      role: 'MEMBER',
      status: 'PENDING',
      expiresAt: expect.any(String),
      createdAt: expect.any(String),
    });
  });

  test('resending revives an expired invitation and ends the old link', async () => {
    const guest = await registerUser('guest');
    const old = (await invite(guest.email).expect(201)).body.data;
    const path = `${pathOf(organization)}/invitations`;
    await ownerDb.invitation.update({ where: { id: old.id }, data: { expiresAt: new Date(0) } });
    const list = await as(owner).get(`${path}?limit=100`).expect(200);
    expect(list.body.data.find(({ id }) => id === old.id).status).toBe('EXPIRED');

    const renewed = (await as(owner).post(`${path}/${old.id}/resend`).expect(200)).body.data;
    expect(renewed).toMatchObject({ id: old.id, status: 'PENDING' });
    await accept(guest, old.token).expect(404);
    await accept(guest, renewed.token).expect(200);
    // Accepted invitations are finished: not listed, resent or cancelled.
    await as(owner).post(`${path}/${old.id}/resend`).expect(404);
    await as(owner).delete(`${path}/${old.id}`).expect(404);
    const after = await as(owner).get(`${path}?limit=100`).expect(200);
    expect(after.body.data.map(({ id }) => id)).not.toContain(old.id);
  });

  test('a cancelled invitation cannot be accepted', async () => {
    const guest = await registerUser('guest');
    const { id, token } = (await invite(guest.email).expect(201)).body.data;
    await as(owner).delete(`${pathOf(organization)}/invitations/${id}`).expect(204);
    await accept(guest, token).expect(404);
  });

  test('two simultaneous acceptances create one membership', async () => {
    const guest = await registerUser('guest');
    const { token } = (await invite(guest.email).expect(201)).body.data;
    const results = await Promise.all([accept(guest, token), accept(guest, token)]);
    const statuses = results.map((res) => res.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
  });

  test('can be managed by admins, not by members, outsiders or other organizations', async () => {
    const admin = await addMember(organization, owner, 'ADMIN');
    const member = await addMember(organization, owner, 'MEMBER');
    const outsider = await registerUser('outsider');
    const elsewhere = await createOrganization(outsider);
    const { id } = (await invite(uniqueEmail()).expect(201)).body.data;
    const attempts = (user, org = organization) => {
      const path = `${pathOf(org)}/invitations`;
      return [
        () => as(user).get(path),
        () => as(user).post(`${path}/${id}/resend`),
        () => as(user).delete(`${path}/${id}`),
      ];
    };
    for (const attempt of attempts(member)) await attempt().expect(403);
    for (const attempt of attempts(outsider)) await attempt().expect(404);
    const [list, resend, cancel] = attempts(outsider, elsewhere);
    expect((await list().expect(200)).body.data).toEqual([]);
    await resend().expect(404);
    await cancel().expect(404);
    const [, adminResend, adminCancel] = attempts(admin);
    await adminResend().expect(200);
    await adminCancel().expect(204);
  });

  test('cannot grant ownership', async () => {
    await invite(uniqueEmail(), 'OWNER').expect(400);
  });
});

describe('cross-tenant access', () => {
  let mallory;
  let theirs;
  let victim;
  let mine;
  beforeAll(async () => {
    mallory = await registerUser('mallory');
    mine = await createOrganization(mallory);
    victim = await registerUser('victim');
    theirs = await createOrganization(victim);
  });

  test('looks the same as an organization that does not exist', async () => {
    const existing = await as(mallory).get(pathOf(theirs)).expect(404);
    const missing = await as(mallory).get(`/organizations/${randomUUID()}`).expect(404);
    expect(existing.body.error.message).toBe(missing.body.error.message);
  });

  test('is refused for every operation, and nothing changes', async () => {
    const attacker = as(mallory);
    const memberId = await memberIdOf(theirs, victim);
    const path = pathOf(theirs);
    await attacker.patch(path, { name: 'Hacked' }).expect(404);
    await attacker.get(`${path}/members`).expect(404);
    await attacker.post(`${path}/invitations`, { email: mallory.email }).expect(404);
    await attacker.patch(`${path}/members/${memberId}`, { role: 'MEMBER' }).expect(404);
    await attacker.delete(`${path}/members/${memberId}`).expect(404);
    const after = await as(victim).get(path).expect(200);
    expect(after.body.data).toEqual(theirs);
  });

  test('another organization’s member ID does not work under one’s own', async () => {
    const memberId = await memberIdOf(theirs, victim);
    const path = `${pathOf(mine)}/members/${memberId}`;
    await as(mallory).patch(path, { role: 'MEMBER' }).expect(404);
    await as(mallory).delete(path).expect(404);
    await as(victim).get(pathOf(theirs)).expect(200);
  });

  test('malformed IDs are rejected', async () => {
    await as(mallory).get('/organizations/1%27%20OR%201=1').expect(400);
  });
});
