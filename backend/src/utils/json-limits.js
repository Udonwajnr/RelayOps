/** The root counts as level 1. Stops as soon as the limit is passed, so depth cannot exhaust the stack. */
export function isWithinDepth(value, maxDepth) {
  if (value === null || typeof value !== 'object') return true;
  if (maxDepth <= 0) return false;
  return Object.values(value).every((child) => isWithinDepth(child, maxDepth - 1));
}

/** Size as JSON text. Check the depth first. */
export const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value ?? null));
