'use client';

import { ReactFlowProvider } from '@xyflow/react';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PageBody, PageSkeleton } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { ErrorState, Notice } from '@/components/ui/states';
import { toast, toastError } from '@/components/ui/toaster';
import { useExecution } from '@/features/executions/use-executions';
import { useIntegrations, useWebhooks } from '@/features/integrations/use-integrations';
import { useOrganization } from '@/features/organizations/organization-context';
import { useWorkflow, useWorkflowMutation } from '@/features/workflows/use-workflows';
import { getWorkflow, publishWorkflow, setWorkflowActive, updateWorkflow } from '@/lib/api/workflows';
import { plural } from '@/lib/format';
import { EditorContext } from './editor-context';
import { EditorToolbar } from './editor-toolbar';
import { locateApiDetails } from './model/validate';
import { NodeConfigurationPanel } from './node-configuration-panel';
import { NodePalette } from './node-palette';
import { RunDialog } from './run-dialog';
import { RunStatus } from './run-status';
import { titleOf } from './step-kinds';
import { useEditor } from './use-editor';
import { useEditorKeys } from './use-editor-keys';
import { UnsavedChanges } from './unsaved-changes';
import { WorkflowCanvas } from './workflow-canvas';

const NO_STATUSES = new Map();

function ConflictDialog({ isOpen, onClose, onLoad, onOverwrite }) {
  return (
    <Dialog isOpen={isOpen} onClose={onClose} title="Someone else changed this workflow" size="confirm">
      <p className="text-ink-muted">It was saved after you opened it. Your changes are still here, but not saved.</p>
      <DialogActions>
        <Button onClick={onLoad}>Discard mine</Button>
        <Button variant="danger" onClick={onOverwrite}>
          Replace theirs
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function Editor({ latest }) {
  const { id: organizationId, can } = useOrganization();
  const isReadOnly = !can('workflow:manage');
  // The version being edited. A refetch must not move it, or saving would
  // silently replace what someone else saved in the meantime.
  const [base, setBase] = useState(latest);
  const editor = useEditor(base.definition);
  const { graph, definition, plan, places, fingerprint, isDirty, dispatch } = editor;
  const [busy, setBusy] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [executionId, setExecutionId] = useState(null);
  const [rejected, setRejected] = useState(null);

  const load = (workflow) => {
    setBase(workflow);
    dispatch({ type: 'load', definition: workflow.definition });
  };
  if (latest.revision > base.revision && !isDirty) load(latest);

  const integrations = useIntegrations().data;
  const webhooks = useWebhooks().data;
  const execution = useExecution(executionId);
  const save = useWorkflowMutation((id, body) => updateWorkflow(id, base.id, body));
  const publish = useWorkflowMutation((id, revision) => publishWorkflow(id, base.id, revision));
  const activate = useWorkflowMutation((id, isActive) => setWorkflowActive(id, base.id, isActive));

  // What the API refused counts until the workflow is changed.
  const problems = useMemo(
    () => [...editor.problems, ...(rejected?.fingerprint === fingerprint ? rejected.problems : [])],
    [editor.problems, rejected, fingerprint],
  );
  const { freshId } = editor;
  const shown = useMemo(() => {
    const nodes = new Map(graph.nodes.map((node) => [node.id, titleOf(node.data)]));
    // A step that was just added is incomplete, not wrong.
    return problems.filter(({ nodeId }) => nodeId !== freshId).map((problem) => ({ ...problem, title: nodes.get(problem.nodeId) }));
  }, [problems, graph.nodes, freshId]);
  const problemsByNode = useMemo(() => Map.groupBy(shown, ({ nodeId }) => nodeId), [shown]);
  const statuses = useMemo(
    () => (execution.data ? new Map(execution.data.steps.map(({ id, status }) => [id, status])) : NO_STATUSES),
    [execution.data],
  );
  const triggerType = definition.trigger.type;
  const context = useMemo(
    () => ({ dispatch, isReadOnly, problems: problemsByNode, statuses, plan, triggerType, integrations, webhooks }),
    [dispatch, isReadOnly, problemsByNode, statuses, plan, triggerType, integrations, webhooks],
  );

  const showProblems = (list) => {
    if (list.length === 0) return;
    dispatch({ type: 'select', id: list[0].nodeId });
    toast(`Fix ${plural(list.length, 'problem')} first`, { isError: true });
  };
  /** Shows a refusal where it belongs. Returns null, so callers can stop. */
  const refuse = (error) => {
    if (error.code === 'REVISION_CONFLICT') setDialog('conflict');
    else if (error.details?.some(({ field }) => field?.startsWith('definition') || field?.startsWith('steps') || field?.startsWith('trigger'))) {
      const located = locateApiDetails(error.details, places);
      setRejected({ fingerprint, problems: located });
      showProblems(located);
    } else toastError(error);
    return null;
  };

  async function store(revision = base.revision) {
    if (editor.problems.length > 0) {
      showProblems(editor.problems);
      return null;
    }
    try {
      const saved = await save.mutateAsync({ revision, definition });
      setBase(saved);
      dispatch({ type: 'saved', fingerprint });
      return saved;
    } catch (error) {
      return refuse(error);
    }
  }
  async function storeAndPublish() {
    const saved = isDirty ? await store() : base;
    if (!saved) return null;
    try {
      const published = await publish.mutateAsync(saved.revision);
      toast(`Published version ${published.publishedVersion}`);
      return published;
    } catch (error) {
      return refuse(error);
    }
  }
  async function setActive(isActive) {
    try {
      const changed = await activate.mutateAsync(isActive);
      toast(isActive ? 'The workflow is active' : 'The workflow is inactive. Running executions continue.');
      return changed;
    } catch (error) {
      return refuse(error);
    }
  }
  const during = (name, work) => async () => {
    if (busy) return;
    setBusy(name);
    try {
      await work();
    } finally {
      setBusy(null);
    }
  };
  const actions = {
    save: during('save', () => store()),
    publish: during('publish', storeAndPublish),
    toggle: during('toggle', () => setActive(latest.status !== 'ACTIVE')),
    run: () => setDialog('run'),
  };
  async function replaceTheirs() {
    setDialog(null);
    try {
      const { revision } = await getWorkflow(organizationId, base.id);
      if (await store(revision)) toast('Saved');
    } catch (error) {
      toastError(error);
    }
  }
  async function discardMine() {
    setDialog(null);
    try {
      load(await getWorkflow(organizationId, base.id));
    } catch (error) {
      toastError(error);
    }
  }

  useEditorKeys({ graph, dispatch, isReadOnly, onSave: () => isDirty && actions.save() });

  const chosen = graph.nodes.filter(({ selected }) => selected);
  const node = chosen.length === 1 ? chosen[0] : null;
  const hasChanges = isDirty || latest.hasUnpublishedChanges;
  return (
    <EditorContext value={context}>
      <ReactFlowProvider>
        <div className="flex h-[calc(100dvh-3.5rem)] min-h-96 flex-col md:h-[calc(100dvh-3rem)]">
          <EditorToolbar workflow={latest} editor={editor} isReadOnly={isReadOnly} hasChanges={hasChanges} problems={shown} busy={busy} actions={actions} />
          {latest.revision > base.revision && isDirty && busy === null && (
            <Notice tone="warning" className="rounded-none border-x-0 border-t-0" action={<Button size="sm" onClick={() => setDialog('conflict')}>Resolve</Button>}>
              Someone else saved this workflow while you were editing.
            </Notice>
          )}
          <div className="relative flex min-h-0 flex-1">
            {!isReadOnly && <NodePalette onAdd={(kind) => dispatch({ type: 'append', kind })} />}
            <div className="relative flex min-w-0 flex-1">
              <WorkflowCanvas graph={graph} selectedId={node?.id} />
              {executionId && <RunStatus executionId={executionId} execution={execution.data} error={execution.error} onClose={() => setExecutionId(null)} />}
            </div>
            {node && (
              <NodeConfigurationPanel key={node.id} node={node} graph={graph} problems={problemsByNode.get(node.id) ?? []} onClose={() => dispatch({ type: 'select', id: null })} />
            )}
          </div>
        </div>
      </ReactFlowProvider>
      <RunDialog
        isOpen={dialog === 'run'}
        onClose={() => setDialog(null)}
        workflow={latest}
        hasChanges={hasChanges}
        onPrepare={async ({ publish: needsVersion, activate: isInactive }) => {
          if (needsVersion && !(await storeAndPublish())) return false;
          return !isInactive || Boolean(await setActive(true));
        }}
        onStarted={({ id }) => {
          setExecutionId(id);
          setDialog(null);
        }}
      />
      <ConflictDialog isOpen={dialog === 'conflict'} onClose={() => setDialog(null)} onLoad={discardMine} onOverwrite={replaceTheirs} />
      <UnsavedChanges isDirty={isDirty && !isReadOnly} onDiscard={() => load(latest)} />
    </EditorContext>
  );
}

export function WorkflowEditor() {
  const { workflowId } = useParams();
  const { data: workflow, error, refetch } = useWorkflow(workflowId);
  if (workflow) return <Editor key={workflow.id} latest={workflow} />;
  if (!error) return <PageSkeleton />;
  return (
    <PageBody>
      <ErrorState error={error} onRetry={refetch} title={error.status === 404 ? 'This workflow does not exist' : undefined} />
    </PageBody>
  );
}
