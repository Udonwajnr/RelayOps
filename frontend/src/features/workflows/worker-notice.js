'use client';

import { Notice } from '@/components/ui/states';
import { useIsWorkerRunning } from './use-workflows';

export function WorkerNotice() {
  if (useIsWorkerRunning() !== false) return null;
  return (
    <Notice tone="warning" title="Workflows are not being processed right now">
      New executions are accepted and stay queued until a worker is running again.
    </Notice>
  );
}
