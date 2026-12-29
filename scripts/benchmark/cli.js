/**
 * node scripts/benchmark/cli.js setup              builds, starts and fills the test system
 * node scripts/benchmark/cli.js run <label> [scenario...]   measures; results/<label>.json
 * node scripts/benchmark/cli.js update             rebuilds API and worker, keeps the data
 * node scripts/benchmark/cli.js compare <before> <after>
 * node scripts/benchmark/cli.js failures            kills services under load and looks for lost events
 * node scripts/benchmark/cli.js down               removes the test system and its data
 */
import { execFile } from 'node:child_process';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createFixtures } from './setup.js';

const directory = fileURLToPath(new URL('.', import.meta.url));
const data = `${directory}.data`;
const ALL = ['login', 'organizations', 'integrations', 'jobs', 'dashboard', 'execute', 'webhook', 'workflow', 'mixed'];
const BACKEND = ['api', 'worker'];

const run = async (command, args) =>
  (await promisify(execFile)(command, args, { cwd: directory, maxBuffer: 1e8 })).stdout;
const compose = (...args) => run('docker', ['compose', ...args]);
const sql = (query) =>
  compose('exec', '-T', 'postgres', 'psql', '-U', 'relayops', '-d', 'relayops', '-Atc', query);

async function setup() {
  await mkdir(data, { recursive: true });
  // k6 writes its summary here as another user.
  await chmod(data, 0o777);
  await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=api.benchmark.test',
    '-addext', 'subjectAltName=DNS:api.benchmark.test', '-keyout', `${data}/server.key`, '-out', `${data}/ca.crt`]);
  await chmod(`${data}/server.key`, 0o644);
  await compose('up', '-d', '--build', '--wait', 'external', ...BACKEND);
  console.log(`${await createFixtures(`${data}/fixtures.json`)} organizations created`);
  await compose('cp', 'history.sql', 'postgres:/tmp/history.sql');
  await compose('exec', '-T', 'postgres', 'psql', '-qU', 'relayops', '-d', 'relayops', '-v', 'ON_ERROR_STOP=1', '-f', '/tmp/history.sql');
  console.log(`Rows in background_jobs: ${(await sql('SELECT count(*) FROM background_jobs')).trim()}`);
}

/** Process metrics, read inside the container. Reading resets the event loop figures. */
async function readMetrics(service) {
  const port = service === 'api' ? 9464 : 9465;
  const script = `fetch('http://127.0.0.1:${port}/metrics',{headers:{authorization:'Bearer benchmark-only-token'}}).then(r=>r.text()).then(t=>console.log(t))`;
  const text = await compose('exec', '-T', service, 'node', '-e', script);
  const value = (name) => Number(new RegExp(`^${name}(?:\\{[^}]*\\})? (\\S+)$`, 'm').exec(text)?.[1]);
  return {
    cpuSeconds: value('process_cpu_seconds_total'),
    memoryMb: Math.round(value('process_resident_memory_bytes') / 2 ** 20),
    eventLoopLagP99Ms: Math.round(value('nodejs_eventloop_lag_p99_seconds') * 1000),
    eventLoopLagMaxMs: Math.round(value('nodejs_eventloop_lag_max_seconds') * 1000),
  };
}

const unfinished = async () =>
  Number(await sql(`SELECT count(*) FROM background_jobs WHERE status IN ('QUEUED', 'ACTIVE')`));

/** Seconds until the worker has finished everything a scenario created. */
async function drain(limitMs = 120_000) {
  const startedAt = Date.now();
  const backlog = await unfinished();
  while ((await unfinished()) > 0) {
    if (Date.now() - startedAt > limitMs) return { backlog, seconds: null };
    await sleep(500);
  }
  return { backlog, seconds: (Date.now() - startedAt) / 1000 };
}

