'use client';

import { Copy, Ellipsis, Pencil, Plus, Power, PowerOff, Trash2, Workflow } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PageBody } from '@/components/app-shell';
import { Button, IconButton } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Time } from '@/components/ui/details';
import { FilterDropdown, SearchInput } from '@/components/ui/filters';
import { Menu } from '@/components/ui/menu';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState, Skeleton } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { useLatestExecution } from '@/features/executions/use-executions';
import { useOrganization } from '@/features/organizations/organization-context';
import { useUrlState } from '@/hooks/use-url-state';
import { plural } from '@/lib/format';
import { useWorkflows } from './use-workflows';
import { useWorkflowActions, WorkflowFormDialog } from './workflow-dialogs';

const PAGE = 25;
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
];
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const COMPARE = {
  name: (a, b) => collator.compare(a.name, b.name),
  status: (a, b) => collator.compare(a.status, b.status),
  updated: (a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt),
};

/** The API cannot search or sort, so this works on the complete list. */
export function selectWorkflows(workflows, { q, status, sort }) {
  const text = q.trim().toLowerCase();
  const key = sort.replace(/^-/, '');
  const compare = COMPARE[key] ?? COMPARE.updated;
  return workflows
    .filter(
      (workflow) =>
        (!status || workflow.status === status) &&
        `${workflow.name} ${workflow.description ?? ''}`.toLowerCase().includes(text),
    )
    .sort((a, b) => (sort.startsWith('-') ? compare(b, a) : compare(a, b)));
}

function LastExecution({ workflowId, part }) {
  const { path } = useOrganization();
  const { data, isPending, error } = useLatestExecution(workflowId);
  if (isPending) return <Skeleton className="h-4 w-16" />;
  if (error) return <span className="text-ink-subtle" title={error.message}>Unavailable</span>;
  if (part === 'status') return data ? <StatusBadge status={data.status} /> : <span className="text-ink-subtle">—</span>;
  if (!data) return <span className="text-ink-subtle">Never</span>;
  return (
    <Link href={path(`/executions/${data.id}`)} className="rounded-control hover:underline">
      <Time value={data.createdAt} />
    </Link>
  );
}

export function WorkflowList() {
  const organization = useOrganization();
  const canManage = organization.can('workflow:manage');
  const { data = [], isPending, error, refetch } = useWorkflows();
  const { values, update, isFiltered, reset } = useUrlState({ q: '', status: '', sort: '-updated' });
  const [shown, setShown] = useState(PAGE);
  const [isCreating, setIsCreating] = useState(false);
  const actions = useWorkflowActions();

  const matching = selectWorkflows(data, values);
  const change = (changes) => {
    setShown(PAGE);
    update(changes);
  };
  const sortKey = values.sort.replace(/^-/, '');
  const direction = values.sort.startsWith('-') ? 'desc' : 'asc';
  const create = canManage && (
    <Button variant="primary" icon={Plus} onClick={() => setIsCreating(true)}>
      Create workflow
    </Button>
  );

  const columns = [
    {
      key: 'name',
      header: 'Name',
      sortKey: 'name',
      className: 'w-full max-w-0 min-w-44',
      render: ({ id, name, description }) => (
        <div className="flex min-w-0 flex-col">
          <Link href={organization.path(`/workflows/${id}`)} className="truncate rounded-control font-medium hover:underline" title={name}>
            {name}
          </Link>
          {description && (
            <span className="truncate text-caption text-ink-subtle" title={description}>
              {description}
            </span>
          )}
        </div>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', render: ({ status }) => <StatusBadge status={status} /> },
    { key: 'result', header: 'Last result', render: ({ id }) => <LastExecution workflowId={id} part="status" /> },
    { key: 'run', header: 'Last execution', hideBelow: 'md', render: ({ id }) => <LastExecution workflowId={id} /> },
    { key: 'updated', header: 'Updated', sortKey: 'updated', hideBelow: 'lg', render: ({ updatedAt }) => <Time value={updatedAt} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            isHeaderHidden: true,
            className: 'w-12 pl-0',
            render: (workflow) => (
              <Menu
                label={`Actions for ${workflow.name}`}
                items={[
                  { label: 'Open editor', icon: Pencil, href: organization.path(`/workflows/${workflow.id}/edit`) },
                  workflow.status === 'ACTIVE'
                    ? { label: 'Deactivate', icon: PowerOff, onSelect: () => actions.toggle.mutate(workflow) }
                    : { label: 'Activate', icon: Power, onSelect: () => actions.toggle.mutate(workflow) },
                  { label: 'Duplicate', icon: Copy, onSelect: () => actions.duplicate.mutate(workflow) },
                  null,
                  { label: 'Delete', icon: Trash2, isDanger: true, onSelect: () => actions.remove(workflow) },
                ]}
                trigger={(props) => <IconButton {...props} label={`Actions for ${workflow.name}`} icon={Ellipsis} size="sm" />}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <PageBody>
      <PageHeader title="Workflows" description="Automations that start from a webhook, on a schedule or by hand." actions={create} />
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Search workflows" value={values.q} onChange={(q) => change({ q })} className="min-w-52 flex-1 md:max-w-80" />
        <FilterDropdown label="Status" value={values.status} onChange={(status) => change({ status })} options={STATUS_OPTIONS} className="w-40" />
      </div>
      <DataTable
        label="Workflows"
        columns={columns}
        rows={matching.slice(0, shown)}
        isLoading={isPending}
        error={data.length === 0 ? error : null}
        onRetry={refetch}
        sort={{ key: sortKey, direction }}
        onSort={(key) => change({ sort: key === sortKey && direction === 'asc' ? `-${key}` : key })}
        empty={
          isFiltered && data.length > 0 ? (
            <EmptyState title="No workflows match" action={<Button onClick={reset}>Clear filters</Button>}>
              Try another name or status.
            </EmptyState>
          ) : (
            <EmptyState icon={Workflow} title="No workflows yet" action={create}>
              {canManage
                ? 'A workflow connects a trigger to steps such as API requests, conditions and delays.'
                : 'Workflows appear here once an admin of this organization creates them.'}
            </EmptyState>
          )
        }
        footer={
          matching.length > 0 && (
            <Pagination
              summary={
                matching.length > shown
                  ? `Showing ${shown} of ${plural(matching.length, 'workflow')}`
                  : plural(matching.length, 'workflow')
              }
              hasMore={matching.length > shown}
              onMore={() => setShown(shown + PAGE)}
            />
          )
        }
      />
      <WorkflowFormDialog isOpen={isCreating} onClose={() => setIsCreating(false)} />
      {actions.dialogs}
    </PageBody>
  );
}
