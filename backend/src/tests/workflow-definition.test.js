import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evaluateConditions } from '../modules/workflows/conditions.js';
import { definitionSchema } from '../modules/workflows/definition.schemas.js';
import { planSteps } from '../modules/workflows/plan.js';
import { redact } from '../modules/workflows/redact.js';
import { createResolver } from '../modules/workflows/template.js';
import { createWorkflowOpenApi } from '../modules/workflows/workflows.openapi.js';

const transform = (id, output = 1) => ({ id, type: 'transform', output });
const condition = (id, rest = {}) => ({
  id,
  type: 'condition',
  rules: [{ left: 1, operator: 'exists' }],
  ...rest,
});
const http = (id, request = {}, rest = {}) => ({
  id,
  type: 'http',
  integrationId: randomUUID(),
  request: { method: 'GET', path: '/', ...request },
  ...rest,
});
const define = (steps, rest = {}) => ({
  schemaVersion: 1,
  trigger: { type: 'manual' },
  steps,
  ...rest,
});
const problemsOf = (definition) => {
  const result = definitionSchema.safeParse(definition);
  return result.success ? null : result.error.issues.map(({ message }) => message).join('; ');
};

describe('definitions', () => {
  test('defaults are filled in', () => {
    expect(definitionSchema.parse(define([http('call')]))).toMatchObject({
      settings: { maxDurationSeconds: 3600 },
      steps: [{ onError: 'stop', timeoutSeconds: 30, retry: { maxAttempts: 1 } }],
    });
  });

  test('a branch can use what came before it, and later steps can use the branch', () => {
    const steps = [
      transform('first'),
      condition('check', {
        then: [transform('yes', '{{steps.first.output}}')],
        else: [transform('no', '{{steps.check.output.result}}')],
      }),
      transform('last', '{{steps.yes.output ?? "none"}} {{execution.id}} {{trigger.body.a.0.b}}'),
    ];
    expect(problemsOf(define(steps))).toBeNull();
    const plan = planSteps(definitionSchema.parse(define(steps)).steps);
    expect(plan.map(({ step }) => step.id)).toEqual(['first', 'check', 'yes', 'no', 'last']);
  });

  const nested = (depth) =>
    depth === 0 ? [transform('leaf')] : [condition(`c${depth}`, { then: nested(depth - 1) })];
  const deepArray = (depth) => {
    let value = [];
    for (let i = 0; i < depth; i += 1) value = [value];
    return value;
  };
  test.each([
    ['another schema version', define([], { schemaVersion: 2 }), /expected 1/],
    ['an unknown step type', define([{ id: 'a', type: 'code', source: '1' }]), /discriminator/],
    ['an unknown property', define([{ ...transform('a'), next: 'a' }]), /Unrecognized key/],
    ['a repeated ID', define([transform('a'), condition('b', { else: [transform('a')] })]), /used twice/],
    ['an ID that is not allowed', define([transform('constructor')]), /not allowed/],
    ['a reference to a later step', define([transform('a', '{{steps.b.output}}'), transform('b')]), /no earlier step/],
    ['a reference to itself', define([transform('a', '{{steps.a.output}}')]), /no earlier step/],
    [
      'a reference to the other branch',
      define([condition('c', { then: [transform('a')], else: [transform('b', '{{steps.a.output}}')] })]),
      /other branch/,
    ],
    ['an unknown root', define([transform('a', '{{process.env.SECRET}}')]), /must start with/],
    ['an unknown step field', define([transform('a'), transform('b', '{{steps.a.error}}')]), /\.output or \.status/],
    ['a prototype reference', define([transform('a', '{{trigger.body.__proto__.x}}')]), /not allowed/],
    ['a function call', define([transform('a', '{{trigger.body.toString()}}')]), /not a valid reference/],
    ['an unfinished expression', define([transform('a', 'Hi {{trigger.body.name')]), /must be followed/],
    ['a fallback that is not a constant', define([transform('a', '{{trigger.body.x ?? foo}}')]), /after \?\?/],
    [
      'a dangerous property name',
      define([transform('a', JSON.parse('{"__proto__":{"admin":true}}'))]),
      /not allowed/,
    ],
    ['a NUL character', define([transform('a', 'a\0b')]), /NUL/],
    ['a full URL', define([http('a', { path: 'https://evil.example/' })]), /start with|starting with/],
    ['a query in the path', define([http('a', { path: '/x?y={{trigger.body.y}}' })]), /must not contain/],
    ['credentials in headers', define([http('a', { headers: { Authorization: 'x' } })]), /Invalid key/],
    ['retries of a POST', define([http('a', { method: 'POST' }, { retry: { maxAttempts: 2 } })]), /Only GET/],
    ['a schedule every second', define([], { trigger: { type: 'schedule', pattern: '* * * * * *' } }), /five fields/],
    ['a delay beyond the maximum duration', define([{ id: 'a', type: 'delay', seconds: 3600 }]), /longer than/],
    ['51 steps', define(Array.from({ length: 51 }, (_, i) => transform(`s${i}`))), /at most 50/],
    ['conditions nested 7 deep', define(nested(7)), /nested too deeply/],
    ['extreme nesting', define([transform('a', deepArray(50_000))]), /nested too deeply/],
  ])('refuse %s', (_, definition, message) => {
    expect(problemsOf(definition)).toMatch(message);
  });
});

