import { renameReferences } from './templates';
import { blankForm, formToStep, formToTrigger, stepToForm, triggerToForm } from './step-forms';

/**
 * The canvas shows a graph; the API stores nested steps, where a condition
 * contains its branches and whatever follows runs after either of them. In the
 * graph, both branches then lead to the same next node.
 *
 * Not every graph can be written as nested steps. `readGraph` therefore converts
 * the result back and reports each connection that would differ, so nothing is
 * saved that is not what the canvas shows.
 */
export const TRIGGER_ID = 'trigger';
export const NODE = { width: 256, height: 72 };
const GAP_X = 48;
const GAP_Y = 72;
const EMPTY_BRANCH = 120;

let counter = 0;
const newNodeId = () => `node-${(counter += 1)}-${Math.random().toString(36).slice(2, 8)}`;

export const handlesOf = (kind) => (kind === 'condition' ? ['then', 'else'] : ['next']);
export const HANDLE_LABELS = { next: 'Next step', then: 'True', else: 'False' };

/** A handle has one connection at most, so it names the edge. */
const edgeId = (source, handle) => `${source}:${handle}`;
export const createEdge = (source, sourceHandle, target) => ({
  id: edgeId(source, sourceHandle),
  type: 'flow',
  source,
  sourceHandle,
  target,
});
const createNode = (data, id = newNodeId()) => ({
  id,
  type: data.kind === 'trigger' ? 'trigger' : 'step',
  position: { x: 0, y: 0 },
  data,
});

/** The connections that nested steps imply. `ends` are the handles that lead to what follows. */
function connect(entries, ends, edges) {
  for (const { node, branches } of entries) {
    for (const { source, handle } of ends) edges.push(createEdge(source, handle, node.id));
    ends = branches
      ? ['then', 'else'].flatMap((name) => connect(branches[name], [{ source: node.id, handle: name }], edges))
      : [{ source: node.id, handle: 'next' }];
  }
  return ends;
}
const START = [{ source: TRIGGER_ID, handle: 'next' }];

export function definitionToGraph(definition) {
  const nodes = [createNode(triggerToForm(definition), TRIGGER_ID)];
  const toEntries = (steps) =>
    steps.map((step) => {
      const node = createNode(stepToForm(step));
      nodes.push(node);
      if (step.type !== 'condition') return { node };
      return { node, branches: { then: toEntries(step.then ?? []), else: toEntries(step.else ?? []) } };
    });
  const edges = [];
  connect(toEntries(definition.steps), START, edges);
  return arrange({ nodes, edges });
}

const targetsOf = (edges) => new Map(edges.map(({ id, target }) => [id, target]));

/** Everything that can run after a node, including itself. */
export function reachableFrom(start, edges) {
  const found = new Set();
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.pop();
    if (!id || found.has(id)) continue;
    found.add(id);
    for (const { source, target } of edges) if (source === id) queue.push(target);
  }
  return found;
}

/** The first node that both branches lead to. */
function findJoin(left, right, edges) {
  if (!left || !right) return null;
  const other = reachableFrom(right, edges);
  const common = [...reachableFrom(left, edges)].filter((id) => other.has(id));
  const reach = (id) => reachableFrom(id, edges).size;
  return common.reduce((best, id) => (best === null || reach(id) > reach(best) ? id : best), null);
}

function toTree({ nodes, edges }) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const targets = targetsOf(edges);
  const visited = new Set();
  const sequence = (start, stop) => {
    const entries = [];
    let id = start;
    while (id && id !== stop && !visited.has(id)) {
      visited.add(id);
      const node = byId.get(id);
      if (node.data.kind === 'condition') {
        const [onTrue, onFalse] = ['then', 'else'].map((name) => targets.get(edgeId(id, name)));
        const join = findJoin(onTrue, onFalse, edges);
        const end = join ?? stop;
        entries.push({ node, branches: { then: sequence(onTrue, end), else: sequence(onFalse, end) } });
        id = join;
      } else {
        entries.push({ node });
        id = targets.get(edgeId(id, 'next'));
      }
    }
    return entries;
  };
  return { entries: sequence(targets.get(edgeId(TRIGGER_ID, 'next')), null), visited };
}

