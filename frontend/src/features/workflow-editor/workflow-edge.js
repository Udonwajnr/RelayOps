'use client';

import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath } from '@xyflow/react';
import { memo } from 'react';
import { AddStepButton } from './add-step-menu';
import { useEditorContext } from './editor-context';

const RADIUS = 10;
const BEND = 28;

/** Lines between points, all horizontal or vertical, with rounded corners. */
function roundedPath(points) {
  const towards = ([x, y], [toX, toY], distance) => [x + Math.sign(toX - x) * distance, y + Math.sign(toY - y) * distance];
  const lengthOf = ([x, y], [toX, toY]) => Math.abs(toX - x) + Math.abs(toY - y);
  const corners = points.slice(1, -1).map((point, index) => {
    const before = points[index];
    const after = points[index + 2];
    const radius = Math.min(RADIUS, lengthOf(before, point) / 2, lengthOf(point, after) / 2);
    return `L ${towards(point, before, radius)} Q ${point} ${towards(point, after, radius)}`;
  });
  return `M ${points[0]} ${corners.join(' ')} L ${points.at(-1)}`;
}

/** Paths bend close to the target, so that they stay in the column of their branch. */
function route({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, data }) {
  const shared = { sourcePosition, targetPosition, borderRadius: RADIUS };
  const height = targetY - sourceY;
  const laneX = data?.laneX;
  if (laneX === undefined) {
    const centerY = height > 2 * BEND ? targetY - BEND : undefined;
    const [path, labelX, labelY] = getSmoothStepPath({ ...shared, sourceX, sourceY, targetX, targetY, centerY });
    // Next to the source, where the connection has not met another one yet.
    return height > 2 * BEND ? [path, sourceX, sourceY + Math.min(32, height / 2)] : [path, labelX, labelY];
  }
  const path = roundedPath([
    [sourceX, sourceY],
    [sourceX, sourceY + 14],
    [laneX, sourceY + 14],
    [laneX, targetY - 14],
    [targetX, targetY - 14],
    [targetX, targetY],
  ]);
  return [path, laneX, sourceY + Math.min(36, height / 2)];
}

export const WorkflowEdge = memo(function WorkflowEdge(props) {
  const { id, source, sourceHandleId, markerEnd, selected } = props;
  const { dispatch, isReadOnly } = useEditorContext();
  const [path, x, y] = route(props);
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} interactionWidth={24} style={selected ? { stroke: 'var(--accent)', strokeWidth: 2 } : undefined} />
      {!isReadOnly && (
        <EdgeLabelRenderer>
          {/* Above the connections of a selected step, which React Flow raises to 1000. */}
          <span className="absolute" style={{ zIndex: 1001, transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>
            <AddStepButton data-edge={id} label="Insert a step here" onAdd={(kind) => dispatch({ type: 'insert', kind, source, handle: sourceHandleId })} />
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
