/**
 * Wraps a check of a dependency so that it is safe to call from a public
 * endpoint and from every scrape. Callers share one run and its result for
 * `ttlMs`, and nobody waits longer than `timeoutMs`. Never rejects.
 * `onChange(result)` is called when it starts failing and when it works again.
 *
 * A run that hangs is not repeated until `abandonMs`, so that an outage does
 * not take one more pooled connection with each call.
 */
export function createProbe(read, { ttlMs = 2000, timeoutMs = 2000, abandonMs = 30_000, onChange } = {}) {
  let wasOk = true;
  let last = null;
  let current = null;

  function start() {
    const run = { startedAt: Date.now() };
    run.result = Promise.resolve()
      .then(read)
      .then(
        (value) => ({ ok: true, value }),
        (error) => ({ ok: false, error }),
      )
      .then((result) => {
        if (current === run) {
          current = null;
          last = { result, expiresAt: Date.now() + ttlMs };
        }
        return result;
      });
    return run;
  }

  async function ask() {
    if (!current || Date.now() - current.startedAt > abandonMs) current = start();
    let timer;
    const timeout = new Promise((resolve) => {
      const error = new Error(`No answer within ${timeoutMs} ms`);
      timer = setTimeout(resolve, timeoutMs, { ok: false, error });
    });
    try {
      return await Promise.race([current.result, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  return async function probe() {
    if (last && Date.now() < last.expiresAt) return last.result;
    const result = await ask();
    if (result.ok !== wasOk) {
      wasOk = result.ok;
      onChange?.(result);
    }
    return result;
  };
}
