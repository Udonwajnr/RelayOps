'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { cx } from '@/lib/format';
import { IconButton } from './button';

/**
 * A native modal dialog, so the browser contains focus, handles Escape and
 * returns focus. The content is only rendered while open, so it starts fresh.
 */
export function Dialog({ isOpen, onClose, title, description, size = 'form', children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (isOpen && !ref.current.open) ref.current.showModal();
    if (!isOpen && ref.current.open) ref.current.close();
  }, [isOpen]);
  // Pages are hidden rather than unmounted when someone navigates.
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={(event) => event.target === ref.current && onClose()}
      onCancel={(event) => {
        if (event.target !== ref.current) return;
        event.preventDefault();
        onClose();
      }}
      className={cx(
        'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-overlay border border-line bg-surface p-0 text-ink shadow-overlay',
        size === 'confirm' ? 'max-w-[400px]' : 'max-w-[560px]',
      )}
    >
      {isOpen && (
        <div className="flex flex-col gap-4 p-4 md:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id={titleId} className="text-heading font-semibold break-words">
                {title}
              </h2>
              {description && <p className="text-ink-muted">{description}</p>}
            </div>
            <IconButton label="Close" icon={X} size="sm" onClick={onClose} className="-mt-1 -mr-1" />
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export const DialogActions = ({ children }) => (
  <div className="flex flex-wrap justify-end gap-2 pt-2">{children}</div>
);
