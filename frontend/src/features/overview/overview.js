'use client';

import { ArrowRight, Check, CircleX, Plug, Workflow } from 'lucide-react';
import Link from 'next/link';
import { PageBody, PageSkeleton } from '@/components/app-shell';
import { ButtonLink } from '@/components/ui/button';
import { Time } from '@/components/ui/details';
import { FilterDropdown } from '@/components/ui/filters';
import { Card, PageHeader, Section, StatCard } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Notice, Skeleton } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { chooseSources, MAX_SOURCES, rangeOf, RANGES } from '@/features/executions/execution-feed';
import { ExecutionTable } from '@/features/executions/execution-table';
import { useExecutionSummary } from '@/features/executions/use-executions';
import { credentialProblem, integrationStatus, useIntegrations } from '@/features/integrations/use-integrations';
import { useOrganization } from '@/features/organizations/organization-context';
import { useWorkflows } from '@/features/workflows/use-workflows';
import { WorkerNotice } from '@/features/workflows/worker-notice';
import { useUrlState } from '@/hooks/use-url-state';
import { cx, formatDateTime } from '@/lib/format';
import { ExecutionTrend } from './execution-trend';

function Onboarding({ integrations, workflows }) {
  const { path, can } = useOrganization();
  if (!can('workflow:manage')) {
    return (
      <Card>
        <EmptyState icon={Workflow} title="Nothing is set up yet">
          Once an admin creates workflows, you can follow their executions here.
        </EmptyState>
      </Card>
    );
  }
  const steps = [
    {
      title: 'Connect an API',
      text: 'An integration holds the address and credentials of a service that your workflows call.',
      href: path('/integrations/new'),
      action: 'Add integration',
      isDone: integrations.length > 0,
    },
    {
      title: 'Build a workflow',
      text: 'Choose a trigger, then add requests, conditions and delays.',
      href: path('/workflows'),
      action: 'Go to workflows',
      isDone: workflows.length > 0,
    },
    {
      title: 'Publish and activate it',
      text: 'From then on its trigger starts it, and every execution appears here.',
      href: workflows.length > 0 ? path(`/workflows/${workflows[0].id}/edit`) : null,
      action: 'Open editor',
      isDone: workflows.some(({ status }) => status === 'ACTIVE'),
    },
  ];
  const current = steps.findIndex(({ isDone }) => !isDone);
  return (
    <Section title="Get your first workflow running">
      <ol className="overflow-hidden rounded-card border border-line bg-surface">
        {steps.map(({ title, text, href, action, isDone }, index) => (
          <li key={title} className={cx('flex flex-wrap items-center gap-4 border-b border-line p-4 last:border-0', index === current && 'bg-sunken/50')}>
            <span
              className={cx(
                'flex size-7 shrink-0 items-center justify-center rounded-full border text-caption font-medium',
                isDone ? 'border-success text-success' : index === current ? 'border-accent text-accent' : 'border-line text-ink-subtle',
              )}
            >
              {isDone ? <Check aria-label="Done" size={14} /> : index + 1}
            </span>
            <div className="min-w-48 flex-1">
              <h3 className="font-medium">{title}</h3>
              <p className="text-ink-muted">{text}</p>
            </div>
            {!isDone && href && (
              <ButtonLink href={href} variant={index === current ? 'primary' : 'ghost'} size="sm">
                {action}
              </ButtonLink>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Activity({ workflows }) {
  const { path } = useOrganization();
  const recent = [...workflows].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 5);
  return (
    <Section title="Recently changed workflows">
      <ul className="overflow-hidden rounded-card border border-line bg-surface">
        {recent.map(({ id, name, status, updatedAt }) => (
          <li key={id} className="relative flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-0 hover:bg-sunken/60">
            <Link href={path(`/workflows/${id}`)} className="min-w-0 truncate font-medium outline-offset-4 after:absolute after:inset-0">
              {name}
            </Link>
            <span className="flex shrink-0 items-center gap-3">
              <Time value={updatedAt} className="text-caption text-ink-subtle" />
              <StatusBadge status={status} />
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function IntegrationHealth({ query }) {
  const { path } = useOrganization();
  const { data, error, refetch, isPending } = query;
  return (
    <Section title="Integrations">
      <div className="overflow-hidden rounded-card border border-line bg-surface">
        {isPending && <Skeleton className="m-4 h-16" />}
        {!data && error && <ErrorState error={error} onRetry={refetch} className="py-6" />}
        {data?.length === 0 && (
          <EmptyState icon={Plug} title="No integrations" className="py-6">
            Workflows call external services through integrations.
          </EmptyState>
        )}
        <ul>
          {data?.slice(0, 5).map((integration) => (
            <li key={integration.id} className="relative flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-0 hover:bg-sunken/60">
              <span className="flex min-w-0 flex-col">
                <Link href={path(`/integrations/${integration.id}`)} className="truncate font-medium outline-offset-4 after:absolute after:inset-0">
                  {integration.name}
                </Link>
                {credentialProblem(integration) && <span className="text-caption text-warning">{credentialProblem(integration)}</span>}
              </span>
              <StatusBadge status={integrationStatus(integration)} />
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

function Figures({ workflows, summary, range }) {
  const { path } = useOrganization();
  const active = workflows.filter(({ status }) => status === 'ACTIVE').length;
  const linkTo = (status) => path(`/executions?range=${range.value}${status ? `&status=${status}` : ''}`);
  const value = (number) => (summary ? number : <Skeleton className="my-1 h-5 w-10" />);
  const finished = summary && summary.succeeded + summary.failed;
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
      <StatCard label="Workflows" value={workflows.length} href={path('/workflows')} />
      <StatCard label="Active workflows" value={active} href={path('/workflows?status=ACTIVE')} />
      <StatCard label="Executions" value={value(summary?.total)} note={summary?.unfinished > 0 && `${summary.unfinished} in progress`} href={linkTo('')} />
      <StatCard label="Successful executions" value={value(summary?.succeeded)} note={finished > 0 && `${Math.floor((summary.succeeded / finished) * 100)}% of finished`} href={linkTo('SUCCEEDED')} />
      <StatCard label="Failed executions" value={value(summary?.failed)} tone={summary?.failed > 0 ? 'text-danger' : ''} href={linkTo('FAILED')} />
    </dl>
  );
}

export function Overview() {
  const { name, path } = useOrganization();
  const workflows = useWorkflows();
  const integrations = useIntegrations();
  const { values, update } = useUrlState({ range: '7d' });
  const range = rangeOf(values.range) ?? RANGES[1];
  const sources = workflows.data && chooseSources(workflows.data);
  const summary = useExecutionSummary({ workflowIds: sources, range: range.value });

  if (workflows.isPending || integrations.isPending) return <PageSkeleton />;
  if (!workflows.data) {
    return (
      <PageBody>
        <ErrorState error={workflows.error} onRetry={workflows.refetch} />
      </PageBody>
    );
  }

  const { data } = summary;
  const names = new Map(workflows.data.map((workflow) => [workflow.id, workflow.name]));
  const isRunning = workflows.data.some(({ status }) => status === 'ACTIVE') || data?.total > 0;
  const latestFailure = data?.items.find(({ status }) => status === 'FAILED');

  if (!isRunning && !summary.isPending) {
    return (
      <PageBody>
        <PageHeader title="Overview" description={name} />
        <Onboarding integrations={integrations.data ?? []} workflows={workflows.data} />
      </PageBody>
    );
  }
  return (
    <PageBody>
      <PageHeader
        title="Overview"
        description={name}
        actions={<FilterDropdown label="Period" value={range.value} onChange={(value) => update({ range: value })} options={RANGES} className="w-40" />}
      />
      <WorkerNotice />
      {summary.error && !data ? (
        <Card>
          <ErrorState error={summary.error} onRetry={summary.refetch} />
        </Card>
      ) : (
        <>
          <Figures workflows={workflows.data} summary={data} range={range} />
          {data && (!data.isComplete || workflows.data.length > MAX_SOURCES) && (
            <Notice>
              {!data.isComplete && `Too many executions to count all of them: these figures start at ${formatDateTime(data.coveredSince)}. `}
              {workflows.data.length > MAX_SOURCES && `Executions of ${MAX_SOURCES} of ${workflows.data.length} workflows are counted, active ones first.`}
            </Notice>
          )}
          {latestFailure && (
            <Link href={path(`/executions/${latestFailure.id}`)} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-line bg-danger-soft px-4 py-3 hover:border-danger">
              <CircleX aria-hidden size={16} strokeWidth={1.75} className="text-danger" />
              <span className="font-medium">Latest failure: {names.get(latestFailure.workflowId)}</span>
              <span className="min-w-0 flex-1 truncate text-ink-muted">{latestFailure.error?.message}</span>
              <Time value={latestFailure.createdAt} className="text-caption text-ink-muted" />
              <ArrowRight aria-hidden size={14} />
            </Link>
          )}
          <Card>{data ? <ExecutionTrend summary={data} range={range} /> : <Skeleton className="h-48" />}</Card>
        </>
      )}
      <Section
        title="Recent executions"
        action={
          <Link href={path('/executions')} className="inline-flex min-h-6 items-center text-accent hover:underline">
            All executions
          </Link>
        }
      >
        <ExecutionTable
          label="Recent executions"
          executions={data?.items.slice(0, 6) ?? []}
          workflowNames={names}
          isLoading={summary.isPending}
          error={data ? null : summary.error}
          onRetry={summary.refetch}
          empty={<EmptyState title="Nothing ran in this period">Choose a longer period, or run a workflow from its editor.</EmptyState>}
        />
      </Section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Activity workflows={workflows.data} />
        <IntegrationHealth query={integrations} />
      </div>
    </PageBody>
  );
}
