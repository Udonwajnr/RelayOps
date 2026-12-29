/** @jest-environment node */
import { definitionSchema } from '../../backend/src/modules/workflows/definition.schemas.js';
import {
  appendStep, arrange, canConnect, definitionToGraph, insertAfter, NODE, readGraph, removeNodes, renameStep, setConnection, TRIGGER_ID, updateForm,
} from '@/features/workflow-editor/model/graph';
import { checkGraph, locateApiDetails, referencesFor } from '@/features/workflow-editor/model/validate';
import { condition, define, EVERYTHING, http, transform, wait } from './helpers/definitions';

const node = (graph, stepId) => graph.nodes.find(({ data }) => data.stepId === stepId).id;
const idsOf = (steps) => steps.map((step) => (step.then ? [step.id, idsOf(step.then), idsOf(step.else)] : step.id));
const shapeOf = (graph) => idsOf(readGraph(graph).definition.steps);
const problemsOf = (graph) => checkGraph(graph).problems.map(({ field, message }) => `${field}: ${message}`);

describe('conversion', () => {
  const shapes = {
    everything: EVERYTHING,
    'no steps': define([]),
    'a schedule': define([wait('a')], { type: 'schedule', pattern: '0 9 * * 1-5', timezone: 'Europe/Berlin' }),
    'empty branches': define([condition('a'), wait('b')]),
    'one empty branch, at the end': define([condition('a', [], [wait('b')])]),
    'conditions in a row': define([condition('a', [wait('b')]), condition('c'), condition('d', [], [wait('e')])]),
    'a condition at the end of a branch': define([condition('a', [condition('b', [wait('c')])], [wait('d')]), wait('e')]),
  };
  test.each(Object.entries(shapes))('%s: comes back unchanged and is accepted by the API', (_, definition) => {
    const { definition: result, problems } = checkGraph(definitionToGraph(definition));
    expect(problems).toEqual([]);
    expect(result).toEqual(definition);
    expect(definitionSchema.parse(result)).toEqual(definition);
  });

  test('random nested workflows come back unchanged', () => {
    let seed = 7;
    const random = (max) => (seed = (seed * 48271) % 2147483647) % max;
    for (let run = 0; run < 300; run += 1) {
      let count = 0;
      const make = (depth) =>
        Array.from({ length: random(4) }, () => {
          count += 1;
          const id = `s${count}`;
          return depth < 4 && random(2) ? condition(id, make(depth + 1), make(depth + 1)) : wait(id);
        });
      const definition = define(make(0));
      const graph = definitionToGraph(definition);
      const { definition: result, problems } = readGraph(graph);
      expect(problems).toEqual([]);
      expect(result).toEqual(definition);
      // Nodes never overlap.
      graph.nodes.forEach((a, at) =>
        graph.nodes.slice(at + 1).forEach((b) => {
          const isApart = Math.abs(a.position.x - b.position.x) >= NODE.width || Math.abs(a.position.y - b.position.y) >= NODE.height;
          expect(isApart).toBe(true);
        }),
      );
    }
  });
});

