/**
 * Runs `work` now and then again `everyMs` after each run ends, so runs never
 * overlap. A failure is logged once until the next success. `stop()` resolves
 * when a run in progress has ended.
 */
export function repeat({ name, everyMs, work, logger }) {
  let timer;
  let stopped = false;
  let failing = false;

  async function tick() {
    try {
      await work();
      failing = false;
    } catch (err) {
      if (!failing) logger.error({ err, task: name }, 'Background task failed');
      failing = true;
    }
    if (!stopped) timer = setTimeout(run, everyMs);
  }
  let current;
  const run = () => {
    current = tick();
  };
  run();

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      return current;
    },
  };
}
