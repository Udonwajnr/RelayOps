import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPasswordHasher } from '../modules/auth/passwords.js';
import { availableCpus } from '../utils/available-cpus.js';
import { createThreadPool } from '../utils/thread-pool.js';

const threadModule = (body) => new URL(`data:text/javascript,${encodeURIComponent(body)}`);
const echo = threadModule(`
  import { parentPort } from 'node:worker_threads';
  parentPort.on('message', (input) => {
    if (input === 'crash') throw new Error('crashed');
    setTimeout(() => parentPort.postMessage(input), 20);
  });`);

describe('thread pool', () => {
  test('gives every caller its own result, also when tasks have to wait', async () => {
    const pool = createThreadPool(echo, { size: 2, maxWaiting: 10 });
    const inputs = [1, 2, 3, 4, 5, 6];
    expect(await Promise.all(inputs.map(pool.run))).toEqual(inputs);
  });

  test('refuses work beyond the queue at once, and accepts it again later', async () => {
    const pool = createThreadPool(echo, { size: 1, maxWaiting: 1 });
    const accepted = [pool.run('a'), pool.run('b')];
    await expect(pool.run('c')).rejects.toMatchObject({ statusCode: 503, code: 'OVERLOADED' });
    expect(await Promise.all(accepted)).toEqual(['a', 'b']);
    expect(await pool.run('c')).toBe('c');
  });

  test('a crash fails only its own task', async () => {
    const pool = createThreadPool(echo, { size: 1, maxWaiting: 5 });
    const [crashed, next] = await Promise.allSettled([pool.run('crash'), pool.run('next')]);
    expect(crashed).toMatchObject({ status: 'rejected', reason: { message: 'crashed' } });
    expect(next).toEqual({ status: 'fulfilled', value: 'next' });
  });
});

describe('password hashing', () => {
  test('verifies correct, wrong and unknown passwords', async () => {
    const passwords = createPasswordHasher(4);
    const hash = await passwords.hash('secret');
    expect(await passwords.verify('secret', hash)).toBe(true);
    expect(await passwords.verify('wrong', hash)).toBe(false);
    // The text behind the decoy must not open an account that does not exist.
    expect(await passwords.verify('decoy', undefined)).toBe(false);
  });

  test('leaves the event loop free at the production cost', async () => {
    const passwords = createPasswordHasher(12);
    let ticks = 0;
    const timer = setInterval(() => (ticks += 1), 5);
    await passwords.hash('secret');
    clearInterval(timer);
    // On the event loop, the timer could not fire even once.
    expect(ticks).toBeGreaterThan(5);
  });
});

describe('available processors', () => {
  const directory = mkdtempSync(join(tmpdir(), 'relayops-'));
  afterAll(() => rmSync(directory, { recursive: true }));

  test.each([
    ['half a processor', '50000 100000', 0.5],
    ['two processors', '200000 100000', 2],
    ['more than the machine has', '1600000 100000', 8],
    ['no limit', 'max 100000', 8],
    ['an unreadable file', '', 8],
  ])('follow the container limit: %s', (_, content, expected) => {
    const limitFile = join(directory, 'cpu.max');
    writeFileSync(limitFile, content);
    expect(availableCpus({ limitFile, visible: 8 })).toBe(expected);
  });

  test('without a container, all are available', () => {
    expect(availableCpus({ limitFile: join(directory, 'missing'), visible: 8 })).toBe(8);
  });
});
