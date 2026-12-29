'use client';

import { Braces } from 'lucide-react';
import { useRef } from 'react';
import { IconButton } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-field';
import { Menu } from '@/components/ui/menu';
import { useReferences } from './use-field';

/** Text that can contain {{references}}, with a menu to insert them. `onChange` receives the text. */
export function TemplateInput({ value, onChange, isMultiline = false, className = '', ...props }) {
  const ref = useRef(null);
  const references = useReferences();
  const Control = isMultiline ? Textarea : Input;

  function insert(path) {
    const { selectionStart: start, selectionEnd: end } = ref.current;
    const text = `{{${path}}}`;
    onChange(value.slice(0, start) + text + value.slice(end));
    requestAnimationFrame(() => {
      // Before the braces, so that a field name can be typed right away.
      const caret = start + text.length - 2;
      ref.current?.focus();
      ref.current?.setSelectionRange(caret, caret);
    });
  }
  return (
    <div className="relative min-w-0">
      <Control
        ref={ref}
        spellCheck={false}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`pr-9 font-mono ${className}`}
        {...props}
      />
      {references && (
        <span className="absolute top-0.5 right-0.5">
          <Menu
            label="Insert data"
            className="w-72"
            items={references.map(({ path, hint }) => ({ label: path, hint, onSelect: () => insert(path) }))}
            trigger={(trigger) => <IconButton {...trigger} label="Insert data" icon={Braces} size="sm" />}
          />
        </span>
      )}
    </div>
  );
}
