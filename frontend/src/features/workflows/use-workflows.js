'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrganization } from '@/features/organizations/organization-context';
import { getWorkflow, listWorkflows } from '@/lib/api/workflows';
import { getQueueHealth } from '@/lib/api/jobs';
import { keys } from '@/lib/query-keys';

export function useWorkflows() {
  const { id } = useOrganization();
  return useQuery({
    queryKey: keys.workflows(id),
    queryFn: ({ signal }) => listWorkflows(id, { signal }),
  });
}

export function useWorkflow(workflowId, options) {
  const { id } = useOrganization();
  return useQuery({
    queryKey: keys.workflow(id, workflowId),
    queryFn: ({ signal }) => getWorkflow(id, workflowId, { signal }),
    ...options,
  });
}

/** Stores the changed workflow that the API returned, and refreshes lists that show it. */
export function useWorkflowMutation(mutationFn, options = {}) {
  const { id } = useOrganization();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input) => mutationFn(id, input),
    ...options,
    onSuccess: (workflow, ...rest) => {
      if (workflow?.id) client.setQueryData(keys.workflow(id, workflow.id), workflow);
      client.invalidateQueries({ queryKey: keys.workflows(id) });
      return options.onSuccess?.(workflow, ...rest);
    },
  });
}

/** null while unknown. Without a worker, everything that is started stays queued. */
export function useIsWorkerRunning() {
  const { id } = useOrganization();
  const { data } = useQuery({
    queryKey: keys.queues(id),
    queryFn: ({ signal }) => getQueueHealth(id, { signal }),
  });
  const queue = data?.find(({ name }) => name === 'workflow-executions');
  return queue ? queue.status === 'ok' : null;
}