describe('editing', () => {
  const graph = definitionToGraph(define([wait('a'), condition('b', [wait('c')], [wait('d')]), wait('e')]));

  test('inserts between steps, in a branch, and at the end', () => {
    expect(shapeOf(insertAfter(graph, 'delay', TRIGGER_ID, 'next'))).toEqual(['wait', 'a', ['b', ['c'], ['d']], 'e']);
    expect(shapeOf(insertAfter(graph, 'delay', node(graph, 'b'), 'then'))).toEqual(['a', ['b', ['wait', 'c'], ['d']], 'e']);
    expect(shapeOf(appendStep(graph, 'http'))).toEqual(['a', ['b', ['c'], ['d']], 'e', 'request']);
  });
  test('an inserted condition starts with empty branches', () => {
    expect(shapeOf(insertAfter(graph, 'condition', node(graph, 'a'), 'next'))).toEqual(['a', ['check', [], []], ['b', ['c'], ['d']], 'e']);
  });
  test('appends behind both branches of a final condition', () => {
    const ending = definitionToGraph(define([condition('a', [wait('b')])]));
    expect(shapeOf(appendStep(ending, 'delay'))).toEqual([['a', ['b'], []], 'wait']);
  });
  test('gives new steps free IDs', () => {
    const twice = appendStep(appendStep(graph, 'delay'), 'delay');
    expect(shapeOf(twice).slice(-2)).toEqual(['wait', 'wait_2']);
  });
  test('closes the gap when a step is deleted', () => {
    expect(shapeOf(removeNodes(graph, [node(graph, 'a')]))).toEqual([['b', ['c'], ['d']], 'e']);
    expect(shapeOf(removeNodes(graph, [node(graph, 'c')]))).toEqual(['a', ['b', [], ['d']], 'e']);
  });
  test('deleting a condition keeps its steps, unconnected', () => {
    const rest = removeNodes(graph, [node(graph, 'b')]);
    expect(shapeOf(rest)).toEqual(['a', 'e']);
    expect(problemsOf(rest)).toEqual([expect.stringContaining('Nothing leads'), expect.stringContaining('Nothing leads')]);
  });
  test('the trigger cannot be deleted', () => {
    expect(removeNodes(graph, [TRIGGER_ID]).nodes).toHaveLength(graph.nodes.length);
  });
  test('refuses loops', () => {
    expect(canConnect(graph, node(graph, 'e'), node(graph, 'a'))).toBe(false);
    expect(canConnect(graph, node(graph, 'a'), node(graph, 'a'))).toBe(false);
    expect(setConnection(graph, node(graph, 'e'), 'next', node(graph, 'a'))).toBe(graph);
  });
  test('renames references together with a step', () => {
    const before = definitionToGraph(
      define([transform('a'), transform('ab', { x: '{{steps.a.output}} {{ steps.a.output.b ?? "steps.a.c" }} {{steps.ab_c.output}} steps.a.x' })]),
    );
    const { steps } = readGraph(renameStep(before, node(before, 'a'), 'new')).definition;
    expect(steps[0].id).toBe('new');
    expect(steps[1].output.x).toBe('{{steps.new.output}} {{ steps.new.output.b ?? "steps.a.c" }} {{steps.ab_c.output}} steps.a.x');
  });
  test('arranges nodes that nothing leads to', () => {
    const { nodes } = arrange(removeNodes(graph, [node(graph, 'b')]));
    expect(new Set(nodes.map(({ position }) => `${position.x},${position.y}`)).size).toBe(nodes.length);
  });
});

describe('connections made by hand', () => {
  const graph = definitionToGraph(define([condition('a', [wait('b')], [wait('c')]), wait('d'), wait('e')]));

  test('a branch that skips the common step', () => {
    const changed = setConnection(graph, node(graph, 'b'), 'next', node(graph, 'e'));
    expect(shapeOf(changed)).toEqual([['a', ['b'], ['c', 'd']], 'e']);
    expect(problemsOf(changed)).toEqual([]);
  });
  test('a branch that ends while the other goes on is only a longer branch', () => {
    const changed = setConnection(graph, node(graph, 'b'), 'next', null);
    expect(shapeOf(changed)).toEqual([['a', ['b'], ['c', 'd', 'e']]]);
    expect(problemsOf(changed)).toEqual([]);
  });
  test('a nested branch that crosses into the other branch is reported', () => {
    const nested = definitionToGraph(define([condition('a', [condition('b', [wait('c')], [wait('d')])], [wait('f')]), wait('g')]));
    const changed = setConnection(nested, node(nested, 'c'), 'next', node(nested, 'f'));
    expect(problemsOf(changed)).toEqual(expect.arrayContaining([expect.stringMatching(/^connection: /)]));
  });
});

