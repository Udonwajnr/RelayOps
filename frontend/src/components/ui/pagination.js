import { Button } from './button';

/** The API pages with cursors and gives no totals, so there are no page numbers. */
export function Pagination({ summary, hasMore, onMore, isLoading }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 text-caption text-ink-subtle">
      <span aria-live="polite">{summary}</span>
      {hasMore && (
        <Button size="sm" onClick={onMore} isPending={isLoading}>
          Load more
        </Button>
      )}
    </div>
  );
}
