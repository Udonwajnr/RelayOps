'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button, IconButton } from './button';
import { Input } from './form-field';

/**
 * Edits a list of { key, value }. A list rather than an object, so that a row can
 * be incomplete while someone types. `renderValue` replaces the plain value input.
 */
export function KeyValueEditor({ label, rows, onChange, keyLabel = 'Name', valueLabel = 'Value', addLabel = 'Add', isReadOnly, renderValue }) {
  const update = (index, change) => onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  return (
    <fieldset disabled={isReadOnly} className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 font-medium">{label}</legend>
      {rows.map((row, index) => {
        const valueProps = {
          'aria-label': `${valueLabel} ${index + 1}`,
          placeholder: valueLabel,
          value: row.value,
          onChange: (value) => update(index, { value }),
        };
        return (
          <div key={index} className="flex items-start gap-1">
            <Input
              aria-label={`${keyLabel} ${index + 1}`}
              placeholder={keyLabel}
              spellCheck={false}
              value={row.key}
              onChange={(event) => update(index, { key: event.target.value })}
              className="min-w-0 flex-[2] font-mono"
            />
            <div className="min-w-0 flex-[3]">
              {renderValue ? renderValue(valueProps) : <Input {...valueProps} onChange={(event) => valueProps.onChange(event.target.value)} spellCheck={false} className="font-mono" />}
            </div>
            {!isReadOnly && <IconButton label={`Remove row ${index + 1}`} icon={Trash2} onClick={() => onChange(rows.filter((_, at) => at !== index))} />}
          </div>
        );
      })}
      {!isReadOnly && (
        <div>
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange([...rows, { key: '', value: '' }])}>
            {addLabel}
          </Button>
        </div>
      )}
      {isReadOnly && rows.length === 0 && <p className="text-ink-subtle">None</p>}
    </fieldset>
  );
}