describe('data mapping', () => {
  const data = {
    trigger: {
      body: { email: 'a@b.c', count: 3, zero: 0, none: null, items: [{ id: 7 }], 'x-y': true },
    },
    steps: {},
  };
  const resolve = (value, options) => createResolver(data)(value, options);

  test.each([
    ['{{trigger.body.count}}', 3],
    ['{{ trigger.body.items }}', [{ id: 7 }]],
    ['{{trigger.body.items.0.id}}', 7],
    ['{{trigger.body.x-y}}', true],
    ['{{trigger.body.none}}', null],
    ['Mail: {{trigger.body.email}}, n={{trigger.body.count}}', 'Mail: a@b.c, n=3'],
    ['Items: {{trigger.body.items}}', 'Items: [{"id":7}]'],
    ['{{trigger.body.nope ?? "fallback"}}', 'fallback'],
    ['{{trigger.body.none ?? 5}}', 5],
    ['{{trigger.body.zero ?? 5}}', 0],
    ['no references', 'no references'],
  ])('%s', (template, expected) => {
    expect(resolve(template)).toEqual(expected);
  });

  test('objects and lists are resolved inside', () => {
    expect(resolve({ to: ['{{trigger.body.email}}'], n: 1, ok: null })).toEqual({
      to: ['a@b.c'],
      n: 1,
      ok: null,
    });
  });

  test.each([
    '{{trigger.body.nope}}',
    '{{trigger.body.email.length}}',
    '{{trigger.body.items.length}}',
    '{{trigger.body.items.map}}',
    '{{trigger.body.hasOwnProperty}}',
    '{{trigger.body.count.toFixed}}',
  ])('%s has no value', (template) => {
    expect(() => resolve(template)).toThrow(/has no value/);
    expect(resolve(template, { allowMissing: true })).toBeUndefined();
  });

  test('data that contains __proto__ changes no prototype', () => {
    const hostile = JSON.parse('{"a":{"__proto__":{"polluted":true}}}');
    const result = createResolver({ trigger: { body: hostile } })({ copy: '{{trigger.body.a}}' });
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect({}.polluted).toBeUndefined();
    expect(result.copy.polluted).toBeUndefined();
  });

  test('values are not treated as templates again', () => {
    const body = { evil: '{{steps.secret.output}}' };
    const resolver = createResolver({ trigger: { body }, steps: { secret: { output: 's3cret' } } });
    expect(resolver('{{trigger.body.evil}}')).toBe('{{steps.secret.output}}');
  });

  test('references cannot multiply data without limit', () => {
    const resolver = createResolver({ trigger: { body: 'x'.repeat(100_000) } });
    expect(() => resolver(Array(1000).fill('{{trigger.body}}'))).toThrow(/too much data/);
  });

  test('secrets are hidden for display', () => {
    const value = { user: 'a', password: 'p', nested: [{ access_token: 't', 'X-Api-Key': 'k' }], token: null };
    expect(redact(value)).toEqual({
      user: 'a',
      password: '[REDACTED]',
      nested: [{ access_token: '[REDACTED]', 'X-Api-Key': '[REDACTED]' }],
      token: null,
    });
  });
});

describe('conditions', () => {
  const data = { trigger: { body: { n: 5, s: 'hello', list: ['a', { b: 1 }], none: null, empty: {} } } };
  const evaluate = (left, operator, right, match = 'all') =>
    evaluateConditions({ match, rules: [{ left, operator, right }] }, createResolver(data));
  const n = '{{trigger.body.n}}';
  const s = '{{trigger.body.s}}';
  const list = '{{trigger.body.list}}';
  const missing = '{{trigger.body.nope}}';

  test.each([
    [n, 'equals', 5, true],
    [n, 'equals', '5', false],
    [list, 'equals', ['a', { b: 1 }], true],
    [missing, 'equals', null, true],
    [n, 'not_equals', 5, false],
    [missing, 'not_equals', 5, true],
    [n, 'greater_than', 4, true],
    [n, 'greater_than', 5, false],
    [n, 'less_than', 6, true],
    [missing, 'less_than', 6, false],
    [s, 'contains', 'ell', true],
    [s, 'contains', 'x', false],
    [list, 'contains', { b: 1 }, true],
    [missing, 'contains', 'x', false],
    [n, 'exists', undefined, true],
    ['{{trigger.body.none}}', 'exists', undefined, false],
    [missing, 'exists', undefined, false],
    [missing, 'is_empty', undefined, true],
    ['{{trigger.body.empty}}', 'is_empty', undefined, true],
    ['', 'is_empty', undefined, true],
    [list, 'is_empty', undefined, false],
    [0, 'is_empty', undefined, false],
  ])('%j %s %j is %s', (left, operator, right, expected) => {
    expect(evaluate(left, operator, right)).toBe(expected);
  });

  test.each([
    [s, 'greater_than', 1],
    [n, 'less_than', '9'],
    [n, 'contains', 5],
  ])('%j %s %j is an error, not a guess', (left, operator, right) => {
    expect(() => evaluate(left, operator, right)).toThrow(
      expect.objectContaining({ code: 'INVALID_COMPARISON' }),
    );
  });

  test('rules combine with all and any', () => {
    const rules = [
      { left: n, operator: 'equals', right: 5 },
      { left: s, operator: 'equals', right: 'no' },
    ];
    expect(evaluateConditions({ match: 'all', rules }, createResolver(data))).toBe(false);
    expect(evaluateConditions({ match: 'any', rules }, createResolver(data))).toBe(true);
  });
});

test('the OpenAPI file is up to date, and its references exist', () => {
  const file = new URL('../../../docs/openapi-workflows.json', import.meta.url);
  const document = JSON.parse(readFileSync(file, 'utf8'));
  // If this fails, run `npm run openapi`.
  expect(document).toEqual(JSON.parse(JSON.stringify(createWorkflowOpenApi())));
  const references = [...JSON.stringify(document).matchAll(/"\$ref":"#\/([^"]+)"/g)];
  expect(references.length).toBeGreaterThan(10);
  for (const [, path] of references) {
    expect(path.split('/').reduce((node, key) => node?.[key], document)).toBeDefined();
  }
});
