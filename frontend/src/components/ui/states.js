import { CircleX, Info, TriangleAlert } from 'lucide-react';
import { cx } from '@/lib/format';
import { Button } from './button';

export const Skeleton = ({ className }) => (
  <div aria-hidden className={cx('animate-pulse rounded-control bg-sunken', className)} />
);

/** Announces loading once, and shows the shape of what is coming. */
export const LoadingSkeleton = ({ label = 'Loading', className, children }) => (
  <div role="status" className={className}>
    <span className="sr-only">{label}</span>
    {children}
  </div>
);

export function EmptyState({ icon: Icon, title, children, action, className }) {
  return (
    <div className={cx('flex flex-col items-center gap-3 px-4 py-12 text-center', className)}>
      {Icon && <Icon aria-hidden size={24} strokeWidth={1.5} className="text-ink-subtle" />}
      <div className="flex max-w-md flex-col gap-1">
        <p className="text-heading font-semibold">{title}</p>
        {children && <div className="text-ink-muted">{children}</div>}
      </div>
      {action}
    </div>
  );
}

const TONES = {
  info: { icon: Info, box: 'border-line bg-sunken text-ink-muted', mark: 'text-info' },
  warning: { icon: TriangleAlert, box: 'border-line bg-warning-soft text-ink', mark: 'text-warning' },
  danger: { icon: CircleX, box: 'border-line bg-danger-soft text-ink', mark: 'text-danger' },
};
export function Notice({ tone = 'info', title, action, className, children, ...props }) {
  const { icon: Icon, box, mark } = TONES[tone];
  return (
    <div className={cx('flex flex-wrap items-start gap-3 rounded-card border px-3 py-2', box, className)} {...props}>
      <Icon aria-hidden size={16} strokeWidth={1.75} className={cx('mt-0.5 shrink-0', mark)} />
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1 break-words">
        {title && <p className="font-medium text-ink">{title}</p>}
        {children && <div>{children}</div>}
      </div>
      {action}
    </div>
  );
}

const Reference = ({ error }) =>
  error.requestId && (error.status >= 500 || error.status === 0) ? (
    <p className="text-caption text-ink-subtle">
      Request ID <code className="font-mono break-all">{error.requestId}</code>
    </p>
  ) : null;

/** The failure of an action, next to where it was started. */
export function ErrorMessage({ error, className }) {
  if (!error) return null;
  // Details of unknown fields would otherwise be lost.
  const details = error.details ?? [];
  return (
    <Notice tone="danger" role="alert" className={className}>
      <p>{error.message}</p>
      {details.length > 0 && (
        <ul className="list-disc pl-4 text-ink-muted">
          {details.map(({ field, message }) => (
            <li key={`${field}${message}`}>{field ? `${field}: ${message}` : message}</li>
          ))}
        </ul>
      )}
      <Reference error={error} />
    </Notice>
  );
}

/** The failure to load something, in the place where it would have been. */
export function ErrorState({ error, onRetry, title = 'This could not be loaded', className }) {
  return (
    <div role="alert" className={cx('flex flex-col items-center gap-3 px-4 py-12 text-center', className)}>
      <CircleX aria-hidden size={24} strokeWidth={1.5} className="text-danger" />
      <div className="flex max-w-md flex-col gap-1">
        <p className="text-heading font-semibold">{title}</p>
        <p className="text-ink-muted">{error.message}</p>
        <Reference error={error} />
      </div>
      {onRetry && error.status !== 403 && error.status !== 404 && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}
