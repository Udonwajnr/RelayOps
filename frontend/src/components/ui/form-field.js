'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '@/lib/format';

/**
 * Links a label, a control, a hint and an error. `children` is a function that
 * receives the properties for the control.
 */
export function FormField({ label, hint, error, isOptional, action, className, children }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cx('flex flex-col gap-1', className)}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <label htmlFor={id} className="font-medium">
          {label}
          {isOptional && <span className="font-normal text-ink-subtle"> (optional)</span>}
        </label>
        {action}
      </div>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint && (
        <p id={hintId} className="text-caption text-ink-subtle">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export const Input = ({ className, ...props }) => <input className={cx('control', className)} {...props} />;

export const Textarea = ({ className, rows = 3, ...props }) => (
  <textarea rows={rows} className={cx('control h-auto resize-y py-2', className)} {...props} />
);

export const Select = ({ className, children, ...props }) => (
  <select className={cx('control pr-2', className)} {...props}>
    {children}
  </select>
);

/** For passwords and keys. Hidden unless the person asks to see what they typed. */
export function SecretInput({ autoComplete = 'off', className, ...props }) {
  const [isVisible, setIsVisible] = useState(false);
  const Icon = isVisible ? EyeOff : Eye;
  return (
    <div className={cx('relative', className)}>
      <input
        type={isVisible ? 'text' : 'password'}
        autoComplete={autoComplete}
        spellCheck={false}
        className="control pr-10"
        {...props}
      />
      <button
        type="button"
        onClick={() => setIsVisible((value) => !value)}
        aria-label={isVisible ? 'Hide value' : 'Show value'}
        title={isVisible ? 'Hide value' : 'Show value'}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-control text-ink-subtle hover:text-ink"
      >
        <Icon aria-hidden size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}
