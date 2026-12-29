import { cx } from '@/lib/format';
import { toBuckets } from './trend';

const PARTS = [
  { key: 'failed', label: 'Failed', color: 'bg-danger' },
  { key: 'other', label: 'Other', color: 'bg-line-strong' },
  { key: 'succeeded', label: 'Succeeded', color: 'bg-success' },
];

export function ExecutionTrend({ summary, range }) {
  const buckets = toBuckets(summary, range);
  const totalOf = ({ succeeded, failed, other }) => succeeded + failed + other;
  const max = Math.max(1, ...buckets.map(totalOf));
  const isHourly = range.hours === range.buckets;
  const format = new Intl.DateTimeFormat('en', isHourly ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' });
  // A day here is 24 hours back from now, so it is named after its end.
  const nameOf = ({ start, end }) => format.format(isHourly ? start : end);

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
        <span>Executions per {isHourly ? 'hour' : 'day'}</span>
        <span className="flex gap-3">
          {[...PARTS].reverse().map(({ key, label, color }) => (
            <span key={key} className="inline-flex items-center gap-1">
              <span aria-hidden className={cx('size-2 rounded-full', color)} />
              {label}
            </span>
          ))}
        </span>
      </figcaption>
      <div aria-hidden className="flex gap-2">
        <div className="flex w-6 flex-col justify-between text-right text-caption text-ink-subtle tabular-nums">
          <span>{max}</span>
          <span>0</span>
        </div>
        <div className="flex h-36 min-w-0 flex-1 items-end gap-0.5 border-b border-line sm:gap-1">
          {buckets.map((bucket) => (
            <div
              key={bucket.start}
              title={
                bucket.isCovered
                  ? `${nameOf(bucket)}: ${bucket.succeeded} succeeded, ${bucket.failed} failed, ${bucket.other} other`
                  : `${nameOf(bucket)}: not loaded`
              }
              className={cx('flex h-full min-w-0 flex-1 flex-col justify-end hover:bg-sunken', !bucket.isCovered && 'bg-sunken/40')}
            >
              {PARTS.map(
                ({ key, color }) =>
                  bucket[key] > 0 && (
                    <span key={key} className={cx('min-h-0.5 first:rounded-t-xs', color)} style={{ height: `${(bucket[key] / max) * 100}%` }} />
                  ),
              )}
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden className="flex justify-between pl-8 text-caption text-ink-subtle">
        <span>{nameOf(buckets[0])}</span>
        <span>{isHourly ? 'Now' : 'Today'}</span>
      </div>
      <table className="sr-only">
        <caption>Executions per {isHourly ? 'hour' : 'day'}</caption>
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Succeeded</th>
            <th scope="col">Failed</th>
            <th scope="col">Other</th>
          </tr>
        </thead>
        <tbody>
          {buckets
            .filter((bucket) => totalOf(bucket) > 0)
            .map((bucket) => (
              <tr key={bucket.start}>
                <th scope="row">{nameOf(bucket)}</th>
                <td>{bucket.succeeded}</td>
                <td>{bucket.failed}</td>
                <td>{bucket.other}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </figure>
  );
}
