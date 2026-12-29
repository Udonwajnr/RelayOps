'use client';

import { Pause, Play, Plus } from 'lucide-react';
import { useEffect, useReducer, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { StatusIcon } from '@/components/ui/status-badge';
import { cx } from '@/lib/format';
import { createQueue, isIdle, reduceQueue } from './queue-model';

const TICK_MS = 650;
const MAX_JOBS = 16;
const LANES = [
  { state: 'waiting', title: 'Waiting', text: 'Stored in PostgreSQL', status: 'QUEUED', tone: 'border-line-strong/60 text-ink-muted' },
  { state: 'running', title: 'Running', text: 'Two at a time', status: 'RUNNING', tone: 'border-info/60 bg-info-soft text-info' },
  { state: 'retrying', title: 'Waiting to retry', text: 'After a growing pause', status: 'WAITING', tone: 'border-warning/60 bg-warning-soft text-warning' },
  { state: 'done', title: 'Completed', text: 'Kept in the history', status: 'SUCCEEDED', tone: 'border-success/50 bg-success-soft text-success' },
];

function useIsVisible(ref) {
  const [isVisible, setIsVisible] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => setIsVisible(entry.isIntersecting), { threshold: 0.3 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return isVisible;
}

/** Runs only while it is on screen and has something to do. */
export function QueueDemo() {
  const ref = useRef(null);
  const [queue, dispatch] = useReducer(reduceQueue, 8, createQueue);
  const isActive = useIsVisible(ref) && !isIdle(queue);
  useEffect(() => {
    if (!isActive) return undefined;
    const timer = setInterval(() => dispatch('tick'), TICK_MS);
    return () => clearInterval(timer);
  }, [isActive]);
  const isFull = queue.jobs.filter(({ state }) => state !== 'done').length + 4 > MAX_JOBS;

  return (
    <figure ref={ref} className="overflow-hidden rounded-card border border-line bg-surface text-body">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        <span className="flex items-center gap-2 text-body font-medium">
          <span aria-hidden className={cx('size-2 rounded-full', queue.isWorking ? 'bg-success' : 'bg-line-strong')} />
          {queue.isWorking ? 'Worker running' : 'Worker stopped'}
        </span>
        <div className="flex gap-2 sm:ml-auto">
          <Button icon={queue.isWorking ? Pause : Play} onClick={() => dispatch('toggle')}>
            {queue.isWorking ? 'Stop the worker' : 'Start the worker'}
          </Button>
          <Button icon={Plus} disabled={isFull} onClick={() => dispatch('add')}>
            Add jobs
          </Button>
        </div>
      </div>
      <ul className="grid grid-cols-2 lg:grid-cols-4">
        {LANES.map(({ state, title, text, status, tone }) => {
          const jobs = queue.jobs.filter((job) => job.state === state);
          return (
            <li key={state} className="flex min-h-44 flex-col gap-4 border-line p-4 not-first:border-l max-lg:nth-3:border-l-0 max-lg:nth-[n+3]:border-t">
              <div>
                <p className="flex justify-between gap-2 text-body font-medium">
                  {title}
                  <span className="font-mono text-ink-muted tabular-nums">{jobs.length}</span>
                </p>
                <p className="text-caption text-ink-subtle">{text}</p>
              </div>
              <ul className="flex flex-wrap content-start gap-1.5">
                {jobs.map(({ number, attempt }) => (
                  <li key={number} className={cx('chip inline-flex h-7 items-center gap-1.5 rounded-control border px-2 font-mono text-caption', tone)}>
                    <StatusIcon status={status} size={12} />
                    {number}
                    {attempt > 1 && <span className="opacity-80">×{attempt}</span>}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      <figcaption className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 border-t border-line px-4 py-2.5 text-body text-ink-muted">
        <span aria-live="polite">{queue.log}</span>
        <span className="text-caption text-ink-subtle">Simulation, time shortened</span>
      </figcaption>
    </figure>
  );
}
