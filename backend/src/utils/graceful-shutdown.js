/**
 * Returns a function that stops accepting work, lets work in progress finish,
 * runs onClosed, and exits. `server` is anything with `close(callback)`.
 * Exits with 1 if draining exceeds timeoutMs.
 */
export function createShutdown({ server, logger, timeoutMs, onClosed, exit = process.exit }) {
  let started = false;

  return function shutdown(reason, exitCode = 0) {
    if (started) return;
    started = true;
    logger.info({ reason }, 'Shutting down');

    const timer = setTimeout(() => {
      logger.error({ timeoutMs }, 'Shutdown timed out, forcing exit');
      exit(1);
    }, timeoutMs);
    timer.unref();

    server.close(async (closeError) => {
      let err = closeError;
      try {
        await onClosed?.();
      } catch (cleanupError) {
        err ??= cleanupError;
      }
      clearTimeout(timer);
      if (err) logger.error({ err }, 'Error during shutdown');
      else logger.info('Shutdown complete');
      exit(err ? 1 : exitCode);
    });
  };
}
