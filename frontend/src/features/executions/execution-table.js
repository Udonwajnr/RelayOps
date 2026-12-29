import Link from 'next/link';
import { DataTable } from '@/components/ui/data-table';
import { Time } from '@/components/ui/details';
import { StatusBadge } from '@/components/ui/status-badge';
import { useOrganization } from '@/features/organizations/organization-context';
import { durationBetween, shortId } from '@/lib/format';

export const TRIGGERS = { MANUAL: 'Manual', WEBHOOK: 'Webhook', SCHEDULE: 'Schedule' };

/** `workflowNames` maps IDs to names. Leave it out where all rows have the same workflow. */
export function ExecutionTable({ label = 'Executions', executions, workflowNames, ...props }) {
  const { path } = useOrganization();
  const columns = [
    {
      key: 'execution',
      header: workflowNames ? 'Workflow' : 'Execution',
      className: 'max-w-64',
      render: ({ id, workflowId }) => (
        <Link href={path(`/executions/${id}`)} className="flex min-w-0 flex-col rounded-control hover:underline">
          {workflowNames && (
            <span className="truncate font-medium">{workflowNames.get(workflowId) ?? 'Deleted workflow'}</span>
          )}
          <span title={id} className={workflowNames ? 'font-mono text-caption text-ink-subtle' : 'font-mono text-code'}>
            {shortId(id)}
          </span>
        </Link>
      ),
    },
    { key: 'status', header: 'Status', render: ({ status }) => <StatusBadge status={status} /> },
    {
      key: 'error',
      header: 'Error',
      hideBelow: 'lg',
      className: 'max-w-64',
      render: ({ error }) =>
        error ? (
          <span title={error.message} className="block truncate font-mono text-code text-ink-muted">
            {error.code}
          </span>
        ) : (
          <span className="text-ink-subtle">—</span>
        ),
    },
    { key: 'trigger', header: 'Trigger', hideBelow: 'md', render: ({ trigger }) => TRIGGERS[trigger] ?? trigger },
    { key: 'created', header: 'Started', render: ({ createdAt }) => <Time value={createdAt} /> },
    { key: 'finished', header: 'Finished', hideBelow: 'lg', render: ({ finishedAt }) => <Time value={finishedAt} /> },
    {
      key: 'duration',
      header: 'Duration',
      isNumeric: true,
      hideBelow: 'sm',
      render: ({ createdAt, finishedAt }) => (
        <span className="font-mono text-code">{durationBetween(createdAt, finishedAt) ?? '—'}</span>
      ),
    },
  ];
  return <DataTable label={label} columns={columns} rows={executions} {...props} />;
}
