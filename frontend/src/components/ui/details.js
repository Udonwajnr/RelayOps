'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cx, formatDateTime, formatRelative } from '@/lib/format';
import { IconButton } from './button';

/** Relative time. The exact time is in the tooltip and read by screen readers. */
export function Time({ value, fallback = '—', className }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((count) => count + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!value) return <span className="text-ink-subtle">{fallback}</span>;
  const exact = formatDateTime(value);
  return (
    <time dateTime={value} title={exact} className={cx('whitespace-nowrap', className)}>
      {formatRelative(value)}
      <span className="sr-only"> ({exact})</span>
    </time>
  );
}

export function CopyButton({ value, label = 'Copy' }) {
  const [isCopied, setIsCopied] = useState(false);
  useEffect(() => {
    if (!isCopied) return undefined;
    const timer = setTimeout(() => setIsCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [isCopied]);
  return (
    <>
      <IconButton
        label={isCopied ? 'Copied' : label}
        icon={isCopied ? Check : Copy}
        size="sm"
        onClick={() => navigator.clipboard.writeText(value).then(() => setIsCopied(true), () => {})}
      />
      <span role="status" className="sr-only">
        {isCopied ? 'Copied' : ''}
      </span>
    </>
  );
}

/** A value that has to be copied exactly, such as a link that is shown once. */
export function CopyField({ label, value }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium">{label}</span>
      <div className="flex items-center gap-1 rounded-control border border-line bg-canvas py-1 pr-1 pl-3">
        <code className="min-w-0 flex-1 font-mono text-code break-all">{value}</code>
        <CopyButton value={value} label={`Copy ${label.toLowerCase()}`} />
      </div>
    </div>
  );
}

/** items: [label, value] pairs. */
export function Facts({ items, className }) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-4 sm:grid-cols-2', className)}>
      {items.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-caption text-ink-subtle">{label}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const MAX_PREVIEW = 20_000;
/** Shows data as text. Nothing in it is interpreted. */
export function JsonView({ value, label }) {
  const text = JSON.stringify(value, null, 2) ?? '';
  const isCut = text.length > MAX_PREVIEW;
  return (
    <div className="relative overflow-hidden rounded-control border border-line bg-canvas">
      <div className="absolute top-1 right-1 bg-canvas">
        <CopyButton value={text} label={`Copy ${label.toLowerCase()}`} />
      </div>
      <pre tabIndex={0} aria-label={label} className="max-h-80 overflow-auto p-3 pr-12 font-mono text-code whitespace-pre">
        {isCut ? text.slice(0, MAX_PREVIEW) : text}
      </pre>
      {isCut && (
        <p className="border-t border-line px-3 py-2 text-caption text-ink-subtle">
          Only the beginning is shown. Copy to get everything.
        </p>
      )}
    </div>
  );
}
