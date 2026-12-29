'use client';

import { Handle, Position, useNodeConnections } from '@xyflow/react';
import { TriangleAlert } from 'lucide-react';
import { memo } from 'react';
import { StatusIcon, statusOf } from '@/components/ui/status-badge';
import { cx, plural } from '@/lib/format';
import { AddStepButton } from './add-step-menu';
import { useEditorContext } from './editor-context';
import { HANDLE_LABELS, handlesOf, NODE } from './model/graph';
import { kindOf, summaryOf, titleOf } from './step-kinds';

const LEFT = { next: '50%', then: '25%', else: '75%' };
const HANDLE = '!size-3 !rounded-full !border-2 !border-line-strong !bg-surface';
const STATUS_RING = { SUCCEEDED: 'border-success', FAILED: 'border-danger', RUNNING: 'border-info', WAITING: 'border-info' };
const STATUS_TEXT = { SUCCEEDED: 'text-success', FAILED: 'text-danger', RUNNING: 'text-info', WAITING: 'text-info' };

function Output({ nodeId, name, handle }) {
  const { dispatch, isReadOnly } = useEditorContext();
  const isOpen = useNodeConnections({ id: nodeId, handleType: 'source', handleId: handle }).length === 0;
  return (
    <>
      <Handle type="source" id={handle} position={Position.Bottom} isConnectable={!isReadOnly} style={{ left: LEFT[handle] }} className={HANDLE} />
      {handle !== 'next' && (
        <span
          className={cx('absolute top-full mt-1 px-2 text-caption text-ink-muted', handle === 'then' ? 'left-1/4' : 'right-1/4')}
        >
          {HANDLE_LABELS[handle]}
        </span>
      )}
      {isOpen && !isReadOnly && (
        <span className="absolute top-full mt-5 -translate-x-1/2" style={{ left: LEFT[handle] }}>
          <AddStepButton
            label={`Add a step after ${name}${handle === 'next' ? '' : `, ${HANDLE_LABELS[handle].toLowerCase()} branch`}`}
            onAdd={(kind) => dispatch({ type: 'insert', kind, source: nodeId, handle })}
          />
        </span>
      )}
    </>
  );
}

/** The trigger and all steps. Details are edited in the panel, not here. */
export const WorkflowNode = memo(function WorkflowNode({ id, data, selected }) {
  const context = useEditorContext();
  const problems = context.problems.get(id) ?? [];
  const status = context.statuses.get(data.stepId);
  const { icon: Icon, label } = kindOf(data);
  const isTrigger = data.kind === 'trigger';
  return (
    <div
      style={{ width: NODE.width, height: NODE.height }}
      className={cx(
        'relative flex items-center gap-3 rounded-card border bg-surface px-3 text-left text-ink shadow-raised transition-[border-color,box-shadow] duration-150',
        selected ? 'border-accent ring-1 ring-accent' : (STATUS_RING[status] ?? 'border-line hover:border-line-strong'),
        status === 'SKIPPED' && 'opacity-60',
      )}
    >
      {!isTrigger && <Handle type="target" position={Position.Top} isConnectable={!context.isReadOnly} className={HANDLE} />}
      <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-control', isTrigger ? 'bg-accent-soft text-accent' : 'bg-sunken text-ink-muted')}>
        <Icon aria-hidden size={18} strokeWidth={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{titleOf(data)}</span>
        <span className="truncate text-caption text-ink-subtle">
          <span className="sr-only">{label}: </span>
          {summaryOf(data, context)}
        </span>
      </span>
      {status ? (
        <span className={cx('shrink-0', STATUS_TEXT[status] ?? 'text-ink-subtle')} title={statusOf(status).label}>
          <StatusIcon status={status} />
          <span className="sr-only">{statusOf(status).label}</span>
        </span>
      ) : (
        problems.length > 0 && (
          <span className="shrink-0 text-warning" title={problems[0].message}>
            <TriangleAlert aria-hidden size={16} strokeWidth={1.75} />
            <span className="sr-only">{plural(problems.length, 'problem')}</span>
          </span>
        )
      )}
      {handlesOf(data.kind).map((handle) => (
        <Output key={handle} nodeId={id} name={titleOf(data)} handle={handle} />
      ))}
    </div>
  );
});
