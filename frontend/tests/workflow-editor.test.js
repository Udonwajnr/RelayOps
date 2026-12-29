import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Menu } from '@/components/ui/menu';
import { WorkflowEditor } from '@/features/workflow-editor/workflow-editor';
import { failure, list, mockApi, renderApp } from './helpers/app';
import { execution, HEALTH, integration, workflow } from './helpers/data';
import { INTEGRATION_ID, wait } from './helpers/definitions';

const WORKFLOW = '/workflows/wf-1';

/** An API that stores what is saved, like the real one. */
function open(options = {}) {
  let stored = workflow(options.workflow);
  const change = (part) => {
    stored = { ...stored, ...part };
    return { data: stored };
  };
  const api = mockApi({
    [`GET ${WORKFLOW}`]: () => ({ data: stored }),
    'GET /workflows': () => list(stored),
    'GET /queues/health': HEALTH,
    'GET /organizations/org-1/integrations': list(integration()),
    'GET /organizations/org-1/webhooks': list(),
    [`PATCH ${WORKFLOW}`]: ({ body: { definition } }) => change({ definition, revision: stored.revision + 1, hasUnpublishedChanges: true }),
    [`POST ${WORKFLOW}/publish`]: () => change({ publishedVersion: (stored.publishedVersion ?? 0) + 1, hasUnpublishedChanges: false }),
    [`POST ${WORKFLOW}/activate`]: () => change({ status: 'ACTIVE' }),
    ...options.routes,
  });
  const app = renderApp(<WorkflowEditor />, { path: '/o/acme/workflows/wf-1/edit', params: { org: 'acme', workflowId: 'wf-1' }, role: options.role });
  return { api, ...app, saved: () => api.sent('PATCH', WORKFLOW).at(-1)?.body };
}
const node = (name) => screen.findByRole('group', { name });
/** React Flow's drag listener needs a full mouse event, which user-event does not send. */
const select = async (name) => fireEvent.click(await node(name));
const panel = () => within(screen.getByRole('complementary', { name: /^Settings of/ }));
const add = async (user, kind) => user.click(within(await screen.findByRole('complementary', { name: 'Steps' })).getByRole('button', { name: new RegExp(`^${kind}`) }));
const button = (name) => screen.getByRole('button', { name });

test('shows a saved workflow, with nothing to save', async () => {
  open();
  expect(await node('Manual trigger')).toBeInTheDocument();
  expect(await node('first')).toHaveTextContent('1 minute');
  expect(await node('second')).toBeInTheDocument();
  expect(button('Save')).toBeDisabled();
});

test('adds a step, configures it and saves the definition of the API', async () => {
  const { user, saved } = open();
  await add(user, 'HTTP request');
  await user.selectOptions(panel().getByLabelText('Integration'), 'Orders API');
  await user.selectOptions(panel().getByLabelText('Method'), 'POST');
  await user.clear(panel().getByLabelText('Endpoint'));
  await user.type(panel().getByLabelText('Endpoint'), '/orders');
  await user.click(panel().getByRole('button', { name: 'Add header' }));
  await user.type(panel().getByLabelText('Name 1'), 'X-Source');
  await user.type(panel().getByLabelText('Value 1'), 'relay');
  await user.click(panel().getByLabelText(/^Body/));
  await user.paste('{ "id": "{{trigger.body.id}}" }');
  await user.click(button('Save'));
  await waitFor(() => expect(button('Save')).toBeDisabled());
  expect(saved()).toMatchObject({ revision: 1 });
  expect(saved().definition.steps.map(({ id }) => id)).toEqual(['first', 'second', 'request']);
  expect(saved().definition.steps[2]).toEqual({
    id: 'request',
    type: 'http',
    onError: 'stop',
    integrationId: INTEGRATION_ID,
    request: { method: 'POST', path: '/orders', query: {}, headers: { 'X-Source': 'relay' }, body: { id: '{{trigger.body.id}}' } },
    timeoutSeconds: 30,
    retry: { maxAttempts: 1, delaySeconds: 10 },
  });
});

