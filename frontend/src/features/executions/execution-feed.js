/**
 * The API lists executions per workflow. These functions combine the lists into
 * one, newest first. IDs are time-ordered and the API sorts by them, so
 * comparing the first unread row of every list gives the exact order.
 */

/** Requests per screen are limited, because the API allows 300 per minute. */
export const MAX_SOURCES = 20;

/** Active workflows first, then those changed last. */
export function chooseSources(workflows) {
  const rank = ({ status, updatedAt }) => [status === 'ACTIVE' ? 1 : 0, Date.parse(updatedAt)];
  return [...workflows]
    .sort((a, b) => {
      const [activeA, timeA] = rank(a);
      const [activeB, timeB] = rank(b);
      return activeB - activeA || timeB - timeA;
    })
    .slice(0, MAX_SOURCES)
    .map(({ id }) => id);
}

export const startFeed = (workflowIds) =>
  workflowIds.map((workflowId) => ({ workflowId, rows: [], cursor: undefined }));

/**
 * Returns the next `limit` rows and the state to continue from, which is null at
 * the end. `load(workflowId, cursor)` returns one API page.
 */
export async function readFeed({ sources, load, limit, since }) {
  const lists = sources.map((source) => ({ ...source, rows: [...source.rows] }));
  const fill = async (list) => {
    if (list.rows.length > 0 || list.cursor === null) return;
    const { data, meta } = await load(list.workflowId, list.cursor);
    list.rows = data;
    list.cursor = meta.nextCursor;
  };

  const items = [];
  await Promise.all(lists.map(fill));
  while (items.length < limit) {
    let newest = null;
    for (const list of lists) {
      if (list.rows.length > 0 && (!newest || list.rows[0].id > newest.rows[0].id)) newest = list;
    }
    if (!newest) return { items, next: null };
    // Everything that follows is older still.
    if (since && Date.parse(newest.rows[0].createdAt) < since) return { items, next: null };
    items.push(newest.rows.shift());
    await fill(newest);
  }
  const hasMore = lists.some(({ rows }) => rows.length > 0);
  return { items, next: hasMore ? lists : null };
}

/**
 * Counts executions since a time, from one page per workflow. If a workflow had
 * more than fit in its page, nothing before `coveredSince` is counted, so that
 * the numbers are right for the period they claim.
 */
export function summarize(pages, since) {
  let coveredSince = since;
  for (const { data, meta } of pages) {
    const oldest = data.at(-1);
    if (meta.nextCursor && Date.parse(oldest.createdAt) > coveredSince) {
      coveredSince = Date.parse(oldest.createdAt);
    }
  }
  const items = pages
    .flatMap(({ data }) => data)
    .filter(({ createdAt }) => Date.parse(createdAt) >= coveredSince)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
  const count = (...statuses) => items.filter(({ status }) => statuses.includes(status)).length;
  return {
    items,
    coveredSince,
    isComplete: coveredSince === since,
    total: items.length,
    succeeded: count('SUCCEEDED'),
    failed: count('FAILED'),
    unfinished: count('QUEUED', 'RUNNING', 'WAITING'),
  };
}

export const RANGES = [
  { value: '24h', label: 'Last 24 hours', hours: 24, buckets: 24 },
  { value: '7d', label: 'Last 7 days', hours: 168, buckets: 7 },
  { value: '30d', label: 'Last 30 days', hours: 720, buckets: 30 },
];
export const rangeOf = (value) => RANGES.find((range) => range.value === value);
