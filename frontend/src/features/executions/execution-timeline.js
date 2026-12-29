'use client';

import { Ban, Braces, ChevronRight, Globe, Hourglass, Split } from 'lucide-react';
import { JsonView, Time } from '@/components/ui/details';
import { Notice } from '@/components/ui/states';
import { StatusBadge, StatusIcon, statusOf } from '@/components/ui/status-badge';
import { cx, durationBetween, plural } from '@/lib/format';

export const STEP_TYPES = {
  http: { label: 'HTTP request', icon: Globe },
  condition: { label: 'Condition', icon: Split },
  transform: { label: 'Transform', icon: Braces },
  delay: { label: 'Delay', icon: Hourglass },
};

const MARK = {
  SUCCEEDED: 'border-success text-success',
  FAILED: 'border-danger text-danger',
  RUNNING: 'border-info text-info',
  WAITING: 'border-info text-info',
};

function Step({ step, canSeeData }) {
  const { label, icon: Icon } = STEP_TYPES[step.type] ?? { label: step.type, icon: Ban };
  const duration = durationBetween(step.startedAt, step.finishedAt);
  const isSkipped = step.status === 'SKIPPED';
  const facts = [
    step.attempts > 1 && plural(step.attempts, 'attempt'),
    step.type === 'condition' && step.output && (step.output.result ? 'True branch' : 'False branch'),
  ].filter(Boolean);
  const hasDetails = step.error || (canSeeData && step.output !== null && step.output !== undefined) || step.resumeAt || step.integrationExecutionId;

  const heading = (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <code className={cx('truncate font-mono text-code font-medium', isSkipped && 'text-ink-subtle')}>{step.id}</code>
      <span className="inline-flex items-center gap-1 text-caption text-ink-subtle">
        <Icon aria-hidden size={12} />
        {label}
      </span>
      {facts.map((fact) => (
        <span key={fact} className="text-caption text-ink-muted">
          {fact}
        </span>
      ))}
      <span className="ml-auto flex items-center gap-3">
        {duration && <span className="font-mono text-caption text-ink-muted tabular-nums">{duration}</span>}
        <StatusBadge status={step.status} />
      </span>
    </span>
  );

  return (
    <li className="relative flex gap-3 pb-3 last:pb-0 not-last:before:absolute not-last:before:top-7 not-last:before:bottom-0 not-last:before:left-[13px] not-last:before:w-px not-last:before:bg-line">
      <span className={cx('mt-1.5 flex size-7 shrink-0 items-center justify-center rounded-full border bg-surface', MARK[step.status] ?? 'border-line text-ink-subtle')}>
        <StatusIcon status={step.status} size={14} />
      </span>
      {hasDetails ? (
        <details open={step.status === 'FAILED'} className="group min-w-0 flex-1 rounded-card border border-line bg-surface">
          <summary className="flex list-none items-center gap-2 rounded-card px-3 py-2 hover:bg-sunken/60 [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden size={14} className="shrink-0 text-ink-subtle transition-transform duration-150 group-open:rotate-90" />
            {heading}
          </summary>
          <div className="flex flex-col gap-3 border-t border-line p-3">
            {step.error && (
              <Notice tone={step.status === 'WAITING' ? 'warning' : 'danger'} title={step.error.code}>
                {step.error.message}
              </Notice>
            )}
            {step.resumeAt && (
              <p className="text-ink-muted">
                {step.error ? 'Next attempt' : 'Continues'} <Time value={step.resumeAt} />
              </p>
            )}
            {canSeeData && step.output !== null && step.output !== undefined && (
              <div className="flex flex-col gap-1">
                <span className="text-caption text-ink-muted">Output</span>
                <JsonView value={step.output} label={`Output of ${step.id}`} />
              </div>
            )}
            {step.integrationExecutionId && (
              <p className="text-caption text-ink-subtle">
                Request <code className="font-mono break-all">{step.integrationExecutionId}</code>
              </p>
            )}
          </div>
        </details>
      ) : (
        <div className="flex min-w-0 flex-1 items-center rounded-card border border-line bg-surface px-3 py-2">{heading}</div>
      )}
    </li>
  );
}

export function ExecutionTimeline({ steps, canSeeData }) {
  const text = steps.map(({ id, status }) => `${id}: ${statusOf(status).label}`).join(', ');
  return (
    <>
      <div aria-hidden title={text} className="flex h-2 gap-0.5 overflow-hidden rounded-full">
        {steps.map(({ id, status }) => (
          <span
            key={id}
            className={cx(
              'min-w-1 flex-1',
              { SUCCEEDED: 'bg-success', FAILED: 'bg-danger', RUNNING: 'animate-pulse bg-info', WAITING: 'bg-info' }[status] ?? 'bg-line',
            )}
          />
        ))}
      </div>
      <ol className="flex flex-col">
        {steps.map((step) => (
          <Step key={step.id} step={step} canSeeData={canSeeData} />
        ))}
      </ol>
    </>
  );
}
