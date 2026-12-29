'use client';

import '@xyflow/react/style.css';
import { Background, BackgroundVariant, Controls, MarkerType, MiniMap, ReactFlow, useReactFlow } from '@xyflow/react';
import { useEffect, useRef } from 'react';
import { useEditorContext } from './editor-context';
import { canConnect } from './model/graph';
import { DRAG_TYPE } from './node-palette';
import { titleOf } from './step-kinds';
import { WorkflowEdge } from './workflow-edge';
import { WorkflowNode } from './workflow-node';

const NODE_TYPES = { trigger: WorkflowNode, step: WorkflowNode };
const EDGE_TYPES = { flow: WorkflowEdge };
const EDGE_OPTIONS = { markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: 'var(--line-strong)' } };
/** From here on, a workflow does not fit on most screens. */
const MANY = 8;
const FIT = { padding: 0.2, maxZoom: 1, minZoom: 0.4 };
const THEME = {
  '--xy-edge-stroke': 'var(--line-strong)',
  '--xy-edge-stroke-width': 1.5,
  '--xy-connectionline-stroke': 'var(--accent)',
  '--xy-connectionline-stroke-width': 2,
  '--xy-background-color': 'var(--canvas)',
  '--xy-background-pattern-color': 'var(--line)',
  '--xy-minimap-background-color': 'var(--surface)',
  '--xy-minimap-mask-background-color': 'color-mix(in srgb, var(--canvas) 70%, transparent)',
  '--xy-minimap-node-background-color': 'var(--line-strong)',
  '--xy-controls-button-background-color': 'var(--surface)',
  '--xy-controls-button-background-color-hover': 'var(--sunken)',
  '--xy-controls-button-color': 'var(--ink)',
  '--xy-controls-button-color-hover': 'var(--ink)',
  '--xy-controls-button-border-color': 'var(--line)',
  '--xy-attribution-background-color': 'transparent',
};

/** Shows a node that was added or chosen elsewhere, if it is out of sight. */
function useReveal(nodeId, containerRef) {
  const flow = useReactFlow();
  useEffect(() => {
    if (!nodeId) return undefined;
    const frame = requestAnimationFrame(() => {
      const node = flow.getNode(nodeId);
      const box = containerRef.current?.getBoundingClientRect();
      if (!node || !box?.width) return;
      const { x, y } = flow.flowToScreenPosition(node.position);
      const zoom = flow.getZoom();
      const isVisible = x >= box.left && y >= box.top && x + 256 * zoom <= box.right && y + 110 * zoom <= box.bottom;
      if (isVisible) return;
      // Not setCenter: it still uses the width from before the panel opened.
      const center = { x: box.width / 2 - (node.position.x + 128) * zoom, y: box.height / 2 - (node.position.y + 36) * zoom };
      flow.setViewport({ ...center, zoom }, { duration: 200 });
    });
    return () => cancelAnimationFrame(frame);
  }, [nodeId, flow, containerRef]);
}

export function WorkflowCanvas({ graph, selectedId }) {
  const { dispatch, isReadOnly } = useEditorContext();
  const flow = useReactFlow();
  const containerRef = useRef(null);
  useReveal(selectedId, containerRef);

  const onDrop = (event) => {
    const kind = event.dataTransfer.getData(DRAG_TYPE);
    if (!kind) return;
    event.preventDefault();
    const target = event.target.closest('[data-edge], .react-flow__edge');
    const edge = target && graph.edges.find(({ id }) => id === (target.dataset.edge ?? target.dataset.id));
    if (edge) return dispatch({ type: 'insert', kind, source: edge.source, handle: edge.sourceHandle });
    const { x, y } = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    return dispatch({ type: 'drop', kind, position: { x: x - 128, y: y - 36 } });
  };
  const nodes = graph.nodes.map((node) => (node.ariaLabel === titleOf(node.data) ? node : { ...node, ariaLabel: titleOf(node.data) }));

  return (
    <div
      ref={containerRef}
      className="relative min-h-0 min-w-0 flex-1"
      onDrop={isReadOnly ? undefined : onDrop}
      onDragOver={(event) => {
        if (isReadOnly || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
    >
      <ReactFlow
        aria-label="Workflow"
        nodes={nodes}
        edges={graph.edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        defaultEdgeOptions={EDGE_OPTIONS}
        onNodesChange={(changes) => dispatch({ type: 'nodes', changes })}
        onEdgesChange={(changes) => dispatch({ type: 'edges', changes })}
        onNodeDragStart={() => dispatch({ type: 'dragStart' })}
        onConnect={({ source, sourceHandle, target }) => dispatch({ type: 'connect', source, handle: sourceHandle, target })}
        isValidConnection={({ source, target }) => canConnect(graph, source, target)}
        nodesDraggable={!isReadOnly}
        nodesConnectable={!isReadOnly}
        // The editor deletes, because the steps around a deleted one are reconnected.
        deleteKeyCode={null}
        nodeDragThreshold={4}
        minZoom={0.2}
        maxZoom={1.5}
        fitView
        fitViewOptions={FIT}
        style={THEME}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
        <Controls showInteractive={false} fitViewOptions={FIT} className="overflow-hidden rounded-control border border-line" />
        {nodes.length > MANY && (
          <MiniMap pannable zoomable ariaLabel="Overview of the workflow" style={{ width: 144, height: 104 }} className="!hidden overflow-hidden rounded-control border border-line md:!block" />
        )}
      </ReactFlow>
    </div>
  );
}
