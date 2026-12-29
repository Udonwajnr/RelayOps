'use client';

import Link from 'next/link';
import { FormField, Input, Select } from '@/components/ui/form-field';
import { KeyValueEditor } from '@/components/ui/key-value-editor';
import { credentialProblem } from '@/features/integrations/use-integrations';
import { useOrganization } from '@/features/organizations/organization-context';
import { useEditorContext } from '../editor-context';
import { TemplateInput } from './template-input';
import { usePanel } from './use-field';

const FieldError = ({ children }) => (children ? <p className="text-caption text-danger">{children}</p> : null);

function IntegrationField() {
  const { form, bind, errorOf } = usePanel();
  const { integrations } = useEditorContext();
  const { path } = useOrganization();
  const chosen = integrations?.find(({ id }) => id === form.integrationId);
  const isMissing = form.integrationId && integrations && !chosen;
  const warning = chosen && (chosen.enabled ? credentialProblem(chosen) : 'This integration is disabled, so requests are refused');
  return (
    <div className="flex flex-col gap-1">
      <FormField
        label="Integration"
        error={errorOf('integrationId') ?? (isMissing ? 'This integration no longer exists' : undefined)}
        hint="It provides the address and the credentials."
      >
        {(field) => (
          <Select {...field} {...bind('integrationId')}>
            <option value="">Choose an integration</option>
            {isMissing && <option value={form.integrationId}>{form.integrationId}</option>}
            {integrations?.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      {warning && <p className="text-caption text-warning">{warning}.</p>}
      {integrations?.length === 0 && (
        <p className="text-caption text-ink-muted">
          There are none yet.{' '}
          <Link href={path('/integrations/new')} className="text-accent underline">
            Add an integration
          </Link>
        </p>
      )}
    </div>
  );
}

export function HttpPanel() {
  const { form, change, bind, errorOf } = usePanel();
  const { integrations, isReadOnly } = useEditorContext();
  const baseUrl = integrations?.find(({ id }) => id === form.integrationId)?.config.baseUrl;
  const isGet = form.method === 'GET';
  const rows = (name, label, addLabel) => (
    <div className="flex flex-col gap-1">
      <KeyValueEditor
        label={label}
        addLabel={addLabel}
        rows={form[name]}
        isReadOnly={isReadOnly}
        onChange={(value) => change({ [name]: value })}
        renderValue={(props) => <TemplateInput {...props} />}
      />
      <FieldError>{errorOf(`request.${name}`)}</FieldError>
    </div>
  );
  return (
    <>
      <IntegrationField />
      <div className="flex gap-2">
        <FormField label="Method" className="w-28 shrink-0">
          {(field) => (
            <Select {...field} {...bind('method')}>
              {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((method) => (
                <option key={method}>{method}</option>
              ))}
            </Select>
          )}
        </FormField>
        <FormField label="Endpoint" className="min-w-0 flex-1" error={errorOf('request.path')}>
          {(field) => <TemplateInput {...field} value={form.path} onChange={(path) => change({ path })} />}
        </FormField>
      </div>
      {baseUrl && (
        <p className="-mt-2 font-mono text-caption break-all text-ink-subtle">
          {baseUrl.replace(/\/$/, '')}
          {form.path}
        </p>
      )}
      {rows('query', 'Query parameters', 'Add parameter')}
      {rows('headers', 'Headers', 'Add header')}
      {!isGet && (
        <FormField
          label="Body"
          isOptional
          error={errorOf('request.body')}
          hint={'JSON. References go inside quotes: { "email": "{{trigger.body.email}}" }'}
        >
          {(field) => <TemplateInput isMultiline rows={7} {...field} value={form.body} onChange={(body) => change({ body })} />}
        </FormField>
      )}
      <FormField label="Timeout in seconds" error={errorOf('timeoutSeconds')}>
        {(field) => <Input inputMode="numeric" {...field} {...bind('timeoutSeconds')} />}
      </FormField>
      {isGet ? (
        <div className="flex gap-2">
          <FormField label="Attempts" className="min-w-0 flex-1" error={errorOf('retry.maxAttempts')}>
            {(field) => (
              <Select {...field} {...bind('maxAttempts')}>
                {[1, 2, 3, 4, 5].map((count) => (
                  <option key={count} value={count}>
                    {count === 1 ? '1, no retry' : count}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          {form.maxAttempts !== '1' && (
            <FormField label="Seconds between" className="min-w-0 flex-1" error={errorOf('retry.delaySeconds')}>
              {(field) => <Input inputMode="numeric" {...field} {...bind('delaySeconds')} />}
            </FormField>
          )}
        </div>
      ) : (
        <p className="text-caption text-ink-subtle">Only GET is retried: repeating another method could repeat its effect.</p>
      )}
    </>
  );
}
