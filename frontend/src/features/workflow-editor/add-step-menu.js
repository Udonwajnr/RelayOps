'use client';

import { Plus } from 'lucide-react';
import { Menu } from '@/components/ui/menu';
import { STEP_KINDS } from './step-kinds';

export const AddStepMenu = ({ label, onAdd, trigger, align = 'start' }) => (
  <Menu
    label={label}
    align={align}
    className="w-64"
    items={STEP_KINDS.map(({ kind, label: name, hint, icon }) => ({ label: name, hint, icon, onSelect: () => onAdd(kind) }))}
    trigger={trigger}
  />
);

/** The small "+" on connections and open ends. */
export const AddStepButton = ({ label, onAdd, ...props }) => (
  <AddStepMenu
    label={label}
    onAdd={onAdd}
    trigger={(trigger) => (
      <button
        type="button"
        aria-label={label}
        title={label}
        {...trigger}
        {...props}
        className="nodrag nopan pointer-events-auto flex size-6 items-center justify-center rounded-full border border-line-strong bg-surface text-ink-muted transition-colors duration-150 hover:border-accent hover:text-accent"
      >
        <Plus aria-hidden size={14} strokeWidth={2} />
      </button>
    )}
  />
);
