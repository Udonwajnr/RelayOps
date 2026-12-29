import { Ban, CircleCheck, CircleDashed, CirclePause, CircleX, Clock, Hourglass, LoaderCircle, SkipForward, TriangleAlert } from 'lucide-react';
import { cx } from '@/lib/format';

const NEUTRAL = 'bg-sunken text-ink-muted';
const RUNNING = 'bg-info-soft text-info';
const GOOD = 'bg-success-soft text-success';
const WARNING = 'bg-warning-soft text-warning';
const BAD = 'bg-danger-soft text-danger';

/** The only mapping from API statuses to words, colours and icons. */
const STATUSES = {
  QUEUED: { label: 'Queued', icon: Clock, tone: NEUTRAL },
  RUNNING: { label: 'Running', icon: LoaderCircle, tone: RUNNING, isSpinning: true },
  WAITING: { label: 'Waiting', icon: Hourglass, tone: RUNNING },
  SUCCEEDED: { label: 'Succeeded', icon: CircleCheck, tone: GOOD },
  FAILED: { label: 'Failed', icon: CircleX, tone: BAD },
  CANCELLED: { label: 'Cancelled', icon: Ban, tone: NEUTRAL },
  SKIPPED: { label: 'Skipped', icon: SkipForward, tone: NEUTRAL },
  // Workflows and integrations
  ACTIVE: { label: 'Active', icon: CircleCheck, tone: GOOD },
  INACTIVE: { label: 'Inactive', icon: CirclePause, tone: NEUTRAL },
  DISABLED: { label: 'Disabled', icon: Ban, tone: NEUTRAL },
  HEALTHY: { label: 'Healthy', icon: CircleCheck, tone: GOOD },
  FAILING: { label: 'Failing', icon: CircleX, tone: BAD },
  UNTESTED: { label: 'Not tested', icon: CircleDashed, tone: NEUTRAL },
  // Invitations
  PENDING: { label: 'Pending', icon: Clock, tone: NEUTRAL },
  EXPIRED: { label: 'Expired', icon: TriangleAlert, tone: WARNING },
};
export const statusOf = (status) => STATUSES[status] ?? { label: status, icon: Clock, tone: NEUTRAL };

export function StatusIcon({ status, size = 16, className }) {
  const { icon: Icon, isSpinning } = statusOf(status);
  return <Icon aria-hidden size={size} strokeWidth={1.75} className={cx('shrink-0', isSpinning && 'animate-spin', className)} />;
}

export function StatusBadge({ status, className }) {
  const { label, tone } = statusOf(status);
  return (
    <span className={cx('inline-flex h-6 items-center gap-1 rounded-full px-2 text-caption font-medium whitespace-nowrap', tone, className)}>
      <StatusIcon status={status} size={12} />
      {label}
    </span>
  );
}
