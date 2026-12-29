'use client';

import { Copy, Ellipsis, FileText, PencilRuler, Power, PowerOff, RefreshCw, Trash2 } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { PageBody, PageSkeleton } from '@/components/app-shell';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Facts, Time } from '@/components/ui/details';
import { FilterDropdown } from '@/components/ui/filters';
import { Menu } from '@/components/ui/menu';
import { Card, PageHeader, Section } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState, ErrorState, Notice } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { STATUS_FILTER } from '@/features/executions/execution-filters';
import { ExecutionTable } from '@/features/executions/execution-table';
import { useExecutionFeed } from '@/features/executions/use-executions';
import { useOrganization } from '@/features/organizations/organization-context';
import { useUrlState } from '@/hooks/use-url-state';
import { plural } from '@/lib/format';
import { useWorkflow } from './use-workflows';
import { useWorkflowActions } from './workflow-dialogs';
import { WorkerNotice } from './worker-notice';

const countSteps = (steps) =>
  steps.reduce((sum, step) => sum + 1 + countSteps(step.then ?? []) + countSteps(step.else ?? []), 0);

const TRIGGER_TEXT = {
  manual: () => 'By hand',
  webhook: () => 'Webhook',
  schedule: ({ pattern, timezone }) => (
    <>
      <code className="font-mono text-code">{pattern}</code> ({timezone})
    </>
  ),
};

function Executions({ workflowId }) {
  const { values, update } = useUrlState({ status: '' });
  const feed = useExecutionFeed({ workflowIds: [workflowId], status: values.status });
  const rows = feed.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <Section
      title="Executions"
      action={
        <div className="flex gap-2">
          <FilterDropdown label="Status" value={values.status} onChange={(status) => update({ status })} options={STATUS_FILTER} className="w-40" />
          <IconButton label="Refresh" icon={RefreshCw} variant="secondary" onClick={() => feed.refetch()} />
        </div>
      }
    >
      <ExecutionTable
        executions={rows}
        isLoading={feed.isPending}
        error={rows.length === 0 ? feed.error : null}
        onRetry={feed.refetch}
        empty={
          values.status ? (
            <EmptyState title="No executions with this status" action={<Button onClick={() => update({ status: '' })}>Clear filter</Button>} />
          ) : (
            <EmptyState title="This workflow has not run yet">
              Each execution will appear here with the result of every step.
            </EmptyState>
          )
        }
        footer={
          rows.length > 0 && (
            <Pagination summary={`${plural(rows.length, 'execution')} shown`} hasMore={feed.hasNextPage} onMore={feed.fetchNextPage} isLoading={feed.isFetchingNextPage} />
          )
        }
      />
    </Section>
  );
}

export function WorkflowDetails() {
  const { workflowId } = useParams();
  const organization = useOrganization();
  const router = useRouter();
  const { data: workflow, error, refetch } = useWorkflow(workflowId);
  const actions = useWorkflowActions({ onDeleted: () => router.replace(organization.path('/workflows')) });
  const canManage = organization.can('workflow:manage');

  if (!workflow) {
    if (!error) return <PageSkeleton />;
    return (
      <PageBody>
        <ErrorState error={error} onRetry={refetch} title={error.status === 404 ? 'This workflow does not exist' : undefined} />
      </PageBody>
    );
  }
  const { trigger, steps } = workflow.definition;
  const isActive = workflow.status === 'ACTIVE';
  return (
    <PageBody>
      <PageHeader
        breadcrumbs={[{ label: 'Workflows', href: organization.path('/workflows') }]}
        title={workflow.name}
        badge={<StatusBadge status={workflow.status} />}
        description={workflow.description}
        actions={
          <>
            {canManage && workflow.publishedVersion && (
              <Button icon={isActive ? PowerOff : Power} isPending={actions.toggle.isPending} onClick={() => actions.toggle.mutate(workflow)}>
                {isActive ? 'Deactivate' : 'Activate'}
              </Button>
            )}
            <ButtonLink variant={canManage ? 'primary' : 'secondary'} icon={PencilRuler} href={organization.path(`/workflows/${workflow.id}/edit`)}>
              {canManage ? 'Open editor' : 'View steps'}
            </ButtonLink>
            {canManage && (
              <Menu
                label="More actions"
                items={[
                  { label: 'Edit name and description', icon: FileText, onSelect: () => actions.edit(workflow) },
                  { label: 'Duplicate', icon: Copy, onSelect: () => actions.duplicate.mutate(workflow) },
                  null,
                  { label: 'Delete', icon: Trash2, isDanger: true, onSelect: () => actions.remove(workflow) },
                ]}
                trigger={(props) => <IconButton {...props} label="More actions" icon={Ellipsis} variant="secondary" />}
              />
            )}
          </>
        }
      />
      <WorkerNotice />
      {canManage && workflow.publishedVersion && workflow.hasUnpublishedChanges && (
        <Notice>
          The draft differs from version {workflow.publishedVersion}, which is the one that runs. Publish it in the editor.
        </Notice>
      )}
      <Card>
        <Facts
          className="lg:grid-cols-4"
          items={[
            ['Trigger (draft)', TRIGGER_TEXT[trigger.type](trigger)],
            ['Steps (draft)', countSteps(steps)],
            ['Published version', workflow.publishedVersion ?? 'Not published yet'],
            ['Updated', <Time key="updated" value={workflow.updatedAt} />],
          ]}
        />
      </Card>
      <Executions workflowId={workflow.id} />
      {actions.dialogs}
    </PageBody>
  );
}
