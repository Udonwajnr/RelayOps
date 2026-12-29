'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

/**
 * Asks before a link or closing the tab loses changes. Going back in the browser
 * cannot be stopped, but Next.js keeps the page, so going forward shows the
 * changes again.
 */
export function UnsavedChanges({ isDirty, onDiscard }) {
  const router = useRouter();
  const [target, setTarget] = useState(null);
  useEffect(() => {
    if (!isDirty) return undefined;
    const onUnload = (event) => event.preventDefault();
    const onClick = (event) => {
      const link = event.target.closest?.('a[href]');
      const isPlain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
      if (!link || !isPlain || link.target === '_blank' || link.origin !== location.origin) return;
      if (link.pathname === location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      setTarget(link.pathname + link.search);
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [isDirty]);
  return (
    <ConfirmDialog
      isOpen={target !== null}
      onClose={() => setTarget(null)}
      onConfirm={() => {
        onDiscard();
        router.push(target);
      }}
      title="Leave without saving?"
      confirmLabel="Discard changes"
    >
      Your changes to this workflow have not been saved.
    </ConfirmDialog>
  );
}
