'use client';

import { STEP_KINDS } from './step-kinds';

export const DRAG_TYPE = 'application/x-relayops-step';

/** Click adds a step at the end. Dragging puts it on a connection, or anywhere. */
export function NodePalette({ onAdd }) {
  return (
    <aside aria-label="Steps" className="hidden w-56 shrink-0 flex-col gap-3 overflow-y-auto border-r border-line bg-surface p-3 lg:flex">
      <div className="flex flex-col gap-0.5">
        <h2 className="font-semibold">Steps</h2>
        <p className="text-caption text-ink-subtle">Click to add at the end, or drag onto a connection.</p>
      </div>
      <ul className="flex flex-col gap-2">
        {STEP_KINDS.map(({ kind, label, hint, icon: Icon }) => (
          <li key={kind}>
            <button
              type="button"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(DRAG_TYPE, kind);
                event.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => onAdd(kind)}
              className="flex w-full cursor-grab items-start gap-2 rounded-control border border-line px-2 py-2 text-left hover:border-line-strong hover:bg-sunken/60 active:cursor-grabbing"
            >
              <Icon aria-hidden size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-muted" />
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{label}</span>
                <span className="text-caption text-ink-subtle">{hint}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