async function measure(scenario, settings) {
  await sql('SELECT pg_stat_statements_reset()');
  const before = await Promise.all(BACKEND.map(readMetrics));
  const env = Object.entries({ ...settings, SCENARIO: scenario }).flatMap(([key, value]) => ['-e', `${key}=${value}`]);
  await compose('run', '--rm', '-T', ...env, 'k6', 'run', '--quiet', '--no-usage-report', '/app/scenarios.js');
  const [after, connections] = await Promise.all([
    Promise.all(BACKEND.map(readMetrics)),
    sql(`SELECT count(*) FROM pg_stat_activity WHERE usename = 'relayops_api'`),
  ]);
  const summary = JSON.parse(await readFile(`${data}/summary.json`, 'utf8'));
  const seconds = summary.requests / summary.requestsPerSecond;
  const statements = await sql(`SELECT json_agg(s) FROM (SELECT calls, round(total_exec_time) AS "totalMs",
      round(mean_exec_time::numeric, 2) AS "meanMs", left(regexp_replace(query, '\\s+', ' ', 'g'), 160) AS query
    FROM pg_stat_statements WHERE userid = 'relayops_api'::regrole ORDER BY total_exec_time DESC LIMIT 5) AS s`);
  const calls = Number(await sql(`SELECT sum(calls) FROM pg_stat_statements WHERE userid = 'relayops_api'::regrole`));
  const resources = Object.fromEntries(BACKEND.map((name, i) => [name, {
    ...after[i],
    cpuPercent: Math.round(((after[i].cpuSeconds - before[i].cpuSeconds) / seconds) * 100),
  }]));
  return {
    ...summary,
    resources,
    databaseConnections: Number(connections),
    statementsPerRequest: calls / summary.requests,
    slowestStatements: JSON.parse(statements) ?? [],
    queue: await drain(),
  };
}

const row = (name, r) => ({
  scenario: name,
  'req/s': r.requestsPerSecond.toFixed(1),
  avg: r.ms.average.toFixed(0),
  median: r.ms.median.toFixed(0),
  p95: r.ms.p95.toFixed(0),
  p99: r.ms.p99.toFixed(0),
  'errors %': (r.errorRate * 100).toFixed(2),
  'API CPU %': r.resources.api.cpuPercent,
  'API MB': r.resources.api.memoryMb,
  'loop lag max': r.resources.api.eventLoopLagMaxMs,
  'SQL/req': r.statementsPerRequest.toFixed(1),
  'drain s': r.queue.backlog ? `${r.queue.seconds?.toFixed(1) ?? '>120'} (${r.queue.backlog})` : '',
});

const resultFile = (label) => {
  if (!/^[\w.-]+$/.test(label ?? '')) throw new Error('Name the result with letters, digits, "." or "-"');
  return `${directory}results/${label}.json`;
};

async function runAll(label, names) {
  const file = resultFile(label);
  const { DURATION = '15s', VUS = '10', RATE = '40' } = process.env;
  const settings = { DURATION, VUS, RATE };
  await mkdir(`${directory}results`, { recursive: true });
  const previous = await readFile(file, 'utf8').then(JSON.parse, () => ({}));
  const results = { ...previous.results };
  for (const name of names.length > 0 ? names : ALL) {
    results[name] = await measure(name, settings);
    console.table([row(name, results[name])]);
    // After each one, so that an interruption loses nothing.
    const cpus = process.env.BENCHMARK_CPUS ?? '0.5';
    await writeFile(file, `${JSON.stringify({ label, date: new Date().toISOString(), settings, cpus, results }, null, 2)}\n`);
  }
}

