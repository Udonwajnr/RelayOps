'use client';

import { Search } from 'lucide-react';
import { useId } from 'react';
import { cx } from '@/lib/format';
import { Select } from './form-field';

export function SearchInput({ label, value, onChange, className, placeholder = label }) {
  return (
    <div className={cx('relative', className)}>
      <Search aria-hidden size={16} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-subtle" />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="control pl-9"
      />
    </div>
  );
}

/** options: { value, label }. The label is part of the control, to save space. */
export function FilterDropdown({ label, value, onChange, options, className }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </div>
  );
}
