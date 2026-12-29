import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Providers } from '@/components/providers';
import { GuestGate } from '@/features/auth/guest-gate';
import { LoginForm } from '@/features/auth/login-form';
import { RegisterForm } from '@/features/auth/register-form';
import { SessionGate } from '@/features/auth/session-gate';
import { get } from '@/lib/api-client';
import { safePath } from '@/lib/safe-path';
import { failure, mockApi, session } from './helpers/app';
import { usePathname, visit } from './helpers/navigation';

const signedOut = failure(401, 'UNAUTHENTICATED');
const address = () => window.location.pathname + window.location.search;
const show = (ui, href) => {
  visit(href);
  return { user: userEvent.setup(), ...render(<Providers>{ui}</Providers>) };
};
/** A page is gone once the address changes. */
const Route = ({ at, children }) => (usePathname().startsWith(at) ? children : null);
const page = (
  <Route at="/o/">
    <SessionGate fallback={<p>Loading</p>}>
      <p>Private</p>
    </SessionGate>
  </Route>
);
const loginPage = (
  <Route at="/login">
    <GuestGate>
      <LoginForm />
    </GuestGate>
  </Route>
);

describe('route protection', () => {
  test('sends visitors to the login page, and remembers where they were going', async () => {
    mockApi({ 'POST /auth/refresh': signedOut });
    show(page, '/o/acme/workflows?q=a');
    expect(screen.queryByText('Private')).not.toBeInTheDocument();
    await waitFor(() => expect(address()).toBe('/login?next=%2Fo%2Facme%2Fworkflows%3Fq%3Da'));
  });
  test('continues an earlier session', async () => {
    mockApi({ 'POST /auth/refresh': session() });
    show(page, '/o/acme');
    expect(await screen.findByText('Private')).toBeInTheDocument();
    expect(address()).toBe('/o/acme');
  });
  test('does not sign anyone out because the API is down', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError());
    const { user } = show(page, '/o/acme');
    await screen.findByText('RelayOps cannot be reached');
    expect(address()).toBe('/o/acme');
    mockApi({ 'POST /auth/refresh': session() });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Private')).toBeInTheDocument();
  });
  test('a session that ends says so at the login page', async () => {
    mockApi({ 'POST /auth/refresh': session() });
    show(page, '/o/acme');
    await screen.findByText('Private');
    mockApi({ 'GET /thing': signedOut, 'POST /auth/refresh': signedOut });
    await get('/thing').catch(() => {});
    await waitFor(() => expect(address()).toContain('reason=expired'));
  });
  test('people who are signed in skip the login page', async () => {
    mockApi({ 'POST /auth/refresh': session() });
    show(loginPage, '/login?next=/o/acme/team');
    await waitFor(() => expect(address()).toBe('/o/acme/team'));
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });
  test.each(['//evil.example', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)', null])('never continues to %s', (next) => {
    expect(safePath(next)).toBe('/o');
  });
});

describe('login', () => {
  const fill = async (user) => {
    await user.type(await screen.findByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct horse');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
  };
  test('continues to the destination', async () => {
    const api = mockApi({ 'POST /auth/refresh': signedOut, 'POST /auth/login': session() });
    const { user } = show(loginPage, '/login?next=/o/acme/team');
    await fill(user);
    await waitFor(() => expect(address()).toBe('/o/acme/team'));
    expect(api.sent('POST', '/auth/login')[0].body).toEqual({ email: 'ada@example.com', password: 'correct horse' });
  });
  test('shows a refusal and keeps what was typed', async () => {
    mockApi({ 'POST /auth/refresh': signedOut, 'POST /auth/login': failure(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect') });
    const { user } = show(loginPage, '/login');
    await fill(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect');
    expect(screen.getByLabelText('Email')).toHaveValue('ada@example.com');
  });
  test('checks the form before sending it', async () => {
    const api = mockApi({ 'POST /auth/refresh': signedOut });
    const { user } = show(loginPage, '/login');
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your email address')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(api.sent('POST', '/auth/login')).toHaveLength(0);
  });
});

test('registration shows errors of the API at their field', async () => {
  mockApi({
    'POST /auth/refresh': signedOut,
    'POST /auth/register': failure(400, 'VALIDATION_ERROR', 'Invalid', [{ in: 'body', field: 'password', message: 'This password is too common' }]),
  });
  const { user } = show(<RegisterForm />, '/register');
  await user.type(screen.getByLabelText('Name'), 'Ada');
  await user.type(screen.getByLabelText('Email'), 'ada@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct horse battery');
  await user.click(screen.getByRole('button', { name: /create account/i }));
  expect(await screen.findByText('This password is too common')).toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(expect.stringContaining('too common'));
});
