const SECRET_NAME = /pass(word|wd|phrase)|secret|token|api[-_]?key|authorization|cookie|private[-_]?key/i;

/**
 * Hides values whose name suggests a secret, for display. A safety net only: it
 * cannot recognise a secret under a harmless name.
 */
export function redact(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redact);
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      const isSecret = SECRET_NAME.test(key) && item !== null && item !== '';
      return [key, isSecret ? '[REDACTED]' : redact(item)];
    }),
  );
}
