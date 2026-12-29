/** Splits a period into equal parts, oldest first. Parts without complete data are marked. */
export function toBuckets({ items, coveredSince, until }, { hours, buckets }) {
  const size = (hours * 3_600_000) / buckets;
  const start = until - hours * 3_600_000;
  const result = Array.from({ length: buckets }, (_, index) => ({
    start: start + index * size,
    end: start + (index + 1) * size,
    isCovered: start + index * size >= coveredSince,
    succeeded: 0,
    failed: 0,
    other: 0,
  }));
  for (const { createdAt, status } of items) {
    const index = Math.min(buckets - 1, Math.max(0, Math.floor((Date.parse(createdAt) - start) / size)));
    const field = { SUCCEEDED: 'succeeded', FAILED: 'failed' }[status] ?? 'other';
    result[index][field] += 1;
  }
  return result;
}
