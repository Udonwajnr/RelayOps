import { jest } from '@jest/globals';
import { createShutdown } from '../utils/graceful-shutdown.js';

const logger = { info() {}, error() {} };

describe('createShutdown', () => {
  test('cleans up, exits with the given code, and runs only once', async () => {
    const exit = jest.fn();
    const server = { close: jest.fn((done) => done()) };
    const onClosed = jest.fn();
    const shutdown = createShutdown({ server, logger, timeoutMs: 1000, onClosed, exit });
    shutdown('uncaughtException', 1);
    shutdown('SIGTERM');
    await new Promise(setImmediate);
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(server.close).toHaveBeenCalledTimes(1);
    expect(exit.mock.calls).toEqual([[1]]);
  });

  test('forces exit 1 when draining exceeds the timeout', () => {
    jest.useFakeTimers();
    const exit = jest.fn();
    const shutdown = createShutdown({ server: { close() {} }, logger, timeoutMs: 1000, exit });
    shutdown('SIGTERM');
    jest.advanceTimersByTime(999);
    expect(exit).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(exit).toHaveBeenCalledWith(1);
    jest.useRealTimers();
  });
});
