'use client';

import { Braces, Globe, Hourglass, Split, Webhook } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '@/lib/format';
import { NodeCard } from './node-card';

const LIMIT = 1000;
const euros = new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

/** Two lines from one point, or back into one. The branch taken is highlighted. */
function Fork({ isLarge, isJoin }) {
  const left = isJoin ? 'M25 0 V20 H50 V40' : 'M50 0 V20 H25 V40';
  const right = isJoin ? 'M75 0 V20 H50 V40' : 'M50 0 V20 H75 V40';
  const line = (d, isTaken) => (
    <path
      key={d}
      d={d}
      fill="none"
      vectorEffect="non-scaling-stroke"
      strokeWidth={isTaken ? 2 : 1}
      className={cx('transition-[stroke] duration-200', isTaken ? 'stroke-accent' : 'stroke-line-strong/50')}
    />
  );
  // The taken branch is drawn last, so that it lies on top.
  const lines = [line(left, isLarge), line(right, !isLarge)];
  return (
    <svg aria-hidden viewBox="0 0 100 40" preserveAspectRatio="none" className="h-10 w-full">
      {isLarge ? lines.reverse() : lines}
    </svg>
  );
}

const Branch = ({ label, children }) => (
  <div className="flex min-w-0 flex-col gap-2">
    <p className="text-center text-caption text-ink-muted">{label}</p>
    {children}
  </div>
);
const Straight = () => <span aria-hidden className="mx-auto h-6 w-0.5 bg-accent" />;

/** The amount decides the branch, as the engine would. */
export function BranchDemo() {
  const id = useId();
  const [total, setTotal] = useState(1840);
  const isLarge = total > LIMIT;
  const statusOf = (isTaken) => (isTaken ? 'SUCCEEDED' : 'SKIPPED');
  return (
    <figure className="flex flex-col rounded-card border border-line bg-surface/50 p-4 sm:p-6">
      <div className="mb-6 flex flex-col gap-1 border-b border-line pb-5">
        <div className="flex items-baseline justify-between gap-4">
          <label htmlFor={id} className="font-medium">
            Order total
          </label>
          <output htmlFor={id} className="font-mono text-lg tabular-nums">
            {euros.format(total)}
          </output>
        </div>
        <input
          id={id}
          type="range"
          min="0"
          max="3000"
          step="20"
          value={total}
          onChange={(event) => setTotal(Number(event.target.value))}
          className="range"
          style={{ '--filled': `${(total / 3000) * 100}%` }}
        />
        <p aria-live="polite" className="text-body text-ink-muted">
          {isLarge ? `More than ${euros.format(LIMIT)}: the order waits, then goes to review.` : `Up to ${euros.format(LIMIT)}: the invoice is created right away.`}
        </p>
      </div>
      <div className="mx-auto w-full max-w-60">
        <NodeCard icon={Webhook} title="Webhook trigger" summary="Order created" status="SUCCEEDED" isTrigger />
      </div>
      <Straight />
      <div className="mx-auto w-full max-w-60">
        <NodeCard icon={Split} title="is_large" summary={`total over ${LIMIT}`} status="SUCCEEDED" />
      </div>
      <Fork isLarge={isLarge} />
      <div className="grid grid-cols-2 gap-3 sm:gap-6">
        <Branch label="True">
          <NodeCard icon={Hourglass} title="wait" summary="10 minutes" status={statusOf(isLarge)} isCompact />
          <NodeCard icon={Globe} title="open_review" summary="POST /reviews" status={statusOf(isLarge)} isCompact />
        </Branch>
        <Branch label="False">
          <NodeCard icon={Globe} title="create_invoice" summary="POST /invoices" status={statusOf(!isLarge)} isCompact className="flex-1" />
        </Branch>
      </div>
      <Fork isLarge={isLarge} isJoin />
      <div className="mx-auto w-full max-w-60">
        <NodeCard icon={Braces} title="summary" summary="order, result" status="SUCCEEDED" />
      </div>
      <figcaption className="mt-6 text-caption text-ink-subtle">A sample workflow. Skipped steps are part of the record as well.</figcaption>
    </figure>
  );
}