async function compare(before, after) {
  const [a, b] = await Promise.all([before, after].map(async (label) => JSON.parse(await readFile(resultFile(label), 'utf8'))));
  if (JSON.stringify([a.settings, a.cpus]) !== JSON.stringify([b.settings, b.cpus])) {
    console.warn('The settings differ, so these results cannot be compared directly');
  }
  const change = (x, y) => `${x.toFixed(1)} → ${y.toFixed(1)}`;
  console.table(Object.keys(a.results).filter((name) => b.results[name]).map((name) => {
    const [x, y] = [a.results[name], b.results[name]];
    return {
      scenario: name,
      'req/s': change(x.requestsPerSecond, y.requestsPerSecond),
      median: change(x.ms.median, y.ms.median),
      p95: change(x.ms.p95, y.ms.p95),
      p99: change(x.ms.p99, y.ms.p99),
      'errors %': change(x.errorRate * 100, y.errorRate * 100),
      'loop lag max': change(x.resources.api.eventLoopLagMaxMs, y.resources.api.eventLoopLagMaxMs),
      'SQL/req': change(x.statementsPerRequest, y.statementsPerRequest),
    };
  }));
}

/** Every event that the API accepted must be stored, and its job must end. */
async function failures() {
  const startedAt = (await sql('SELECT now()')).trim();
  const began = Date.now();
  const at = async (seconds, what, action) => {
    await sleep(Math.max(0, began + seconds * 1000 - Date.now()));
    console.log(`${Math.round((Date.now() - began) / 1000)} s: ${what}`);
    await action();
  };
  const load = compose('run', '--rm', '-T', '-e', 'SCENARIO=webhook', '-e', 'ARRIVAL=1', '-e', 'RATE=10', '-e', 'DURATION=50s',
    'k6', 'run', '--quiet', '--no-usage-report', '/app/scenarios.js');
  await at(8, 'worker killed', () => compose('kill', '-s', 'KILL', 'worker'));
  await at(13, 'worker started', () => compose('start', 'worker'));
  await at(20, 'Redis killed', () => compose('kill', '-s', 'KILL', 'redis'));
  await at(26, 'Redis started', () => compose('start', 'redis'));
  await at(35, 'PostgreSQL killed', () => compose('kill', '-s', 'KILL', 'postgres'));
  await at(41, 'PostgreSQL started', () => compose('start', 'postgres'));
  await load;
  const { requests, errorRate } = JSON.parse(await readFile(`${data}/summary.json`, 'utf8'));
  const queue = await drain(300_000);
  const count = async (query) => Number(await sql(query));
  const result = {
    requests,
    accepted: Math.round(requests * (1 - errorRate)),
    eventsStored: await count(`SELECT count(*) FROM webhook_events WHERE received_at >= '${startedAt}'`),
    eventsWithoutJob: await count(`SELECT count(*) FROM webhook_events e WHERE received_at >= '${startedAt}'
      AND NOT EXISTS (SELECT FROM background_jobs j WHERE j.webhook_event_id = e.id)`),
    secondsToFinishQueue: queue.seconds,
    jobs: JSON.parse(await sql(`SELECT json_object_agg(status, n) FROM (
      SELECT status, count(*) AS n FROM background_jobs WHERE created_at >= '${startedAt}' GROUP BY 1) AS s`)),
    workflows: JSON.parse(await sql(`SELECT json_object_agg(status, n) FROM (
      SELECT status, count(*) AS n FROM workflow_executions WHERE created_at >= '${startedAt}' GROUP BY 1) AS s`)),
  };
  console.log(result);
  await writeFile(`${directory}results/failures.json`, `${JSON.stringify(result, null, 2)}\n`);
  if (queue.seconds === null || result.eventsWithoutJob > 0 || result.eventsStored < result.accepted) process.exitCode = 1;
}

const commands = {
  setup,
  run: (label, ...names) => runAll(label, names),
  update: () => compose('up', '-d', '--build', '--wait', ...BACKEND),
  compare,
  failures,
  down: () => compose('--profile', 'load', 'down', '-v'),
};
const [command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, command ?? '')) {
  console.error('Use setup, run, update, compare, failures or down');
  process.exit(1);
}
await commands[command](...args);
