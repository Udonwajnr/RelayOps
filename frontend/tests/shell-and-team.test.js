import { screen, waitFor, within } from '@testing-library/react';
import { AppShell } from '@/components/app-shell';
import { Team } from '@/features/team/team';
import { can } from '@/lib/permissions';
import { can as backendCan } from '../../backend/src/modules/organizations/permissions.js';
import { failure, list, mockApi, ORGANIZATION, renderApp, session, USER } from './helpers/app';
import { login } from '@/lib/session';
import { dialog } from './helpers/app';

const person = (id, role, name) => ({ id: `m-${id}`, role, joinedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z', user: { id, name, email: `${id}@example.com` } });
const MEMBERS = '/organizations/org-1/members';
const INVITATIONS = '/organizations/org-1/invitations';
const routes = {
  'POST /auth/login': session(),
  'GET /organizations': list(ORGANIZATION),
  [`GET ${MEMBERS}`]: list(person(USER.id, 'ADMIN', 'Ada'), person('user-2', 'MEMBER', 'Max'), person('user-3', 'OWNER', 'Grace')),
  [`GET ${INVITATIONS}`]: list(),
};
async function open(ui, options, extra) {
  const api = mockApi({ ...routes, ...extra });
  await login({});
  return { api, ...renderApp(ui, options) };
}

test('permissions are those of the backend', () => {
  const all = ['organization:update', 'member:invite', 'member:update', 'member:remove', 'owner:manage', 'integration:manage', 'integration:execute', 'workflow:manage', 'workflow:execute', 'webhook:manage'];
  for (const role of ['OWNER', 'ADMIN', 'MEMBER']) {
    expect(all.filter((permission) => can(role, permission))).toEqual(all.filter((permission) => backendCan(role, permission)));
  }
});

describe('navigation', () => {
  const shell = (
    <AppShell>
      <p>Content</p>
    </AppShell>
  );
  test('marks the current section, also on pages below it', async () => {
    await open(shell, { path: '/o/acme/workflows/wf-1', params: { org: 'acme' } });
    const [nav] = screen.getAllByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Workflows' })).toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
    expect(within(nav).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      ['', '/workflows', '/integrations', '/executions', '/team', '/settings'].map((path) => `/o/acme${path}`),
    );
  });
  test('opens in a dialog on small screens, and closes after a choice', async () => {
    const { user } = await open(shell, { path: '/o/acme', params: { org: 'acme' } });
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    const menu = within(screen.getByRole('dialog', { name: 'Navigation' }));
    await user.click(menu.getByRole('link', { name: 'Team' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  test('remembers a collapsed sidebar', async () => {
    const { user, unmount } = await open(shell, { path: '/o/acme', params: { org: 'acme' } });
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    unmount();
    await open(shell, { path: '/o/acme', params: { org: 'acme' } });
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });
});

describe('team', () => {
  const at = { path: '/o/acme/team' };
  test('admins change members, but not owners', async () => {
    const { user, api } = await open(<Team />, at, { [`PATCH ${MEMBERS}/m-user-2`]: { data: person('user-2', 'ADMIN', 'Max') } });
    await user.selectOptions(await screen.findByLabelText('Role of Max'), 'ADMIN');
    await waitFor(() => expect(api.sent('PATCH', `${MEMBERS}/m-user-2`)[0].body).toEqual({ role: 'ADMIN' }));
    expect(screen.queryByLabelText('Role of Grace')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Grace' })).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('Role of Max')).queryByRole('option', { name: 'Owner' })).not.toBeInTheDocument();
  });
  test('members only see who is there', async () => {
    const { api } = await open(<Team />, { ...at, role: 'MEMBER' });
    await screen.findByText('Grace');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Invite|Remove/ })).not.toBeInTheDocument();
    expect(api.sent('GET', INVITATIONS)).toHaveLength(0);
  });
  test('an invitation gives a link to share', async () => {
    const url = 'http://localhost:3000/invitations/accept#token';
    const { user } = await open(<Team />, at, {
      [`POST ${INVITATIONS}`]: { status: 201, body: { data: { id: 'i-1', email: 'new@example.com', role: 'MEMBER', url, token: 'token', expiresAt: '2026-02-01T00:00:00.000Z' } } },
    });
    await user.click(await screen.findByRole('button', { name: 'Invite member' }));
    await user.type(within(dialog()).getByLabelText('Email'), 'new@example.com');
    await user.click(within(dialog()).getByRole('button', { name: /invit/i }));
    expect(await screen.findByText(url)).toBeInTheDocument();
    expect(screen.getByText('Send this link yourself')).toBeInTheDocument();
  });
  test('says why a change was refused', async () => {
    const { user } = await open(<Team />, at, { [`PATCH ${MEMBERS}/m-user-2`]: failure(403, 'FORBIDDEN', 'You may not do this') });
    await user.selectOptions(await screen.findByLabelText('Role of Max'), 'ADMIN');
    expect(await screen.findByText('You may not do this')).toBeInTheDocument();
  });
});
