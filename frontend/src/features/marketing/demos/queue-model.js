/**
 * A small imitation of the job queue for the website. It follows the real rules:
 * a worker takes jobs in order, a failed GET waits and is tried again, and
 * without a worker nothing is lost.
 */
export const CONCURRENCY = 2;
const WORK_TICKS = 2;
const PAUSE_TICKS = 3;
/** Every fourth job meets a service that is down for a moment. */
const failsAt = (number, attempt) => number % 4 === 0 && attempt === 1;

const createJob = (number) => ({ number, state: 'waiting', attempt: 0, ticks: 0 });

export const createQueue = (count) => ({
  jobs: Array.from({ length: count }, (_, index) => createJob(index + 1)),
  next: count + 1,
  isWorking: true,
  log: 'The worker takes two jobs at a time.',
});

export const isIdle = ({ jobs, isWorking }) =>
  jobs.every(({ state }) => state === 'done' || (!isWorking && state === 'waiting'));

function advance(job) {
  if (job.state === 'running' && job.ticks > 1) return { ...job, ticks: job.ticks - 1 };
  if (job.state === 'running') {
    return failsAt(job.number, job.attempt) ? { ...job, state: 'retrying', ticks: PAUSE_TICKS } : { ...job, state: 'done', ticks: 0 };
  }
  if (job.state === 'retrying') return job.ticks > 1 ? { ...job, ticks: job.ticks - 1 } : { ...job, state: 'waiting', ticks: 0 };
  return job;
}

function tick(queue) {
  let jobs = queue.jobs.map(advance);
  let free = queue.isWorking ? CONCURRENCY - jobs.filter(({ state }) => state === 'running').length : 0;
  jobs = jobs.map((job) => {
    if (job.state !== 'waiting' || free <= 0) return job;
    free -= 1;
    return { ...job, state: 'running', attempt: job.attempt + 1, ticks: WORK_TICKS };
  });
  const failed = jobs.find((job, index) => job.state === 'retrying' && queue.jobs[index].state === 'running');
  const isFinished = jobs.every(({ state }) => state === 'done') && !queue.jobs.every(({ state }) => state === 'done');
  const log = failed
    ? `Job ${failed.number}: the service answered 503. It will be tried again.`
    : isFinished
      ? 'Every job is finished.'
      : queue.log;
  return { ...queue, jobs, log };
}

export function reduceQueue(queue, action) {
  switch (action) {
    case 'tick':
      return tick(queue);
    case 'add': {
      const added = [0, 1, 2, 3].map((offset) => createJob(queue.next + offset));
      // Finished jobs make room, so that the page keeps its height.
      const kept = queue.jobs.filter(({ state }) => state !== 'done');
      const log = queue.isWorking ? 'Four jobs added.' : 'Four jobs added. They wait until a worker is back.';
      return { ...queue, jobs: [...kept, ...added], next: queue.next + 4, log };
    }
    case 'toggle':
      return queue.isWorking
        ? { ...queue, isWorking: false, log: 'The worker finishes what it is running and takes nothing new.' }
        : { ...queue, isWorking: true, log: 'The worker is back and continues where it stopped.' };
    default:
      throw new Error(`Unknown action ${action}`);
  }
}
