'use client';

import { CircleCheck, CircleX, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { IconButton } from './button';

/** For results that are not visible where the action was started. */
const NONE = [];
let toasts = NONE;
let nextId = 1;
const subscribers = new Set();
const update = (next) => {
  toasts = next;
  for (const notify of subscribers) notify();
};
const dismiss = (id) => update(toasts.filter((item) => item.id !== id));

export function toast(message, { isError = false } = {}) {
  const id = nextId++;
  update([...toasts.slice(-2), { id, message, isError }]);
  setTimeout(() => dismiss(id), isError ? 10_000 : 5000);
}
export const toastError = (err) => toast(err.message, { isError: true });

const subscribe = (notify) => {
  subscribers.add(notify);
  return () => subscribers.delete(notify);
};

export function Toaster() {
  const shown = useSyncExternalStore(subscribe, () => toasts, () => NONE);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex flex-col items-end gap-2">
      {shown.map(({ id, message, isError }) => {
        const Icon = isError ? CircleX : CircleCheck;
        return (
          <div key={id} className="pointer-events-auto flex max-w-sm items-center gap-3 rounded-overlay border border-line bg-surface py-1 pr-1 pl-3 shadow-overlay">
            <Icon aria-hidden size={16} strokeWidth={1.75} className={isError ? 'shrink-0 text-danger' : 'shrink-0 text-success'} />
            <p className="min-w-0 py-1 break-words">{message}</p>
            <IconButton label="Dismiss" icon={X} size="sm" onClick={() => dismiss(id)} />
          </div>
        );
      })}
    </div>
  );
}
