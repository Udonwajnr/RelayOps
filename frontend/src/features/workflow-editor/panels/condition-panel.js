'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button, IconButton } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form-field';
import { useEditorContext } from '../editor-context';
import { emptyRule, OPERATORS, UNARY } from '../model/step-forms';
import { TemplateInput } from './template-input';
import { usePanel } from './use-field';

const TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'True/false' },
  { value: 'json', label: 'JSON' },
];
/** What the text becomes when its type changes. */
const convert = (type, value) => {
  if (type === 'boolean') return value === 'true' ? 'true' : 'false';
  return type === 'number' && !Number.isFinite(Number(value)) ? '' : value;
};

function Operand({ label, operand: { type, value }, onChange, error }) {
  const set = (text) => onChange({ type, value: text });
  return (
    <FormField label={label} error={error}>
      {(field) => (
        <div className="flex gap-2">
          <Select aria-label={`${label}, type`} value={type} onChange={(event) => onChange({ type: event.target.value, value: convert(event.target.value, value) })} className="w-28 shrink-0">
            {TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <div className="min-w-0 flex-1">
            {type === 'text' && <TemplateInput {...field} value={value} onChange={set} />}
            {type === 'boolean' && (
              <Select {...field} value={value} onChange={(event) => set(event.target.value)}>
                <option value="true">true</option>
                <option value="false">false</option>
              </Select>
            )}
            {(type === 'number' || type === 'json') && (
              <Input {...field} inputMode={type === 'number' ? 'decimal' : undefined} spellCheck={false} className="font-mono" value={value} onChange={(event) => set(event.target.value)} />
            )}
          </div>
        </div>
      )}
    </FormField>
  );
}

export function ConditionPanel() {
  const { form, change, bind, errorOf } = usePanel();
  const { isReadOnly } = useEditorContext();
  const { rules } = form;
  const update = (index, part) => change({ rules: rules.map((rule, at) => (at === index ? { ...rule, ...part } : rule)) });
  return (
    <>
      <FormField label="Take the true branch if" hint="Values are not converted: the number 5 does not equal the text 5." error={rules.length === 0 ? errorOf('rules') : undefined}>
        {(field) => (
          <Select {...field} {...bind('match')}>
            <option value="all">all rules apply</option>
            <option value="any">any rule applies</option>
          </Select>
        )}
      </FormField>
      <ol className="flex flex-col gap-3">
        {rules.map(({ left, operator, right }, index) => (
          <li key={index} className="flex flex-col gap-3 rounded-card border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">Rule {index + 1}</span>
              {!isReadOnly && rules.length > 1 && (
                <IconButton label={`Remove rule ${index + 1}`} icon={Trash2} size="sm" onClick={() => change({ rules: rules.filter((_, at) => at !== index) })} />
              )}
            </div>
            <Operand label="Value" operand={left} onChange={(value) => update(index, { left: value })} error={errorOf(`rules.${index}.left`)} />
            <FormField label="Operator">
              {(field) => (
                <Select {...field} value={operator} onChange={(event) => update(index, { operator: event.target.value })}>
                  {OPERATORS.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
            {!UNARY.has(operator) && (
              <Operand label="Compare with" operand={right} onChange={(value) => update(index, { right: value })} error={errorOf(`rules.${index}.right`)} />
            )}
          </li>
        ))}
      </ol>
      {!isReadOnly && rules.length < 20 && (
        <div>
          <Button size="sm" icon={Plus} onClick={() => change({ rules: [...rules, emptyRule()] })}>
            Add rule
          </Button>
        </div>
      )}
    </>
  );
}
