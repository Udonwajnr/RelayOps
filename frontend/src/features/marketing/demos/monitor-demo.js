'use client';

import { useState } from 'react';
import { StatusBadge, statusOf } from '@/components/ui/status-badge';
import { cx, formatDuration } from '@/lib/format';

const step = (id, status, ms, error) => ({ id, status, ms, error });
const ok = (id, ms) => step(id, 'SUCCEEDED', ms);
export const RUNS = [
  {
    id: 'a41c',
    at: '14:32:08',
    status: 'FAILED',
    steps: [
      ok('is_large', 2),
      ok('get_customer', 204),
      step('create_invoice', 'FAILED', 391, { code: 'UPSTREAM_REJECTED', message: 'The service rejected the request' }),
    ],
  },
  { id: '9e07', at: '14:31:51', status: 'SUCCEEDED', steps: [ok('is_large', 1), ok('get_customer', 188), ok('create_invoice', 342), ok('summary', 1)] },
  { id: '77b2', at: '14:30:12', status: 'SUCCEEDED', steps: [ok('is_large', 2), ok('get_customer', 1204), ok('create_invoice', 318), ok('summary', 1)] },
  { id: '3d90', at: '14:28:40', status: 'SUCCEEDED', steps: [ok('is_large', 1), ok('get_customer', 176), ok('create_invoice', 355), ok('summary', 2)] },
];
// Runs per hour: [succeeded, failed]
const HOURS = [[14, 0], [11, 0], [9, 0], [8, 1], [7, 0], [9, 0], [13, 0], [22, 0], [31, 1], [38, 0], [42, 0], [40, 2], [36, 0], [33, 0], [39, 1]];
const MAX = 42;
const COLOR = { SUCCEEDED: 'bg-success', FAILED: 'bg-danger' };

const totalOf = ({ steps }) => steps.reduce((sum, { ms }) => sum + ms, 0);

function Volume() {
  const [succeeded, failed] = [0, 1].map((at) => HOURS.reduce((sum, hour) => sum + hour[at], 0));
  return (
    <div className="flex flex-col gap-4 border-b border-line p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">Runs per hour, today</p>
        <p className="flex gap-4 text-caption text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-success" />
            {succeeded} succeeded
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-danger" />
            {failed} failed
          </span>
        </p>
      </div>
      <div aria-hidden className="flex h-24 items-end gap-1 border-b border-line sm:gap-1.5">
        {HOURS.map(([good, bad], hour) => (
          <span key={hour} title={`${hour}:00: ${good} succeeded, ${bad} failed`} className="flex h-full flex-1 flex-col justify-end gap-0.5 hover:bg-sunken">
            {bad > 0 && <span className="rounded-t-xs bg-danger" style={{ height: `${Math.max(4, (bad / MAX) * 100)}%` }} />}
            <span className={cx('bg-success/75', bad === 0 && 'rounded-t-xs')} style={{ height: `${(good / MAX) * 90}%` }} />
          </span>
        ))}
      </div>
      <div aria-hidden className="flex justify-between text-caption text-ink-subtle tabular-nums">
        <span>00:00</span>
        <span>14:00</span>
      </div>
    </div>
  );
}

/** From the day, to one run, to the step that failed. */
export function MonitorDemo() {
  const [selected, setSelected] = useState(RUNS[0].id);
  const run = RUNS.find(({ id }) => id === selected);
  const slowest = Math.max(...run.steps.map(({ ms }) => ms));
  return (
    <figure className="overflow-hidden rounded-card border border-line bg-surface">
      <Volume />
      <div className="grid md:grid-cols-2">
        <ul aria-label="Latest runs" className="flex flex-col divide-y divide-line border-b border-line md:border-r md:border-b-0">
          {RUNS.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.id === selected}
                onClick={() => setSelected(item.id)}
                className="flex w-full flex-col gap-2.5 px-5 py-3.5 text-left -outline-offset-2 hover:bg-sunken/60 aria-pressed:bg-sunken"
              >
                <span className="flex w-full items-center gap-3">
                  <span className="font-mono text-code tabular-nums">{item.at}</span>
                  <StatusBadge status={item.status} />
                  <span className="ml-auto font-mono text-caption text-ink-muted tabular-nums">{formatDuration(totalOf(item))}</span>
                </span>
                <span aria-hidden className="flex h-1.5 w-full gap-0.5">
                  {item.steps.map(({ id, status }) => (
                    <span key={id} className={cx('flex-1 rounded-full', COLOR[status])} />
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-4 p-5" aria-live="polite">
          <p className="text-body text-ink-muted">
            Run at <span className="font-mono text-code text-ink">{run.at}</span>, version 3
          </p>
          <ol className="flex flex-col gap-3">
            {run.steps.map(({ id, status, ms, error }) => (
              <li key={id} className="flex flex-col gap-1.5">
                <span className="flex justify-between gap-3 font-mono text-code">
                  <span>{id}</span>
                  <span className={status === 'FAILED' ? 'text-danger' : 'text-ink-muted'}>
                    {formatDuration(ms)}
                    <span className="sr-only">, {statusOf(status).label}</span>
                  </span>
                </span>
                <span aria-hidden className="h-1 rounded-full bg-sunken">
                  <span className={cx('block h-full rounded-full transition-[width] duration-300', COLOR[status])} style={{ width: `${Math.max(1.5, (ms / slowest) * 100)}%` }} />
                </span>
                {error && (
                  <span className="rounded-control bg-danger-soft px-3 py-2 text-body">
                    <span className="block font-mono text-code text-danger">{error.code}</span>
                    {error.message}
                  </span>
                )}
              </li>
            ))}
          </ol>
          {run.status === 'FAILED' && <p className="text-body text-ink-muted">The run stopped here. Later steps did not start.</p>}
        </div>
      </div>
      <figcaption className="border-t border-line px-5 py-2.5 text-caption text-ink-subtle">Sample data</figcaption>
    </figure>
  );
}
