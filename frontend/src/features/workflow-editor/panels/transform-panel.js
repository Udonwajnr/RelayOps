'use client';

import { FormField, Select } from '@/components/ui/form-field';
import { KeyValueEditor } from '@/components/ui/key-value-editor';
import { useEditorContext } from '../editor-context';
import { formToStep, jsonToText, stepToForm } from '../model/step-forms';
import { TemplateInput } from './template-input';
import { usePanel } from './use-field';

/** The same output as the other mode shows it, or null if that cannot show it. */
function switchMode(form, mode) {
  const { step, problems } = formToStep(form);
  if (problems.length > 0) return null;
  if (mode === 'json') return { mode, json: jsonToText(step.output) };
  const { mode: possible, fields } = stepToForm(step);
  return possible === mode ? { mode, fields } : null;
}

export function TransformPanel() {
  const { form, change, errorOf } = usePanel();
  const { isReadOnly } = useEditorContext();
  const other = switchMode(form, form.mode === 'json' ? 'fields' : 'json');
  const error = errorOf('output');
  return (
    <>
      <FormField
        label="Define the output as"
        hint={other ? undefined : form.mode === 'json' ? 'Fields can only show an object whose values are all text.' : 'Correct the fields to switch to JSON.'}
      >
        {(field) => (
          <Select {...field} value={form.mode} disabled={!other} onChange={() => change(other)}>
            <option value="fields">Fields</option>
            <option value="json">JSON</option>
          </Select>
        )}
      </FormField>
      {form.mode === 'fields' ? (
        <div className="flex flex-col gap-1">
          <KeyValueEditor
            label="Output fields"
            keyLabel="Field"
            addLabel="Add field"
            rows={form.fields}
            isReadOnly={isReadOnly}
            onChange={(fields) => change({ fields })}
            renderValue={(props) => <TemplateInput {...props} />}
          />
          {error && <p className="text-caption text-danger">{error}</p>}
          <p className="text-caption text-ink-subtle">A value that is a single reference keeps its type, such as a number or a list.</p>
        </div>
      ) : (
        <FormField label="Output" error={error} hint="References go inside quotes. A single reference needs none.">
          {(field) => <TemplateInput isMultiline rows={12} {...field} value={form.json} onChange={(json) => change({ json })} />}
        </FormField>
      )}
    </>
  );
}
