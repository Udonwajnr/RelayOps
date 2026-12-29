import { readdirSync, readFileSync } from 'node:fs';
import { createMetrics } from '../observability/metrics.js';

const directory = new URL('../../../infrastructure/', import.meta.url);
const read = (path) => readFileSync(new URL(path, directory), 'utf8');
const dashboards = readdirSync(new URL('grafana/dashboards/', directory)).map((file) => [
  file,
  JSON.parse(read(`grafana/dashboards/${file}`)),
]);
const rules = read('prometheus/rules/relayops.yml');

/** Names and labels as Prometheus stores them. */
async function knownSeries() {
  const known = new Map();
  for (const { name, type, labelNames } of await createMetrics({ processMetrics: true }).registry.getMetricsAsArray()) {
    const suffixes = type === 'histogram' ? ['_bucket', '_sum', '_count'] : [''];
    for (const suffix of suffixes) known.set(name + suffix, new Set([...labelNames, 'le', 'job', 'instance']));
  }
  return known;
}

// A renamed metric would otherwise leave an empty panel or an alert that never fires.
test.each([...dashboards.map(([file, board]) => [file, JSON.stringify(board)]), ['alert rules', rules]])(
  '%s uses only metrics and labels that exist',
  async (_, text) => {
    const known = await knownSeries();
    const used = [...text.replaceAll('\\"', '"').matchAll(/\b((?:relayops|process|nodejs)_[a-z0-9_]+)(?:\{([^}]*)\})?/g)];
    expect(used.length).toBeGreaterThan(0);
    for (const [, name, selector = ''] of used) {
      expect([name, known.has(name)]).toEqual([name, true]);
      for (const [, label] of selector.matchAll(/([a-z_]+)(?:=~|!~|!=|=)"/g)) {
        expect([name, label, known.get(name).has(label)]).toEqual([name, label, true]);
      }
    }
  },
);

test('every dashboard panel is described, and dashboards have unique IDs', () => {
  expect(new Set(dashboards.map(([, { uid }]) => uid)).size).toBe(4);
  for (const [file, { panels }] of dashboards) {
    const undescribed = panels.filter(({ title, description }) => !title || !description);
    expect([file, undescribed]).toEqual([file, []]);
  }
});

test('every alert has a severity, and a section in the documentation', () => {
  const documentation = readFileSync(new URL('../docs/ALERTING.md', directory), 'utf8');
  const alerts = rules.split('- alert: ').slice(1);
  expect(alerts.length).toBeGreaterThan(0);
  for (const alert of alerts) {
    const [name] = alert.split('\n');
    expect(alert).toMatch(/severity: (critical|warning)/);
    expect(alert).toContain(`runbook: docs/ALERTING.md#${name.toLowerCase()}`);
    expect(documentation).toContain(`### ${name}\n`);
  }
});
