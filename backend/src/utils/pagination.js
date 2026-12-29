import { z } from 'zod';

export const pageQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.uuid().optional(),
});

/**
 * Prisma arguments for a page ordered by ID: use afterId when ascending, and
 * beforeId when descending. Comparing IDs keeps a cursor valid
 * after its row is deleted. One extra row is fetched to detect a next page.
 */
export function pageArgs({ limit, cursor }) {
  return {
    afterId: cursor ? { gt: cursor } : undefined,
    beforeId: cursor ? { lt: cursor } : undefined,
    take: limit + 1,
  };
}

/**
 * Restricts a page to IDs that a database function has already filtered and
 * limited. See the migration status_lists for why status needs that.
 */
export const idsIn = (rows) => ({ in: rows.map(({ id }) => id) });

export function toPage(rows, limit) {
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? items.at(-1).id : null };
}

export function sendPage(res, { items, nextCursor }) {
  res.json({ data: items, meta: { nextCursor } });
}
