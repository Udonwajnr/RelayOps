import { randomUUID } from 'node:crypto';
import request from 'supertest';

export const PASSWORD = 'correct horse battery';

/** Tests share one database, so every test creates its own uniquely named data. */
export const uniqueEmail = (label = 'user') => `${label}-${randomUUID()}@example.com`;
export const uniqueSlug = () => `org-${randomUUID()}`;

/**
 * Sends a request while a transaction is open, then commits. The pause lets the
 * request reach the lock; if it is too short the test can only pass, not flake.
 */
export async function duringTransaction(db, change, send) {
  let response;
  await db.$transaction(async (tx) => {
    await change(tx);
    response = send().then((res) => res);
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  return response;
}

export const refreshCookie = (res) =>
  res.headers['set-cookie']?.find((cookie) => cookie.startsWith('relayops_refresh='));
/** The name=value part, as a browser would send it back. */
export const cookiePair = (res) => refreshCookie(res).split(';')[0];

export function createApi(app) {
  const as = (user) => {
    const send = (method) => (path, body) => {
      const req = request(app)[method](`/api/v1${path}`);
      if (user) req.set('Authorization', `Bearer ${user.accessToken}`);
      return body === undefined ? req : req.send(body);
    };
    return {
      get: send('get'),
      post: send('post'),
      put: send('put'),
      patch: send('patch'),
      delete: send('delete'),
    };
  };

  async function registerUser(label) {
    const email = uniqueEmail(label);
    const body = { email, password: PASSWORD, name: label ?? 'User' };
    const res = await as().post('/auth/register', body).expect(201);
    return { ...res.body.data.user, accessToken: res.body.data.accessToken, cookie: cookiePair(res) };
  }

  async function createOrganization(owner) {
    const body = { name: 'Acme', slug: uniqueSlug() };
    const res = await as(owner).post('/organizations', body).expect(201);
    return res.body.data;
  }

  /** Joins through a real invitation, then promotes if an owner is wanted. */
  async function addMember(organization, owner, role) {
    const user = await registerUser(role.toLowerCase());
    const path = `/organizations/${organization.id}`;
    const invited = await as(owner)
      .post(`${path}/invitations`, { email: user.email, role: role === 'OWNER' ? 'ADMIN' : role })
      .expect(201);
    await as(user).post('/invitations/accept', { token: invited.body.data.token }).expect(200);
    const members = await as(owner).get(`${path}/members`).expect(200);
    const memberId = members.body.data.find((member) => member.user.id === user.id).id;
    if (role === 'OWNER') {
      await as(owner).patch(`${path}/members/${memberId}`, { role }).expect(200);
    }
    return { ...user, memberId };
  }

  return { as, registerUser, createOrganization, addMember };
}
