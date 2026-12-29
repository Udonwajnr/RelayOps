'use client';

import { useState } from 'react';
import { Button } from './button';
import { Dialog, DialogActions } from './dialog';
import { ErrorMessage } from './states';

/** `onConfirm` may return a promise. A failure is shown here, and the dialog stays open. */
export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  children,
  confirmLabel,
  isDestructive = true,
}) {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState(null);
  const close = () => {
    setError(null);
    onClose();
  };
  const confirm = async () => {
    setIsPending(true);
    setError(null);
    try {
      await onConfirm();
      close();
    } catch (err) {
      setError(err);
    } finally {
      setIsPending(false);
    }
  };
  return (
    <Dialog isOpen={isOpen} onClose={close} title={title} size="confirm">
      <div className="text-ink-muted">{children}</div>
      <ErrorMessage error={error} />
      <DialogActions>
        <Button autoFocus onClick={close}>
          Cancel
        </Button>
        <Button variant={isDestructive ? 'danger' : 'primary'} isPending={isPending} onClick={confirm}>
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
