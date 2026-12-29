import { Worker } from 'node:worker_threads';
import { AppError } from './app-error.js';

/**
 * Runs CPU-heavy work outside the event loop. Each thread does one task at a
 * time. Tasks beyond `maxWaiting` are refused at once: during a flood, a quick
 * refusal is better than an answer after everyone has given up.
 *
 * Threads start when first needed and do not keep the process alive.
 */
export function createThreadPool(url, { size, maxWaiting }) {
  const idle = [];
  const waiting = [];
  let started = 0;

  function startThread() {
    started += 1;
    const thread = { worker: new Worker(url), task: null };
    thread.worker.unref();
    thread.worker.on('message', (result) => {
      thread.task.resolve(result);
      release(thread);
    });
    // The thread is gone. The next task starts another one.
    thread.worker.on('error', (err) => {
      started -= 1;
      const at = idle.indexOf(thread);
      if (at !== -1) idle.splice(at, 1);
      thread.task?.reject(err);
      if (waiting.length > 0) assign(startThread(), waiting.shift());
    });
    return thread;
  }

  function assign(thread, task) {
    thread.task = task;
    // Otherwise the process could end while somebody waits for the result.
    thread.worker.ref();
    thread.worker.postMessage(task.input);
  }

  function release(thread) {
    thread.task = null;
    if (waiting.length > 0) return assign(thread, waiting.shift());
    thread.worker.unref();
    idle.push(thread);
  }

  return {
    run: (input) =>
      new Promise((resolve, reject) => {
        const task = { input, resolve, reject };
        if (idle.length > 0) assign(idle.pop(), task);
        else if (started < size) assign(startThread(), task);
        else if (waiting.length < maxWaiting) waiting.push(task);
        else reject(new AppError(503, 'OVERLOADED', 'Too many sign-ins right now, please try again'));
      }),
  };
}
