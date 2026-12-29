'use client';

import { ArrowLeft, Ellipsis, LayoutGrid, Play, Plus, Power, PowerOff, Redo2, Save, TriangleAlert, Undo2, UploadCloud } from 'lucide-react';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Menu } from '@/components/ui/menu';
import { StatusBadge } from '@/components/ui/status-badge';
import { useOrganization } from '@/features/organizations/organization-context';
import { cx, plural } from '@/lib/format';
import { AddStepMenu } from './add-step-menu';

function versionText({ publishedVersion }, hasChanges) {
  if (!publishedVersion) return 'Not published';
  return hasChanges ? `Differs from version ${publishedVersion}` : `Version ${publishedVersion}`;
}

export function EditorToolbar({ workflow, editor, isReadOnly, hasChanges, problems, busy, actions }) {
  const { path } = useOrganization();
  const { isDirty, canUndo, canRedo, dispatch } = editor;
  const isActive = workflow.status === 'ACTIVE';
  const toggle = workflow.publishedVersion && {
    label: isActive ? 'Deactivate' : 'Activate',
    icon: isActive ? PowerOff : Power,
    onSelect: actions.toggle,
  };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-3 py-2">
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-2">
        <ButtonLink variant="ghost" size="sm" icon={ArrowLeft} href={path(`/workflows/${workflow.id}`)} aria-label="Back to the workflow" className="px-2" />
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate font-semibold">{workflow.name}</h1>
          <p className="truncate text-caption text-ink-subtle">
            {!isReadOnly && <span className={cx(isDirty && 'text-warning')}>{isDirty ? 'Unsaved changes' : 'Saved'} · </span>}
            {versionText(workflow, hasChanges)}
          </p>
        </div>
        <StatusBadge status={workflow.status} className="ml-1" />
      </div>
      {!isReadOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <AddStepMenu
            label="Add a step at the end"
            onAdd={(kind) => dispatch({ type: 'append', kind })}
            trigger={(props) => <IconButton {...props} label="Add step" icon={Plus} variant="secondary" className="lg:hidden" />}
          />
          <div className="flex items-center">
            <IconButton label="Undo" icon={Undo2} disabled={!canUndo} onClick={() => dispatch({ type: 'undo' })} />
            <IconButton label="Redo" icon={Redo2} disabled={!canRedo} onClick={() => dispatch({ type: 'redo' })} />
            <IconButton label="Tidy up" icon={LayoutGrid} onClick={() => dispatch({ type: 'arrange' })} className="max-sm:hidden" />
          </div>
          {problems.length > 0 && (
            <Menu
              label="Problems"
              className="w-80"
              items={problems.map(({ nodeId, title, message }, index) => ({ key: index, label: title, hint: message, onSelect: () => dispatch({ type: 'select', id: nodeId }) }))}
              trigger={(props) => (
                <Button {...props} variant="ghost" icon={TriangleAlert} className="text-warning hover:text-warning">
                  {plural(problems.length, 'problem')}
                </Button>
              )}
            />
          )}
          <Button icon={Play} disabled={busy !== null} onClick={actions.run}>
            Run
          </Button>
          <Button icon={Save} disabled={!isDirty || (busy !== null && busy !== 'save')} isPending={busy === 'save'} onClick={actions.save}>
            Save
          </Button>
          <Button variant="primary" icon={UploadCloud} disabled={!hasChanges || (busy !== null && busy !== 'publish')} isPending={busy === 'publish'} onClick={actions.publish}>
            Publish
          </Button>
          {toggle && <Menu label="More actions" items={[toggle]} trigger={(props) => <IconButton {...props} label="More actions" icon={Ellipsis} variant="secondary" />} />}
        </div>
      )}
    </div>
  );
}