test('builds branches of a condition', async () => {
  const { user, saved } = open({ workflow: { definition: { schemaVersion: 1, trigger: { type: 'manual' }, settings: { maxDurationSeconds: 3600 }, steps: [] } } });
  await add(user, 'Condition');
  await user.click(panel().getByLabelText('Value'));
  await user.paste('{{trigger.body.total}}');
  await user.selectOptions(panel().getByLabelText('Operator'), 'is greater than');
  await user.selectOptions(panel().getByLabelText('Compare with, type'), 'Number');
  await user.type(panel().getByLabelText('Compare with'), '100');
  await user.click(button('Add a step after check, true branch'));
  await user.click(screen.getByRole('menuitem', { name: /^Delay/ }));
  await user.clear(panel().getByLabelText('Wait for'));
  await user.type(panel().getByLabelText('Wait for'), '2');
  await user.click(button('Save'));
  await waitFor(() => expect(saved()).toBeDefined());
  expect(saved().definition.steps).toEqual([
    {
      id: 'check',
      type: 'condition',
      onError: 'stop',
      match: 'all',
      rules: [{ left: '{{trigger.body.total}}', operator: 'greater_than', right: 100 }],
      then: [{ id: 'wait', type: 'delay', onError: 'stop', seconds: 120 }],
      else: [],
    },
  ]);
});

test('does not save an incomplete workflow, and shows what is missing', async () => {
  const { user, saved } = open();
  await add(user, 'HTTP request');
  // Not before someone tries: the step was only just added.
  expect(panel().getByLabelText('Integration')).not.toHaveAttribute('aria-invalid');
  await user.click(button('Save'));
  expect(panel().getByLabelText('Integration')).toHaveAttribute('aria-invalid', 'true');
  expect(button('1 problem')).toBeInTheDocument();
  expect(saved()).toBeUndefined();
});

test('renaming a step updates references to it', async () => {
  const definition = workflow().definition;
  definition.steps = [{ id: 'a', type: 'transform', output: { x: '1' } }, { id: 'b', type: 'transform', output: { y: '{{steps.a.output.x}}' } }];
  const { user, saved } = open({ workflow: { definition } });
  await select('a');
  await user.clear(panel().getByLabelText('Step ID'));
  await user.type(panel().getByLabelText('Step ID'), 'source{Enter}');
  await user.click(button('Save'));
  await waitFor(() => expect(saved()?.definition.steps[1].output).toEqual({ y: '{{steps.source.output.x}}' }));
});

test('deletes, undoes and reconnects', async () => {
  const { user, saved } = open();
  await select('first');
  await user.click(panel().getByRole('button', { name: 'Delete step' }));
  expect(screen.queryByRole('group', { name: 'first' })).not.toBeInTheDocument();
  await user.click(button('Undo'));
  await node('first');
  expect(button('Save')).toBeDisabled();
  await user.click(button('Redo'));
  await user.keyboard('{Control>}s{/Control}');
  await waitFor(() => expect(saved()?.definition.steps.map(({ id }) => id)).toEqual(['second']));
});

test('a refusal of the API appears at the step it is about', async () => {
  const details = [{ in: 'definition', field: 'steps.1.integrationId', message: 'Integration not found' }];
  const { user } = open({
    workflow: { definition: { ...workflow().definition, steps: [wait('first'), { id: 'call', type: 'http', integrationId: INTEGRATION_ID, request: { method: 'GET', path: '/' } }] } },
    routes: { [`POST ${WORKFLOW}/publish`]: failure(409, 'WORKFLOW_INVALID', 'Refers to missing things', details) },
  });
  await node('call');
  await user.click(button('Publish'));
  await waitFor(() => expect(panel().getByLabelText('Integration')).toHaveAccessibleDescription(expect.stringContaining('Integration not found')));
});

