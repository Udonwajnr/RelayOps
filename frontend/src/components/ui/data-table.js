import { ArrowDown, ArrowUp } from 'lucide-react';
import { cx } from '@/lib/format';
import { ErrorState, Skeleton } from './states';

const HIDDEN = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell' };

/**
 * columns: { key, header, render(row), isNumeric, sortKey, hideBelow, className }.
 * The first column names the row. Loading, empty and error states appear inside
 * the frame, so the page does not jump.
 */
export function DataTable({ label, columns, rows, getKey = (row) => row.id, isLoading, error, onRetry, empty, sort, onSort, footer }) {
  const cell = ({ isNumeric, hideBelow, className }) =>
    cx('px-4 first:pl-4', isNumeric && 'text-right tabular-nums', HIDDEN[hideBelow], className);

  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface">
      {/* relative: otherwise hidden labels in cells widen the page. */}
      <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={label} aria-busy={isLoading || undefined}>
        <table className="w-full border-collapse">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr className="border-b border-line bg-sunken text-left text-caption text-ink-muted">
              {columns.map((column) => {
                const direction = sort && sort.key === column.sortKey ? sort.direction : null;
                const Arrow = direction === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={direction ? `${direction}ending` : undefined}
                    className={cx('h-9 font-medium whitespace-nowrap', cell(column))}
                  >
                    {column.sortKey && onSort ? (
                      <button type="button" onClick={() => onSort(column.sortKey)} className="inline-flex h-7 items-center gap-1 rounded-control hover:text-ink">
                        {column.header}
                        <Arrow aria-hidden size={12} className={direction ? undefined : 'invisible'} />
                      </button>
                    ) : column.isHeaderHidden ? (
                      <span className="sr-only">{column.header}</span>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {isLoading
              ? Array.from({ length: 5 }, (_, row) => (
                  <tr key={row} className="h-12 border-b border-line last:border-0">
                    {columns.map((column, index) => (
                      <td key={column.key} className={cell(column)}>
                        <Skeleton className={cx('h-4', index === 0 ? 'w-40' : 'w-16')} />
                      </td>
                    ))}
                  </tr>
                ))
              : !error &&
                rows.map((row) => (
                  <tr key={getKey(row)} className="h-12 border-b border-line transition-colors last:border-0 hover:bg-sunken/60">
                    {columns.map((column) => (
                      <td key={column.key} className={cx('py-2', cell(column))}>
                        {column.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {isLoading && (
        <span role="status" className="sr-only">
          Loading {label.toLowerCase()}
        </span>
      )}
      {!isLoading && error && <ErrorState error={error} onRetry={onRetry} />}
      {!isLoading && !error && rows.length === 0 && empty}
      {footer}
    </div>
  );
}
