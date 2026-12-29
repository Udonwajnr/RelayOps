import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createQueryClient } from '@/components/providers';
import { Toaster } from '@/components/ui/toaster';
import { OrganizationValue } from '@/features/organizations/organization-context';
import { API_URL } from '@/lib/api-client';
import { resetSession } from '@/lib/session';
import { visit } from './navigation';

export const ORGANIZATION = { id: 'org-1', slug: 'acme', name: 'Acme', role: 'ADMIN' };
export const USER = { id: 'user-1', email: 'ada@example.com', name: 'Ada', createdAt: '2026-01-01T00:00:00.000Z' };
export const session = (accessToken = 'token-1') => ({ data: { user: USER, accessToken, expiresIn: 900 } });
export const list = (...items) => ({ data: items, meta: { nextCursor: null } });
export const failure = (status, code, message = code, details = []) => ({
  status,
  body: { error: { code, message, details, requestId: 'request-1' } },
});

/**
 * An API at the level of `fetch`, so that the real client is tested as well.
 * Routes: { 'GET /workflows': body, or a function of { query, body, headers } that
 * returns a body or { status, body, headers } }. Unknown routes fail the request.
 */
export function mockApi(routes) {
  const calls = [];
  global.fetch = jest.fn(async (address, { method, body, headers, signal }) => {
    signal?.throwIfAborted();
    const url = new URL(address);
    const path = url.href.slice(API_URL.length).split('?')[0];
    const call = { method, path, query: Object.fromEntries(url.searchParams), body: body && JSON.parse(body), headers };
    calls.push(call);
    const route = routes[`${method} ${path}`];
    const answer = route === undefined ? failure(404, 'NOT_FOUND', `No route ${method} ${path}`) : typeof route === 'function' ? await route(call) : route;
    const { status = 200, body: payload = answer, headers: sent = {} } = answer?.status ? answer : { body: answer };
    return {
      ok: status < 400,
      status,
      headers: new Headers(sent),
      text: async () => (status === 204 ? '' : JSON.stringify(payload)),
    };
  });
  return { calls, sent: (method, path) => calls.filter((call) => call.method === method && call.path === path) };
}

export function renderApp(ui, { path = '/o/acme', params = {}, role = 'ADMIN' } = {}) {
  visit(path, params);
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const user = userEvent.setup();
  const view = render(
    <QueryClientProvider client={client}>
      <OrganizationValue organization={{ ...ORGANIZATION, role }}>{ui}</OrganizationValue>
      <Toaster />
    </QueryClientProvider>,
  );
  return { user, client, ...view };
}
/** The open dialog. Closed ones stay in the document. */
export const dialog = () => screen.getByRole('dialog');

afterEach(resetSession);