const titleOf = (node) => (node.data.kind === 'trigger' ? 'the trigger' : `“${node.data.name || node.data.stepId}”`);

/**
 * Returns the definition for the API, the order of steps, and structural
 * problems. `places` maps a step's location in the definition to its node.
 */
export function readGraph(graph) {
  const { nodes, edges } = graph;
  const { entries, visited } = toTree(graph);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const problems = [];
  const report = (nodeId, field, message) => problems.push({ nodeId, field, message });

  for (const node of nodes) {
    if (node.id !== TRIGGER_ID && !visited.has(node.id)) {
      report(node.id, 'connection', 'Nothing leads to this step. Connect it, or delete it.');
    }
  }
  const expected = [];
  connect(entries, START, expected);
  const actual = targetsOf(edges);
  for (const { id, source, sourceHandle, target } of expected) {
    if (actual.get(id) === target) continue;
    const branch = sourceHandle === 'next' ? 'This step' : `The ${HANDLE_LABELS[sourceHandle].toLowerCase()} branch`;
    report(source, 'connection', `${branch} must continue with ${titleOf(byId.get(target))}, where the other branch goes.`);
  }
  const wanted = targetsOf(expected);
  for (const { id, source, target } of edges) {
    const isKnown = source === TRIGGER_ID || visited.has(source);
    if (isKnown && !wanted.has(id)) {
      report(source, 'connection', `Branches can only meet in one step. Check the connection to ${titleOf(byId.get(target))}.`);
    }
  }

  const places = new Map();
  const plan = [];
  const toSteps = (list, path, guards) =>
    list.map(({ node, branches }, index) => {
      const own = `${path}.${index}`;
      places.set(own, node.id);
      const { step, problems: found } = formToStep(node.data);
      for (const { field, message } of found) report(node.id, field, message);
      plan.push({ node, step, guards });
      if (!branches) return step;
      for (const [name, isTrue] of [['then', true], ['else', false]]) {
        step[name] = toSteps(branches[name], `${own}.${name}`, [...guards, { nodeId: node.id, isTrue }]);
      }
      return step;
    });
  const steps = toSteps(entries, 'steps', []);
  const { trigger, settings } = formToTrigger(byId.get(TRIGGER_ID).data);
  return { definition: { schemaVersion: 1, trigger, settings, steps }, plan, places, problems };
}

/** Top to bottom, with branches side by side. Unconnected nodes are put on the right. */
export function arrange(graph) {
  const { entries, visited } = toTree(graph);
  const positions = new Map([[TRIGGER_ID, { x: -NODE.width / 2, y: 0 }]]);
  // An empty branch has no node, but its connection still needs a place of its own.
  const lanes = new Map();
  const row = NODE.height + GAP_Y;

  const widthOf = (list) => Math.max(...list.map(({ branches }) => (branches ? widthOfBranches(branches).total : NODE.width)));
  const widthOfBranches = (branches) => {
    const isEmpty = branches.then.length + branches.else.length === 0;
    const [left, right] = ['then', 'else'].map((name) => (branches[name].length > 0 ? widthOf(branches[name]) : EMPTY_BRANCH));
    return { left, right, total: isEmpty ? NODE.width : Math.max(NODE.width, left + GAP_X + right) };
  };
  const place = (list, center, top) => {
    let y = top;
    for (const { node, branches } of list) {
      positions.set(node.id, { x: center - NODE.width / 2, y });
      y += row;
      if (branches) {
        const { left, right } = widthOfBranches(branches);
        const start = center - (left + GAP_X + right) / 2;
        const centers = { then: start + left / 2, else: start + left + GAP_X + right / 2 };
        for (const name of ['then', 'else']) if (branches[name].length === 0) lanes.set(edgeId(node.id, name), centers[name]);
        y = Math.max(place(branches.then, centers.then, y), place(branches.else, centers.else, y));
      }
    }
    return y;
  };
  place(entries, 0, row);

  const right = Math.max(...[...positions.values()].map(({ x }) => x)) + NODE.width + GAP_X;
  let y = 0;
  for (const { id } of graph.nodes) {
    if (id === TRIGGER_ID || visited.has(id)) continue;
    positions.set(id, { x: right, y });
    y += row;
  }
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node, position: positions.get(node.id) })),
    edges: graph.edges.map((edge) => ({ ...edge, data: { laneX: lanes.get(edge.id) } })),
  };
}

