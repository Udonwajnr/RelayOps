'use client';

import { useMemo, useReducer } from 'react';
import {
  appendStep, arrange, definitionToGraph, fingerprintOf, insertAfter, newStep, NODE, removeNodes, renameStep, setConnection, updateForm,
} from './model/graph';
import { checkGraph } from './model/validate';

const HISTORY = 100;
/** Typing in one field is one step to undo, unless there was a pause. */
const PAUSE = 1500;

const select = (graph, id) => ({
  nodes: graph.nodes.map((node) => (Boolean(node.selected) === (node.id === id) ? node : { ...node, selected: node.id === id })),
  edges: graph.edges.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)),
});
const withoutLanes = (graph) => ({ ...graph, edges: graph.edges.map((edge) => ({ ...edge, data: undefined })) });

const start = (definition) => {
  const graph = definitionToGraph(definition);
  return { graph, saved: fingerprintOf(graph), past: [], future: [], isArranged: true, freshId: null, lastEdit: null };
};

/** Remembers the present before a change. */
function remember(state, edit = null) {
  const { past, graph, isArranged, lastEdit } = state;
  const isSame = edit !== null && lastEdit?.key === edit.key && edit.at - lastEdit.at < PAUSE;
  return { ...state, past: isSame ? past : [...past.slice(1 - HISTORY), { graph, isArranged }], future: [], lastEdit: edit };
}
const travel = (state, from, to) => {
  const target = state[from].at(-1);
  if (!target) return state;
  const present = { graph: state.graph, isArranged: state.isArranged };
  return { ...state, ...target, [from]: state[from].slice(0, -1), [to]: [...state[to], present], lastEdit: null, freshId: null };
};

/** Applies a change to the structure. Keeps positions that someone chose by hand. */
function restructure(state, graph, { addedId, position } = {}) {
  if (graph === state.graph) return state;
  const isArranged = state.isArranged && !position;
  let next = { nodes: graph.nodes, edges: graph.edges };
  if (isArranged) next = arrange(next);
  else next = withoutLanes(next);
  if (position) next.nodes = next.nodes.map((node) => (node.id === addedId ? { ...node, position } : node));
  return { ...remember(state), graph: addedId ? select(next, addedId) : next, isArranged, freshId: addedId ?? null };
}
/** Below the node it follows. "Tidy up" makes room if there is none. */
function positionBelow(state, sourceId) {
  if (state.isArranged) return undefined;
  const source = state.graph.nodes.find(({ id }) => id === sourceId) ?? state.graph.nodes.at(-1);
  return { x: source.position.x + 24, y: source.position.y + 1.5 * NODE.height };
}

const ACTIONS = {
  load: (_, { definition }) => start(definition),
  saved: (state, { fingerprint }) => ({ ...state, saved: fingerprint }),
  undo: (state) => travel(state, 'past', 'future'),
  redo: (state) => travel(state, 'future', 'past'),
  // From React Flow: selection, measured sizes and dragging.
  nodes: (state, { changes }) => {
    const nodes = changes.applyTo(state.graph.nodes);
    const fresh = nodes.find(({ id }) => id === state.freshId);
    return { ...state, graph: { ...state.graph, nodes }, freshId: fresh?.selected ? state.freshId : null };
  },
  edges: (state, { changes }) => ({ ...state, graph: { ...state.graph, edges: changes.applyTo(state.graph.edges) } }),
  dragStart: (state) => ({ ...remember(state), graph: withoutLanes(state.graph), isArranged: false }),
  select: (state, { id }) => ({ ...state, graph: select(state.graph, id), freshId: null }),
  reveal: (state) => ({ ...state, freshId: null }),

  insert: (state, { kind, source, handle }) => {
    const graph = insertAfter(state.graph, kind, source, handle);
    return restructure(state, graph, { addedId: graph.addedId, position: positionBelow(state, source) });
  },
  append: (state, { kind }) => {
    const graph = appendStep(state.graph, kind);
    const before = graph.edges.find(({ target }) => target === graph.addedId);
    return restructure(state, graph, { addedId: graph.addedId, position: positionBelow(state, before?.source) });
  },
  drop: (state, { kind, position }) => {
    const node = newStep(state.graph.nodes, kind);
    return restructure(state, { ...state.graph, nodes: [...state.graph.nodes, node] }, { addedId: node.id, position });
  },
  remove: (state, { nodeIds = [], edgeIds = [] }) => {
    const edges = state.graph.edges.filter(({ id }) => !edgeIds.includes(id));
    if (nodeIds.length === 0 && edges.length === state.graph.edges.length) return state;
    return restructure(state, removeNodes({ ...state.graph, edges }, nodeIds));
  },
  connect: (state, { source, handle, target }) => restructure(state, setConnection(state.graph, source, handle, target)),
  arrange: (state) => ({ ...remember(state), graph: arrange(state.graph), isArranged: true }),

  form: (state, { id, change, at }) => ({
    ...remember(state, { key: `${id}:${Object.keys(change).join()}`, at }),
    graph: updateForm(state.graph, id, change),
  }),
  rename: (state, { id, stepId }) => ({ ...remember(state), graph: renameStep(state.graph, id, stepId) }),
};
export const editorReducer = (state, { type, ...action }) => ACTIONS[type](state, action);

/** What is on the canvas, its history, and what follows from it. */
export function useEditor(definition) {
  const [state, dispatch] = useReducer(editorReducer, definition, start);
  const { graph, saved, freshId } = state;
  const fingerprint = useMemo(() => fingerprintOf(graph), [graph]);
  // Positions and selection do not change the definition.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const checked = useMemo(() => checkGraph(graph), [fingerprint]);
  return {
    ...checked,
    graph,
    fingerprint,
    dispatch,
    freshId,
    isDirty: fingerprint !== saved,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