test('never replaces what someone else saved without asking', async () => {
  let isFirst = true;
  const { user, api } = open({
    routes: {
      [`PATCH ${WORKFLOW}`]: ({ body }) => {
        if (isFirst) {
          isFirst = false;
          return failure(409, 'REVISION_CONFLICT');
        }
        return { data: workflow({ definition: body.definition, revision: 6 }) };
      },
      [`GET ${WORKFLOW}`]: () => ({ data: workflow({ revision: isFirst ? 1 : 5 }) }),
    },
  });
  await add(user, 'Delay');
  await user.click(button('Save'));
  const conflict = within(await screen.findByRole('dialog', { name: 'Someone else changed this workflow' }));
  expect(api.sent('PATCH', WORKFLOW)).toHaveLength(1);
  await user.click(conflict.getByRole('button', { name: 'Replace theirs' }));
  await waitFor(() => expect(api.sent('PATCH', WORKFLOW)).toHaveLength(2));
  expect(api.sent('PATCH', WORKFLOW)[1].body.revision).toBe(5);
});

test('a refetch while editing neither replaces the changes nor hides the conflict', async () => {
  let revision = 1;
  const { user, api, client } = open({ routes: { [`GET ${WORKFLOW}`]: () => ({ data: workflow({ revision }) }) } });
  await add(user, 'Delay');
  revision = 5;
  await client.refetchQueries();
  expect(await screen.findByText('Someone else saved this workflow while you were editing.')).toBeInTheDocument();
  expect(await node('wait')).toBeInTheDocument();
  await user.click(button('Save'));
  // The revision that was edited, so that the API can refuse it.
  await waitFor(() => expect(api.sent('PATCH', WORKFLOW)[0].body.revision).toBe(1));
});

test('asks before a link discards changes', async () => {
  const { user } = open();
  await add(user, 'Delay');
  await user.click(screen.getByRole('link', { name: 'Back to the workflow' }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Leave without saving?' })).getByRole('button', { name: 'Cancel' }));
  expect(window.location.pathname).toBe('/o/acme/workflows/wf-1/edit');
  await user.click(screen.getByRole('link', { name: 'Back to the workflow' }));
  await user.click(button('Discard changes'));
  expect(window.location.pathname).toBe('/o/acme/workflows/wf-1');
});

test('publishes and activates before the first run, then shows the result on the canvas', async () => {
  const { user, api } = open({
    routes: {
      [`POST ${WORKFLOW}/execute`]: { status: 202, body: { data: execution({ status: 'QUEUED' }) } },
      'GET /workflow-executions/ex-1': {
        data: execution({ status: 'FAILED', steps: [{ id: 'first', type: 'delay', status: 'SUCCEEDED' }, { id: 'second', type: 'delay', status: 'FAILED' }] }),
      },
    },
  });
  await node('first');
  await user.click(button('Run'));
  await user.click(button('Publish and activate'));
  const input = await screen.findByLabelText('Input');
  await user.clear(input);
  await user.click(input);
  await user.paste('{ "id": 7 }');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Run' }));
  await waitFor(async () => expect(await node('second')).toHaveTextContent('Failed'));
  expect(await node('first')).toHaveTextContent('Succeeded');
  const [started] = api.sent('POST', `${WORKFLOW}/execute`);
  expect(started.body).toEqual({ input: { id: 7 } });
  expect(started.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
});

test('members can look, but not change anything', async () => {
  const { user } = open({ role: 'MEMBER' });
  await select('first');
  expect(panel().getByLabelText('Wait for')).toBeDisabled();
  for (const name of ['Save', 'Publish', 'Run', 'Undo', 'Delete step', 'Insert a step here']) {
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  }
  await user.keyboard('{Delete}');
  expect(await node('first')).toBeInTheDocument();
});

test('the menu on a connection receives mouse clicks, although its layer ignores them', async () => {
  const { container } = render(<Menu label="Steps" items={[{ label: 'Delay', onSelect: () => {} }]} trigger={(props) => <button type="button" {...props}>Open</button>} />);
  expect(container.querySelector('[role="menu"]')).toHaveClass('pointer-events-auto');
});

test('a schedule can run every minute, without knowing cron', async () => {
  const { user, saved } = open();
  await select('Manual trigger');
  await user.selectOptions(panel().getByLabelText('Start this workflow'), 'schedule');
  await user.selectOptions(panel().getByLabelText('Repeat'), 'Every minute');
  await user.click(button('Save'));
  await waitFor(() => expect(saved()?.definition.trigger).toMatchObject({ type: 'schedule', pattern: '* * * * *' }));
});
