import { screen, waitFor, within } from '@testing-library/react';
import { CreateIntegration } from '@/features/integrations/create-integration';
import { toCredentials } from '@/features/integrations/credentials-card';
import { IntegrationDetails } from '@/features/integrations/integration-details';
import { dialog, failure, list, mockApi, renderApp } from './helpers/app';
import { integration, REST_CONNECTOR } from './helpers/data';
import { INTEGRATION_ID } from './helpers/definitions';

const PATH = `/organizations/org-1/integrations/${INTEGRATION_ID}`;
const CONNECTORS = { data: [REST_CONNECTOR] };

function openDetails(extra, routes, role) {
  const api = mockApi({
    'GET /connectors': CONNECTORS,
    [`GET ${PATH}`]: { data: integration(extra) },
    'GET /organizations/org-1/integrations': list(integration(extra)),
    'GET /organizations/org-1/executions': list(),
    'GET /organizations/org-1/webhooks': list(),
    ...routes,
  });
  return { api, ...renderApp(<IntegrationDetails />, { path: '/o/acme/integrations/x', params: { integrationId: INTEGRATION_ID }, role }) };
}

test('creates an integration, with errors of the API at their field', async () => {
  let isAllowed = false;
  const api = mockApi({
    'GET /connectors': CONNECTORS,
    'POST /organizations/org-1/integrations': () =>
      isAllowed
        ? { status: 201, body: { data: integration() } }
        : failure(400, 'VALIDATION_ERROR', 'Invalid', [{ in: 'body', field: 'config.baseUrl', message: 'Private addresses are not allowed' }]),
  });
  const { user } = renderApp(<CreateIntegration />, { path: '/o/acme/integrations/new' });
  await user.click(await screen.findByText('REST API'));
  await user.type(await screen.findByLabelText('Name'), 'Orders API');
  await user.type(screen.getByLabelText('Base URL'), 'https://10.0.0.1');
  const submit = screen.getByRole('button', { name: /(create|add) integration/i });
  await user.click(submit);
  expect(await screen.findByText('Private addresses are not allowed')).toBeInTheDocument();
  isAllowed = true;
  await user.click(submit);
  await waitFor(() => expect(window.location.pathname).toBe(`/o/acme/integrations/${INTEGRATION_ID}`));
  expect(api.sent('POST', '/organizations/org-1/integrations')[0].body).toMatchObject({ connector: 'rest', name: 'Orders API', config: { baseUrl: 'https://10.0.0.1' } });
});

test('stores credentials without ever showing them', async () => {
  const { user, api } = openDetails({}, { [`PUT ${PATH}/credentials`]: { data: integration({ credentials: { type: 'BEARER', configured: true, updatedAt: '2026-01-01T00:00:00.000Z', expiresAt: null } }) } });
  await user.click(await screen.findByRole('button', { name: 'Set credentials' }));
  const form = within(dialog());
  await user.selectOptions(form.getByLabelText('Type'), 'BEARER');
  await user.click(form.getByRole('button', { name: 'Save credentials' }));
  expect(await form.findByText('Enter the token')).toBeInTheDocument();
  const token = form.getByLabelText('Token');
  expect(token).toHaveAttribute('type', 'password');
  await user.type(token, 'sk-secret');
  await user.click(form.getByRole('button', { name: 'Save credentials' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.sent('PUT', `${PATH}/credentials`)[0].body).toEqual({ type: 'BEARER', token: 'sk-secret' });
  expect(document.body.innerHTML).not.toContain('sk-secret');
});

test('leaves out empty optional credentials', () => {
  expect(toCredentials({ type: 'OAUTH2', accessToken: 'a', refreshToken: '', clientId: '', clientSecret: '', expiresAt: '' })).toEqual({ type: 'OAUTH2', accessToken: 'a' });
});

test('shows tables without sorting', async () => {
  openDetails();
  // Crashed in the browser once: a column without a sort key looked sorted.
  expect(await screen.findByRole('table', { name: 'Requests' })).toBeInTheDocument();
});

test('members see the integration, but none of its controls', async () => {
  const { api } = openDetails({}, {}, 'MEMBER');
  await screen.findByRole('heading', { level: 1, name: /Orders API/ });
  expect(screen.queryByRole('button', { name: /Test connection|credentials|New webhook|More actions|Save/ })).not.toBeInTheDocument();
  expect(api.sent('GET', '/organizations/org-1/webhooks')).toHaveLength(0);
});
