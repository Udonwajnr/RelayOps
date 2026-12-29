import { StatusIcon, statusOf } from '@/components/ui/status-badge';
import { cx } from '@/lib/format';

const TONE = {
  SUCCEEDED: ['border-success/60', 'text-success'],
  FAILED: ['border-danger/60', 'text-danger'],
  RUNNING: ['border-info', 'text-info'],
};

/** A step as the workflow editor draws it, without React Flow. */
export function NodeCard({ icon: Icon, title, summary, status, isTrigger, isSelected, isCompact, className }) {
  const [border, text] = TONE[status] ?? ['border-line', 'text-ink-subtle'];
  return (
    <span
      className={cx(
        'flex min-h-15 w-full items-center gap-3 rounded-card border bg-surface px-3 py-2.5 text-left transition-[border-color] duration-200',
        border,
        isSelected && 'ring-2 ring-accent/70',
        status === 'SKIPPED' && 'border-dashed bg-transparent',
        className,
      )}
    >
      <span className={cx('size-9 shrink-0 items-center justify-center rounded-control', isCompact ? 'hidden sm:flex' : 'flex', isTrigger ? 'bg-accent-soft text-accent' : 'bg-sunken text-ink-muted')}>
        <Icon aria-hidden size={18} strokeWidth={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cx('truncate text-body font-medium', status === 'SKIPPED' && 'text-ink-muted')}>{title}</span>
        <span className="truncate text-caption text-ink-subtle">{summary}</span>
      </span>
      <span className={cx('shrink-0', text, !status && 'invisible')}>
        <StatusIcon status={status ?? 'QUEUED'} />
        {status && <span className="sr-only">{statusOf(status).label}</span>}
      </span>
    </span>
  );
}
