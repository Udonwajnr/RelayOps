'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PageBody, PageSkeleton } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { CopyButton, Facts, JsonView, Time } from '@/components/ui/details';
import { Card, PageHeader, Section } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Notice } from '@/components/ui/states';
import { StatusBadge, statusOf } from '@/components/ui/status-badge';
import { useOrganization } from '@/features/organizations/organization-context';
import { useWorkflow } from '@/features/workflows/use-workflows';
import { WorkerNotice } from '@/features/workflows/worker-notice';
import { cancelExecution } from '@/lib/api/executions';
import { durationBetween, shortId } from '@/lib/format';
import { keys } from '@/lib/query-keys';
import { TRIGGERS } from './execution-table';
import { ExecutionTimeline } from './execution-timeline';
import { isUnfinished, useExecution } from './use-executions';

export function ExecutionDetails() {
  const { executionId } = useParams();
  const { data: execution, error, refetch } = useExecution(executionId);
  if (execution) return <Execution execution={execution} />;
  if (!error) return <PageSkeleton />;
  return (
    <PageBody>
      <ErrorState error={error} onRetry={refetch} title={error.status === 404 ? 'This execution does not exist' : undefined} />
    </PageBody>
  );
}

function Execution({ execution }) {
  const { id: organizationId, path, can } = useOrganization();
  const client = useQueryClient();
  const [isCancelling, setIsCancelling] = useState(false);
  const workflow = useWorkflow(execution.workflowId);
  const cancel = useMutation({
    mutationFn: () => cancelExecution(organizationId, execution.id),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.execution(organizationId, execution.id) }),
        client.invalidateQueries({ queryKey: keys.executions(organizationId) }),
      ]),
  });
  const canSeeData = can('workflow:execute');
  const isErased = canSeeData && execution.input === null;
  const isDeleted = workflow.error?.status === 404;
  const name = workflow.data?.name ?? (isDeleted ? 'Deleted workflow' : 'Workflow');

  return (
    <PageBody>
      <PageHeader
        breadcrumbs={[{ label: 'Executions', href: path('/executions') }]}
        title={name}
        badge={
          <span role="status">
            <StatusBadge status={execution.status} />
          </span>
        }
        description={
          <span className="flex items-center gap-1">
            <code title={execution.id} className="font-mono text-code">
              {shortId(execution.id)}
            </code>
            <CopyButton value={execution.id} label="Copy execution ID" />
          </span>
        }
        actions={
          canSeeData &&
          isUnfinished(execution) && (
            <Button icon={Ban} onClick={() => setIsCancelling(true)}>
              Cancel execution
            </Button>
          )
        }
      />
      {execution.status === 'QUEUED' && <WorkerNotice />}
      {execution.error && (
        <Notice tone="danger" title={execution.error.stepId ? `Failed at ${execution.error.stepId}` : statusOf(execution.status).label}>
          {execution.error.message} <code className="font-mono text-code text-ink-muted">{execution.error.code}</code>
        </Notice>
      )}
      <Card>
        <Facts
          className="lg:grid-cols-4"
          items={[
            [
              'Workflow',
              isDeleted ? (
                name
              ) : (
                <Link key="workflow" href={path(`/workflows/${execution.workflowId}`)} className="text-accent hover:underline">
                  {name}, version {execution.version}
                </Link>
              ),
            ],
            ['Trigger', TRIGGERS[execution.trigger] ?? execution.trigger],
            ['Started', <Time key="started" value={execution.startedAt} fallback="Not yet" />],
            ['Finished', <Time key="finished" value={execution.finishedAt} fallback="Not yet" />],
            ['Total duration', durationBetween(execution.createdAt, execution.finishedAt) ?? 'In progress'],
            ['Created', <Time key="created" value={execution.createdAt} />],
            ['Time limit', <Time key="deadline" value={execution.deadlineAt} />],
            [
              'Request ID',
              <code key="request" className="font-mono text-code break-all">
                {execution.requestId ?? '—'}
              </code>,
            ],
          ]}
        />
      </Card>
      {!canSeeData && <Notice>Input and output can hold customer data, so only admins and owners see them.</Notice>}
      {isErased && <Notice>The input and outputs of this execution have been erased after the retention period.</Notice>}
      <Section title="Steps">
        {execution.steps.length > 0 ? (
          <ExecutionTimeline steps={execution.steps} canSeeData={canSeeData} />
        ) : (
          <Card>
            <EmptyState title={isUnfinished(execution) ? 'Waiting for the first step' : 'No step was started'} className="py-6" />
          </Card>
        )}
      </Section>
      {canSeeData && !isErased && (
        <Section title="Input" description="What the trigger passed on. Values with secret-looking names are hidden.">
          <JsonView value={execution.input} label="Input" />
        </Section>
      )}
      <ConfirmDialog
        isOpen={isCancelling}
        onClose={() => setIsCancelling(false)}
        onConfirm={() => cancel.mutateAsync()}
        title="Cancel this execution?"
        confirmLabel="Stop execution"
      >
        No further step starts. Steps that are done keep their effect, and a request that is being sent cannot be recalled.
      </ConfirmDialog>
    </PageBody>
  );
}
