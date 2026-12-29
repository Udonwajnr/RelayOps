import { screen, waitFor, within } from '@testing-library/react';
import { selectWorkflows, WorkflowList } from '@/features/workflows/workflow-list';
import { dialog, failure, list, mockApi, renderApp } from './helpers/app';
import { execution, workflow } from './helpers/data';

const two = [workflow(), workflow({ id: 'wf-2', name: 'Alert sales', status: 'ACTIVE', publishedVersion: 1, updatedAt: '2026-01-05T00:00:00.000Z' })];
const routes = {
  'GET /workflows': list(...two),
  'GET /workflows/wf-1/executions': list(),
  'GET /workflows/wf-2/executions': list(execution({ workflowId: 'wf-2', status: 'FAILED' })),
};
const row = async (name) => within((await screen.findByRole('link', { name })).closest('tr'));

test('lists workflows with their last execution', async () => {
  mockApi(routes);
  renderApp(<WorkflowList />, { path: '/o/acme/workflows' });
  expect(await (await row('Alert sales')).findByText('Failed')).toBeInTheDocument();
  expect((await row('Sync orders')).getByText('Inactive')).toBeInTheDocument();
});

test('searches, and keeps the search in the address', async () => {
  mockApi(routes);
  const { user } = renderApp(<WorkflowList />, { path: '/o/acme/workflows' });
  await screen.findByRole('link', { name: 'Sync orders' });
  await user.type(screen.getByRole('searchbox'), 'alert');
  await waitFor(() => expect(window.location.search).toBe('?q=alert'));
});

test('filters and sorts', () => {
  const names = (options) => selectWorkflows(two, { q: '', status: '', sort: '-updated', ...options }).map(({ name }) => name);
  expect(names()).toEqual(['Alert sales', 'Sync orders']);
  expect(names({ sort: '-name' })).toEqual(['Sync orders', 'Alert sales']);
  expect(names({ status: 'INACTIVE' })).toEqual(['Sync orders']);
  expect(names({ q: ' SYNC ' })).toEqual(['Sync orders']);
});

test('creates a workflow and opens the editor', async () => {
  const api = mockApi({ ...routes, 'POST /workflows': { status: 201, body: { data: workflow({ id: 'wf-3', name: 'New' }) } } });
  const { user } = renderApp(<WorkflowList />, { path: '/o/acme/workflows' });
  await user.click(await screen.findByRole('button', { name: 'Create workflow' }));
  const form = within(dialog());
  await user.click(form.getByRole('button', { name: 'Create workflow' }));
  expect(await form.findByText('Enter a name')).toBeInTheDocument();
  await user.type(form.getByLabelText('Name'), 'New');
  await user.click(form.getByRole('button', { name: 'Create workflow' }));
  await waitFor(() => expect(window.location.pathname).toBe('/o/acme/workflows/wf-3/edit'));
  expect(api.sent('POST', '/workflows')[0]).toMatchObject({ body: { name: 'New' }, query: { organizationId: 'org-1' } });
});

test('deletes only after confirmation, and shows a failure in the dialog', async () => {
  const api = mockApi({ ...routes, 'DELETE /workflows/wf-1': failure(500, 'INTERNAL_ERROR', 'Something went wrong') });
  const { user } = renderApp(<WorkflowList />, { path: '/o/acme/workflows' });
  const open = async () => {
    await user.click((await row('Sync orders')).getByRole('button', { name: /Actions for/ }));
    await user.click((await row('Sync orders')).getByRole('menuitem', { name: 'Delete' }));
  };
  await open();
  await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  expect(api.sent('DELETE', '/workflows/wf-1')).toHaveLength(0);
  await open();
  await user.click(within(dialog()).getByRole('button', { name: 'Delete workflow' }));
  expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Something went wrong');
});

test('members see no controls to change workflows', async () => {
  mockApi(routes);
  renderApp(<WorkflowList />, { path: '/o/acme/workflows', role: 'MEMBER' });
  await screen.findByRole('link', { name: 'Sync orders' });
  expect(screen.queryByRole('button', { name: /Create workflow|Actions for/ })).not.toBeInTheDocument();
});

test('an error offers another try', async () => {
  mockApi({ 'GET /workflows': failure(500, 'INTERNAL_ERROR', 'Something went wrong') });
  const { user } = renderApp(<WorkflowList />, { path: '/o/acme/workflows' });
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('request-1');
  mockApi(routes);
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('link', { name: 'Sync orders' })).toBeInTheDocument();
});