describe('validation agrees with the API', () => {
  const invalid = {
    'reference to a later step': define([transform('a', '{{steps.b.output}}'), transform('b')]),
    'reference to the other branch': define([condition('a', [transform('b')], [transform('c', '{{steps.b.output}}')])]),
    'unknown root': define([transform('a', '{{env.SECRET}}')]),
    'unknown field of a step': define([transform('a'), transform('b', '{{steps.a.body}}')]),
    'unclosed reference': define([transform('a', 'Hello {{trigger.body')]),
    'fallback that is an object': define([transform('a', '{{trigger.body.x ?? {} }}')]),
    'the same ID twice': define([wait('a'), wait('a')]),
    'bad ID': define([wait('A b')]),
    'delay longer than the workflow': define([wait('a', 3600)]),
    'fraction of a second': define([wait('a', 1.5)]),
    'path without slash': define([http('a', {}, { path: 'items' })]),
    'path with a query': define([http('a', {}, { path: '/items?x=1' })]),
    'reserved header': define([http('a', {}, { headers: { Host: 'x' } })]),
    'secret header': define([http('a', {}, { headers: { Authorization: 'x' } })]),
    'header with a space': define([http('a', {}, { headers: { 'X Y': 'x' } })]),
    'no integration': define([http('a', { integrationId: '' })]),
    'timeout too long': define([http('a', { timeoutSeconds: 31 })]),
    'no rules': define([condition('a', [], [], [])]),
    'too many steps': define(Array.from({ length: 51 }, (_, index) => wait(`s${index}`))),
    'conditions too deep': define(['a', 'b', 'c', 'd', 'e', 'f'].reduce((inner, id) => [condition(id, inner)], [wait('z')])),
    'webhook missing': define([], { type: 'webhook', webhookId: '' }),
    'cron with four fields': define([], { type: 'schedule', pattern: '0 9 * *', timezone: 'UTC' }),
    'unknown time zone': define([], { type: 'schedule', pattern: '0 9 * * *', timezone: 'Mars/Base' }),
    'forbidden name': define([transform('a', JSON.parse('{"a":{"constructor":1}}'))]),
  };
  test.each(Object.entries(invalid))('%s', (_, definition) => {
    const { definition: result, problems } = checkGraph(definitionToGraph(definition));
    expect(definitionSchema.safeParse(result).success).toBe(false);
    expect(problems).not.toEqual([]);
  });

  test('errors of the API find their step', () => {
    const bad = structuredClone(EVERYTHING);
    bad.steps[1].then[0].request.path = 'x';
    const issue = definitionSchema.safeParse(bad).error.issues[0];
    const graph = definitionToGraph(EVERYTHING);
    const field = `definition.${issue.path.join('.')}`;
    const [found] = locateApiDetails([{ field, message: 'x' }], readGraph(graph).places);
    expect(found).toEqual({ nodeId: node(graph, 'notify'), field: 'request.path', message: 'x' });
    expect(locateApiDetails([{ field: 'definition.trigger.webhookId', message: 'x' }], new Map())).toEqual([
      { nodeId: TRIGGER_ID, field: 'webhookId', message: 'x' },
    ]);
  });
});

test('values that cannot be converted are reported, not guessed', () => {
  const graph = definitionToGraph(define([http('a', {}, { method: 'POST' })]));
  const change = (form) => problemsOf(updateForm(graph, node(graph, 'a'), form));
  expect(change({ body: '{ "a": ' })).toEqual([expect.stringMatching(/^request.body: .*JSON/)]);
  expect(change({ query: [{ key: 'a', value: '1' }, { key: 'a', value: '2' }] })).toEqual(['request.query.1: "a" is there twice']);
  expect(change({ query: [{ key: '', value: '1' }] })).toEqual(['request.query.0: Enter a name']);
  expect(change({ timeoutSeconds: '' })).toEqual([expect.stringMatching(/^timeoutSeconds: Enter a whole number/)]);
});

test('offers only references that a step can use', () => {
  const graph = definitionToGraph(EVERYTHING);
  const { plan } = readGraph(graph);
  const paths = (stepId) => referencesFor(node(graph, stepId), plan, 'webhook').map(({ path }) => path);
  expect(paths('fetch')).toEqual(['trigger.body', 'trigger.event.id', 'execution.id']);
  expect(paths('small')).toEqual(['steps.nested.output', 'steps.is_large.output', 'steps.fetch.output', 'trigger.body', 'trigger.event.id', 'execution.id']);
});
