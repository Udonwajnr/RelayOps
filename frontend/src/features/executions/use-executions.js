'use client';

import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useOrganization } from '@/features/organizations/organization-context';
import { getExecution, listExecutions } from '@/lib/api/executions';
import { keys } from '@/lib/query-keys';
import { rangeOf, readFeed, startFeed, summarize } from './execution-feed';

const PAGE = 25;
export const isUnfinished = ({ status }) => ['QUEUED', 'RUNNING', 'WAITING'].includes(status);
const sinceOf = (range) => (range ? Date.now() - rangeOf(range).hours * 3_600_000 : undefined);

/** Executions of several workflows as one list, newest first. */
export function useExecutionFeed({ workflowIds, status, range }) {
  const { id } = useOrganization();
  return useInfiniteQuery({
    queryKey: [...keys.executions(id), 'feed', workflowIds, status, range],
    enabled: Boolean(workflowIds),
    initialPageParam: null,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) =>
      readFeed({
        sources: pageParam ?? startFeed(workflowIds),
        limit: PAGE,
        since: sinceOf(range),
        load: (workflowId, cursor) =>
          listExecutions(id, workflowId, { status, cursor, limit: PAGE }, { signal }),
      }),
    getNextPageParam: ({ next }) => next,
  });
}

/** Counts for the overview. */
export function useExecutionSummary({ workflowIds, range }) {
  const { id } = useOrganization();
  return useQuery({
    queryKey: [...keys.executions(id), 'summary', workflowIds, range],
    enabled: Boolean(workflowIds),
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const since = sinceOf(range);
      const pages = await Promise.all(
        workflowIds.map((workflowId) => listExecutions(id, workflowId, { limit: 100 }, { signal })),
      );
      return { ...summarize(pages, since), until: Date.now() };
    },
  });
}

export function useLatestExecution(workflowId) {
  const { id } = useOrganization();
  return useQuery({
    queryKey: [...keys.executions(id), 'latest', workflowId],
    queryFn: async ({ signal }) => {
      const { data } = await listExecutions(id, workflowId, { limit: 1 }, { signal });
      return data[0] ?? null;
    },
  });
}

/** Follows an execution until it ends. */
export function useExecution(executionId) {
  const { id } = useOrganization();
  return useQuery({
    queryKey: keys.execution(id, executionId),
    enabled: Boolean(executionId),
    queryFn: ({ signal }) => getExecution(id, executionId, { signal }),
    refetchInterval: ({ state }) => {
      if (!state.data || !isUnfinished(state.data)) return false;
      // A delay can take days.
      return state.data.status === 'WAITING' ? 5000 : 1500;
    },
  });
}