const STEP_NAMES = { http: 'request', condition: 'check', transform: 'transform', delay: 'wait' };
function freeStepId(nodes, base) {
  const taken = new Set(nodes.map(({ data }) => data.stepId));
  let id = base;
  for (let number = 2; taken.has(id); number += 1) id = `${base}_${number}`;
  return id;
}
export const newStep = (nodes, kind) => createNode(blankForm(kind, freeStepId(nodes, STEP_NAMES[kind])));

/** Puts a new step behind the given handles. What followed them now follows the step. */
function insertBehind({ nodes, edges }, kind, ends) {
  const node = newStep(nodes, kind);
  const targets = targetsOf(edges);
  const following = targets.get(edgeId(ends[0].source, ends[0].handle));
  const replaced = new Set(ends.map(({ source, handle }) => edgeId(source, handle)));
  const added = ends.map(({ source, handle }) => createEdge(source, handle, node.id));
  if (following) added.push(...handlesOf(kind).map((handle) => createEdge(node.id, handle, following)));
  return {
    nodes: [...nodes, node],
    edges: [...edges.filter(({ id }) => !replaced.has(id)), ...added],
    addedId: node.id,
  };
}
export const insertAfter = (graph, kind, source, handle) => insertBehind(graph, kind, [{ source, handle }]);

/** Adds a step at the end. After a condition, it follows both branches. */
export function appendStep(graph, kind) {
  const ends = connect(toTree(graph).entries, START, []);
  const targets = targetsOf(graph.edges);
  const open = ends.filter(({ source, handle }) => !targets.has(edgeId(source, handle)));
  return insertBehind(graph, kind, open.length > 0 ? open : ends);
}

/** Removes steps. What came before continues with what came after. */
export function removeNodes(graph, ids) {
  return ids
    .filter((id) => id !== TRIGGER_ID)
    .reduce(({ nodes, edges }, id) => {
      const node = nodes.find((item) => item.id === id);
      if (!node) return { nodes, edges };
      const targets = targetsOf(edges);
      const [first, second] = handlesOf(node.data.kind).map((handle) => targets.get(edgeId(id, handle)));
      const following = node.data.kind === 'condition' ? findJoin(first, second, edges) : first;
      return {
        nodes: nodes.filter((item) => item.id !== id),
        edges: edges
          .filter(({ source }) => source !== id)
          .flatMap((edge) => {
            if (edge.target !== id) return [edge];
            return following ? [{ ...edge, target: following }] : [];
          }),
      };
    }, graph);
}

export const canConnect = ({ nodes, edges }, source, target) =>
  target !== TRIGGER_ID &&
  nodes.some(({ id }) => id === target) &&
  // Workflows only move forward.
  !reachableFrom(target, edges).has(source);

/** Replaces the connection of a handle. No target disconnects it. */
export function setConnection(graph, source, handle, target) {
  const edges = graph.edges.filter(({ id }) => id !== edgeId(source, handle));
  if (target && !canConnect({ ...graph, edges }, source, target)) return graph;
  return { ...graph, edges: target ? [...edges, createEdge(source, handle, target)] : edges };
}

export const updateForm = (graph, id, change) => ({
  ...graph,
  nodes: graph.nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...change } } : node)),
});

/** Changes the ID of a step, and every reference to it. */
export function renameStep(graph, id, stepId) {
  const from = graph.nodes.find((node) => node.id === id).data.stepId;
  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      const data = renameReferences(node.data, from, stepId);
      return { ...node, data: node.id === id ? { ...data, stepId } : data };
    }),
  };
}

/** Equal for graphs that mean the same, wherever their nodes are. */
export const fingerprintOf = ({ nodes, edges }) =>
  JSON.stringify([
    nodes.map(({ id, data }) => [id, data]).sort(([a], [b]) => (a < b ? -1 : 1)),
    edges.map(({ id, target }) => [id, target]).sort(([a], [b]) => (a < b ? -1 : 1)),
  ]);
