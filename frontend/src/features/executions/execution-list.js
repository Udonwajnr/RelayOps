'use client';

import { History, RefreshCw } from 'lucide-react';
import { PageBody } from '@/components/app-shell';
import { Button, IconButton } from '@/components/ui/button';
import { FilterDropdown, SearchInput } from '@/components/ui/filters';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState } from '@/components/ui/states';
import { useWorkflows } from '@/features/workflows/use-workflows';
import { WorkerNotice } from '@/features/workflows/worker-notice';
import { useUrlState } from '@/hooks/use-url-state';
import { plural } from '@/lib/format';
import { chooseSources, MAX_SOURCES, rangeOf } from './execution-feed';
import { RANGE_FILTER, STATUS_FILTER } from './execution-filters';
import { ExecutionTable } from './execution-table';
import { useExecutionFeed } from './use-executions';

const matches = (names, text) => (execution) =>
  [execution.id, names.get(execution.workflowId), execution.error?.code, execution.error?.message]
    .join(' ')
    .toLowerCase()
    .includes(text);

export function ExecutionList() {
  const workflows = useWorkflows();
  const { values, update, isFiltered, reset } = useUrlState({ q: '', workflow: '', status: '', range: '' });
  const range = rangeOf(values.range) ? values.range : '';
  const names = new Map(workflows.data?.map(({ id, name }) => [id, name]));
  const sources = values.workflow ? [values.workflow] : workflows.data && chooseSources(workflows.data);
  const feed = useExecutionFeed({ workflowIds: sources, status: values.status, range });

  const loaded = feed.data?.pages.flatMap(({ items }) => items) ?? [];
  const text = values.q.trim().toLowerCase();
  const rows = text ? loaded.filter(matches(names, text)) : loaded;
  const error = workflows.error ?? feed.error;
  const isPartial = !values.workflow && names.size > MAX_SOURCES;
  const summary = text
    ? `${rows.length} of ${plural(loaded.length, 'loaded execution')} match`
    : `${plural(rows.length, 'execution')} shown`;

  return (
    <PageBody>
      <PageHeader
        title="Executions"
        description={
          isPartial
            ? `Covers ${MAX_SOURCES} of ${names.size} workflows: active ones first, then the most recently changed. Choose a workflow to see any other.`
            : 'Every run of your workflows, newest first.'
        }
        actions={<Button icon={RefreshCw} isPending={feed.isRefetching && !feed.isFetchingNextPage} onClick={() => feed.refetch()}>Refresh</Button>}
      />
      <WorkerNotice />
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Search loaded executions" placeholder="ID, workflow or error" value={values.q} onChange={(q) => update({ q })} className="min-w-52 flex-1 md:max-w-72" />
        <FilterDropdown
          label="Workflow"
          value={values.workflow}
          onChange={(workflow) => update({ workflow })}
          options={[{ value: '', label: 'All workflows' }, ...[...names].map(([value, label]) => ({ value, label }))]}
          className="w-48"
        />
        <FilterDropdown label="Status" value={values.status} onChange={(status) => update({ status })} options={STATUS_FILTER} className="w-36" />
        <FilterDropdown label="Started" value={range} onChange={(value) => update({ range: value })} options={RANGE_FILTER} className="w-40" />
      </div>
      <ExecutionTable
        executions={rows}
        workflowNames={names}
        isLoading={!error && (workflows.isPending || feed.isPending)}
        error={loaded.length === 0 ? error : null}
        onRetry={() => (workflows.error ? workflows.refetch() : feed.refetch())}
        empty={
          isFiltered ? (
            <EmptyState title="No executions match" action={<Button onClick={reset}>Clear filters</Button>}>
              {text && feed.hasNextPage && 'Search covers loaded executions only. Load more to look further back.'}
            </EmptyState>
          ) : (
            <EmptyState icon={History} title="Nothing has run yet">
              Publish and activate a workflow. Each time it runs, the result of every step appears here.
            </EmptyState>
          )
        }
        footer={
          loaded.length > 0 && (
            <Pagination summary={summary} hasMore={feed.hasNextPage} onMore={feed.fetchNextPage} isLoading={feed.isFetchingNextPage} />
          )
        }
      />
    </PageBody>
  );
}
