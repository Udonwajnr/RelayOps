'use client';

import { Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form-field';
import { Notice } from '@/components/ui/states';
import { useEditorContext } from './editor-context';
import { canConnect, HANDLE_LABELS, handlesOf, TRIGGER_ID } from './model/graph';
import { isStepId } from './model/templates';
import { ConditionPanel } from './panels/condition-panel';
import { DelayPanel } from './panels/delay-panel';
import { HttpPanel } from './panels/http-panel';
import { TransformPanel } from './panels/transform-panel';
import { TriggerPanel } from './panels/trigger-panel';
import { PanelContext, usePanel } from './panels/use-field';
import { kindOf, titleOf } from './step-kinds';

const PANELS = { trigger: TriggerPanel, http: HttpPanel, condition: ConditionPanel, transform: TransformPanel, delay: DelayPanel };

/** Renaming changes every reference, so it happens once, when the new ID is complete. */
function StepIdField({ graph }) {
  const { id, form, errorOf } = usePanel();
  const { dispatch } = useEditorContext();
  const [draft, setDraft] = useState(null);
  const value = draft ?? form.stepId;
  const isTaken = graph.nodes.some((node) => node.id !== id && node.data.stepId === value);
  let problem;
  if (!isStepId(value)) problem = 'Use lower-case letters, digits and "_", starting with a letter';
  else if (isTaken) problem = 'Another step has this ID';
  const commit = () => {
    if (problem) return;
    if (value !== form.stepId) dispatch({ type: 'rename', id, stepId: value });
    setDraft(null);
  };
  return (
    <FormField
      label="Step ID"
      hint={`Later steps use its result as {{steps.${form.stepId}.output}}.`}
      error={draft === null ? errorOf('id') : problem}
    >
      {(field) => (
        <Input
          spellCheck={false}
          className="font-mono"
          {...field}
          value={value}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => event.key === 'Enter' && commit()}
        />
      )}
    </FormField>
  );
}

/** The same connections as on the canvas, for keyboards and small screens. */
function Connections({ graph }) {
  const { id, form } = usePanel();
  const { dispatch } = useEditorContext();
  return handlesOf(form.kind).map((handle) => {
    const target = graph.edges.find((edge) => edge.source === id && edge.sourceHandle === handle)?.target ?? '';
    const others = { ...graph, edges: graph.edges.filter((edge) => edge.source !== id || edge.sourceHandle !== handle) };
    return (
      <FormField key={handle} label={handle === 'next' ? 'Continue with' : `If ${HANDLE_LABELS[handle].toLowerCase()}, continue with`}>
        {(field) => (
          <Select {...field} value={target} onChange={(event) => dispatch({ type: 'connect', source: id, handle, target: event.target.value || null })}>
            <option value="">Nothing, end here</option>
            {graph.nodes
              .filter((node) => node.id !== id && canConnect(others, id, node.id))
              .map((node) => (
                <option key={node.id} value={node.id}>
                  {titleOf(node.data)}
                </option>
              ))}
          </Select>
        )}
      </FormField>
    );
  });
}

export function NodeConfigurationPanel({ node, graph, problems, onClose }) {
  const { dispatch, isReadOnly } = useEditorContext();
  const { id, data: form } = node;
  const isTrigger = id === TRIGGER_ID;
  const { icon: Icon, label } = kindOf(form);
  const Fields = PANELS[form.kind];
  const change = (part) => dispatch({ type: 'form', id, change: part, at: Date.now() });
  const connectionProblems = problems.filter(({ field }) => field === 'connection');

  return (
    <aside
      aria-label={`Settings of ${titleOf(form)}`}
      className="fixed inset-0 z-30 flex flex-col bg-surface md:static md:z-auto md:w-[380px] md:shrink-0 md:border-l md:border-line"
    >
      <div className="flex items-center gap-2 border-b border-line py-2 pr-2 pl-4">
        <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0 text-ink-muted" />
        <h2 className="min-w-0 flex-1 truncate font-semibold">{isTrigger ? 'Trigger' : label}</h2>
        <IconButton label="Close settings" icon={X} size="sm" onClick={onClose} />
      </div>
      <PanelContext value={{ id, form, change, problems }}>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* A disabled fieldset disables everything inside. */}
          <fieldset disabled={isReadOnly} className="flex min-w-0 flex-col gap-4 p-4">
            <legend className="sr-only">Settings</legend>
            {connectionProblems.map(({ message }) => (
              <Notice key={message} tone="warning">
                {message}
              </Notice>
            ))}
            {!isTrigger && (
              <FormField label="Name" isOptional error={problems.find(({ field }) => field === 'name')?.message}>
                {(field) => <Input {...field} placeholder={form.stepId} value={form.name} onChange={(event) => change({ name: event.target.value })} />}
              </FormField>
            )}
            <Fields />
            <div className="flex flex-col gap-4 border-t border-line pt-4">
              {!isTrigger && (
                <>
                  <StepIdField graph={graph} />
                  <FormField label="If this step fails">
                    {(field) => (
                      <Select {...field} value={form.onError} onChange={(event) => change({ onError: event.target.value })}>
                        <option value="stop">Stop the execution</option>
                        <option value="continue">Continue with the next step</option>
                      </Select>
                    )}
                  </FormField>
                </>
              )}
              <Connections graph={graph} />
              {!isTrigger && !isReadOnly && (
                <div>
                  <Button icon={Trash2} className="text-danger" onClick={() => dispatch({ type: 'remove', nodeIds: [id] })}>
                    Delete step
                  </Button>
                </div>
              )}
            </div>
          </fieldset>
        </div>
      </PanelContext>
    </aside>
  );
}
