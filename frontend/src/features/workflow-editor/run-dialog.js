'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { FormField, Textarea } from '@/components/ui/form-field';
import { ErrorMessage, Notice } from '@/components/ui/states';
import { useOrganization } from '@/features/organizations/organization-context';
import { WorkerNotice } from '@/features/workflows/worker-notice';
import { startExecution } from '@/lib/api/executions';
import { keys } from '@/lib/query-keys';

const parse = (text) => {
  try {
    return { input: text.trim() === '' ? {} : JSON.parse(text) };
  } catch {
    return { problem: 'This is not valid JSON' };
  }
};

/** Only a published version of an active workflow can run. This gets it there, and says so. */
function Prepare({ workflow, hasChanges, onPrepare, onClose }) {
  const [isPending, setIsPending] = useState(false);
  const needsVersion = !workflow.publishedVersion;
  const isInactive = workflow.status !== 'ACTIVE';
  const label = [needsVersion && 'Publish', isInactive && 'activate'].filter(Boolean).join(' and ');
  return (
    <>
      <p className="text-ink-muted">
        {needsVersion
          ? 'RelayOps runs published versions of active workflows, never drafts. '
          : `Version ${workflow.publishedVersion} is published, but the workflow is inactive. `}
        Once active, its trigger also starts it.
        {!needsVersion && hasChanges && ' Your newer changes stay in the draft.'}
      </p>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          isPending={isPending}
          onClick={async () => {
            setIsPending(true);
            const isReady = await onPrepare({ publish: needsVersion, activate: isInactive });
            setIsPending(false);
            // The problems are shown on the canvas.
            if (!isReady) onClose();
          }}
        >
          {label[0].toUpperCase() + label.slice(1)}
        </Button>
      </DialogActions>
    </>
  );
}

function RunForm({ workflow, hasChanges, onStarted, onClose }) {
  const { id: organizationId } = useOrganization();
  const client = useQueryClient();
  const [text, setText] = useState('{}');
  const [isChecked, setIsChecked] = useState(false);
  // The same key for a retry, so that it cannot start a second execution.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const { input, problem } = parse(text);
  const start = useMutation({
    mutationFn: () => startExecution(organizationId, workflow.id, { input, idempotencyKey }),
    onSuccess: (execution) => {
      client.invalidateQueries({ queryKey: keys.executions(organizationId) });
      onStarted(execution);
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (!problem && !start.isPending) start.mutate();
      }}
    >
      {hasChanges && (
        <Notice tone="warning" title={`This runs version ${workflow.publishedVersion}`}>
          Your newer changes are not published, so they are not part of this run.
        </Notice>
      )}
      <WorkerNotice />
      <FormField label="Input" hint="JSON. Steps read it as {{trigger.body}}." error={isChecked ? problem : undefined}>
        {(field) => (
          <Textarea
            autoFocus
            rows={8}
            spellCheck={false}
            className="font-mono"
            {...field}
            value={text}
            onBlur={() => setIsChecked(true)}
            onChange={(event) => {
              setText(event.target.value);
              setIdempotencyKey(crypto.randomUUID());
            }}
          />
        )}
      </FormField>
      <p className="text-ink-muted">Requests are really sent to your integrations.</p>
      <ErrorMessage error={start.error} />
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" isPending={start.isPending}>
          Run
        </Button>
      </DialogActions>
    </form>
  );
}

export function RunDialog({ isOpen, onClose, workflow, hasChanges, onPrepare, onStarted }) {
  const isRunnable = workflow.publishedVersion && workflow.status === 'ACTIVE';
  const Content = isRunnable ? RunForm : Prepare;
  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={isRunnable ? 'Run workflow' : 'This workflow cannot run yet'}>
      <Content workflow={workflow} hasChanges={hasChanges} onPrepare={onPrepare} onStarted={onStarted} onClose={onClose} />
    </Dialog>
  );
}
