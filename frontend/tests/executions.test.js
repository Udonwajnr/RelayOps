import { screen, waitFor, within } from '@testing-library/react';
import { ExecutionDetails } from '@/features/executions/execution-details';
import { chooseSources, MAX_SOURCES, readFeed, startFeed, summarize } from '@/features/executions/execution-feed';
import { ExecutionList } from '@/features/executions/execution-list';
import { dialog, failure, list, mockApi, renderApp } from './helpers/app';
import { execution, HEALTH, workflow } from './helpers/data';

const at = (minute) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
const row = (minute, extra) => ({ id: `ex-${String(minute).padStart(3, '0')}`, status: 'SUCCEEDED', createdAt: at(minute), ...extra });

describe('one list from the lists of several workflows', () => {
  const lists = { a: [9, 7, 5, 3].map((minute) => row(minute)), b: [8, 6].map((minute) => row(minute)), c: [] };
  // Pages of two.
  const load = async (id, cursor = 0) => ({ data: lists[id].slice(cursor, cursor + 2), meta: { nextCursor: cursor + 2 < lists[id].length ? cursor + 2 : null } });
  const minutes = ({ items }) => items.map(({ id }) => Number(id.slice(3)));

  test('is in order across pages, without gaps or repetition', async () => {
    const first = await readFeed({ sources: startFeed(['a', 'b', 'c']), load, limit: 3 });
    expect(minutes(first)).toEqual([9, 8, 7]);
    const second = await readFeed({ sources: first.next, load, limit: 3 });
    expect(minutes(second)).toEqual([6, 5, 3]);
    expect(second.next).toBeNull();
  });
  test('ends at the chosen time', async () => {
    const feed = await readFeed({ sources: startFeed(['a', 'b']), load, limit: 10, since: Date.parse(at(7)) });
    expect(minutes(feed)).toEqual([9, 8, 7]);
    expect(feed.next).toBeNull();
  });
  test('reads a limited number of workflows, active ones first', () => {
    const many = Array.from({ length: 30 }, (_, index) => workflow({ id: `w${index}`, status: index === 29 ? 'ACTIVE' : 'INACTIVE' }));
    const chosen = chooseSources(many);
    expect(chosen).toHaveLength(MAX_SOURCES);
    expect(chosen[0]).toBe('w29');
  });
  test('counts only the period for which it has everything', () => {
    const complete = summarize([list(row(9), row(8, { status: 'FAILED' }))], Date.parse(at(0)));
    expect(complete).toMatchObject({ total: 2, succeeded: 1, failed: 1, isComplete: true });
    const cut = summarize([{ data: [row(9), row(5)], meta: { nextCursor: 'more' } }, list(row(3))], Date.parse(at(0)));
    expect(cut).toMatchObject({ total: 2, isComplete: false, coveredSince: Date.parse(at(5)) });
  });
});

describe('history', () => {
  const routes = {
    'GET /workflows': list(workflow()),
    'GET /queues/health': HEALTH,
    'GET /workflows/wf-1/executions': ({ query }) => (query.status === 'FAILED' ? list() : list(execution())),
  };
  test('filters by status through the API', async () => {
    const api = mockApi(routes);
    const { user } = renderApp(<ExecutionList />, { path: '/o/acme/executions' });
    expect(await screen.findByRole('link', { name: /Sync orders/ })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Status'), 'FAILED');
    expect(await screen.findByText('No executions match')).toBeInTheDocument();
    expect(api.sent('GET', '/workflows/wf-1/executions').at(-1).query).toMatchObject({ status: 'FAILED' });
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('link', { name: /Sync orders/ })).toBeInTheDocument();
  });
  test('says when no worker is running', async () => {
    mockApi({ ...routes, 'GET /queues/health': { data: [{ name: 'workflow-executions', status: 'no-worker' }] } });
    renderApp(<ExecutionList />, { path: '/o/acme/executions' });
    expect(await screen.findByText('Workflows are not being processed right now')).toBeInTheDocument();
  });
});

describe('details', () => {
  const failed = execution({
    status: 'FAILED',
    error: { code: 'HTTP_500', message: 'The service failed', stepId: 'call' },
    steps: [
      { id: 'call', type: 'http', status: 'FAILED', attempts: 3, startedAt: at(0), finishedAt: at(1), output: null, error: { code: 'HTTP_500', message: 'The service failed' } },
      { id: 'after', type: 'delay', status: 'SKIPPED', attempts: 0, startedAt: null, finishedAt: null, output: null, error: null },
    ],
  });
  const open = (data, { role, routes } = {}) => {
    const api = mockApi({ 'GET /workflow-executions/ex-1': { data }, 'GET /workflows/wf-1': { data: workflow() }, 'GET /queues/health': HEALTH, ...routes });
    return { api, ...renderApp(<ExecutionDetails />, { path: '/o/acme/executions/ex-1', params: { executionId: 'ex-1' }, role }) };
  };
  test('show the failed step, its attempts and the input', async () => {
    open(failed);
    expect(await screen.findByText('Failed at call')).toBeInTheDocument();
    expect(screen.getByText('3 attempts')).toBeInTheDocument();
    expect(screen.getByText('Skipped')).toBeInTheDocument();
    expect(screen.getByLabelText('Input')).toHaveTextContent('"id": 7');
  });
  test('hide data from members', async () => {
    open(execution({ input: undefined }), { role: 'MEMBER' });
    expect(await screen.findByText(/only admins and owners see them/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Input')).not.toBeInTheDocument();
  });
  test('cancel a running execution after confirmation', async () => {
    const { user, api } = open(execution({ status: 'RUNNING', finishedAt: null }), { routes: { 'POST /workflow-executions/ex-1/cancel': { data: execution({ status: 'CANCELLED' }) } } });
    await user.click(await screen.findByRole('button', { name: 'Cancel execution' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Stop execution' }));
    await waitFor(() => expect(api.sent('POST', '/workflow-executions/ex-1/cancel')).toHaveLength(1));
  });
  test('explain an unknown execution', async () => {
    open(null, { routes: { 'GET /workflow-executions/ex-1': failure(404, 'NOT_FOUND') } });
    expect(await screen.findByText('This execution does not exist')).toBeInTheDocument();
  });
});
