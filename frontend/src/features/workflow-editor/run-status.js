'use client';

import { X } from 'lucide-react';
import { ButtonLink, IconButton } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import { useOrganization } from '@/features/organizations/organization-context';
import { durationBetween } from '@/lib/format';

/** The execution whose results the canvas shows. */
export function RunStatus({ executionId, execution, error, onClose }) {
  const { path } = useOrganization();
  const duration = execution && durationBetween(execution.startedAt, execution.finishedAt);
  return (
    <section
      aria-label="Last run"
      className="absolute inset-x-3 top-3 z-10 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-3 rounded-overlay border border-line bg-surface py-1 pr-1 pl-3 shadow-overlay"
    >
      <span role="status" className="flex items-center gap-2">
        <span className="font-medium">Run</span>
        {error && !execution ? <span className="text-danger">{error.message}</span> : <StatusBadge status={execution?.status ?? 'QUEUED'} />}
        {duration && <span className="font-mono text-caption text-ink-muted tabular-nums">{duration}</span>}
      </span>
      <span className="flex items-center gap-1">
        <ButtonLink size="sm" variant="ghost" href={path(`/executions/${executionId}`)}>
          Details
        </ButtonLink>
        <IconButton size="sm" label="Hide run" icon={X} onClick={onClose} />
      </span>
    </section>
  );
}
