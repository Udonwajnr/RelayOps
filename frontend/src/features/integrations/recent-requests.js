'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { DataTable } from '@/components/ui/data-table';
import { Time } from '@/components/ui/details';
import { Section } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { useOrganization } from '@/features/organizations/organization-context';
import { listRequests } from '@/lib/api/requests';
import { formatDuration, plural } from '@/lib/format';
import { keys } from '@/lib/query-keys';

const COLUMNS = [
  {
    key: 'request',
    header: 'Request',
    className: 'w-full max-w-0 min-w-48',
    render: ({ method, url }) => (
      <code className="block truncate font-mono text-code" title={`${method} ${url}`}>
        <span className="text-ink-muted">{method}</span> {url}
      </code>
    ),
  },
  { key: 'status', header: 'Status', render: ({ status }) => <StatusBadge status={status} /> },
  {
    key: 'answer',
    header: 'Answer',
    hideBelow: 'sm',
    render: ({ httpStatus, error }) => (
      <span className="font-mono text-code" title={error?.message}>
        {httpStatus ?? error?.code ?? '—'}
      </span>
    ),
  },
  { key: 'time', header: 'Started', hideBelow: 'md', render: ({ startedAt }) => <Time value={startedAt} /> },
  {
    key: 'duration',
    header: 'Duration',
    isNumeric: true,
    hideBelow: 'md',
    render: ({ durationMs }) => <span className="font-mono text-code">{durationMs === null ? '—' : formatDuration(durationMs)}</span>,
  },
];

export function RecentRequests({ integrationId }) {
  const { id } = useOrganization();
  const query = useInfiniteQuery({
    // Below the integration, so that a test refreshes it.
    queryKey: [...keys.integration(id, integrationId), 'requests'],
    initialPageParam: undefined,
    queryFn: ({ pageParam: cursor, signal }) => listRequests(id, { integrationId, cursor, limit: 10 }, { signal }),
    getNextPageParam: ({ meta }) => meta.nextCursor,
  });
  const rows = query.data?.pages.flatMap(({ data }) => data) ?? [];
  return (
    <Section title="Requests" description="Everything sent through this integration, including tests and workflow steps.">
      <DataTable
        label="Requests"
        columns={COLUMNS}
        rows={rows}
        isLoading={query.isPending}
        error={rows.length === 0 ? query.error : null}
        onRetry={query.refetch}
        empty={<EmptyState title="Nothing sent yet" className="py-8" />}
        footer={
          rows.length > 0 && (
            <Pagination summary={`${plural(rows.length, 'request')} shown`} hasMore={query.hasNextPage} onMore={query.fetchNextPage} isLoading={query.isFetchingNextPage} />
          )
        }
      />
    </Section>
  );
}
