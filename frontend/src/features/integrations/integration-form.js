'use client';

import { Controller } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form-field';
import { KeyValueEditor } from '@/components/ui/key-value-editor';
import { ErrorMessage, Notice } from '@/components/ui/states';
import { useApiForm } from '@/hooks/use-api-form';

/** Limits follow the connector's configSchema from the API, which has the last word. */
const schemaFor = (properties) =>
  z.object({
    name: z.string().trim().min(1, 'Enter a name').max(100, 'Use at most 100 characters'),
    baseUrl: properties.baseUrl
      ? z
          .url('Enter a complete address, such as https://api.example.com')
          .refine((url) => url.startsWith('https://'), 'Use an address that starts with https://')
          .refine((url) => !/[?#]/.test(url), 'Must not contain "?" or "#"')
      : z.string(),
    testPath: properties.testPath ? z.string().startsWith('/', 'Must start with "/"') : z.string(),
    headers: z
      .array(z.object({ key: z.string().trim(), value: z.string() }))
      .refine((rows) => rows.every(({ key, value }) => key || !value), 'Every header needs a name')
      .refine((rows) => {
        const names = rows.map(({ key }) => key.toLowerCase()).filter(Boolean);
        return new Set(names).size === names.length;
      }, 'Each header can be set once'),
    timeoutSeconds: z.coerce.number('Enter a number').min(0.5, 'At least 0.5').max(30, 'At most 30'),
    maxAttempts: z.coerce.number(),
  });

const toValues = ({ name = '', config = {} } = {}) => ({
  name,
  baseUrl: config.baseUrl ?? '',
  testPath: config.testPath ?? '/',
  headers: Object.entries(config.headers ?? {}).map(([key, value]) => ({ key, value })),
  timeoutSeconds: (config.timeoutMs ?? 10_000) / 1000,
  maxAttempts: String(config.retry?.maxAttempts ?? 1),
});

/** Settings that this form does not show are passed on unchanged. */
export function toConfig(values, properties, current = {}) {
  return {
    ...current,
    ...(properties.baseUrl && { baseUrl: values.baseUrl }),
    ...(properties.testPath && { testPath: values.testPath }),
    headers: Object.fromEntries(values.headers.filter(({ key }) => key).map(({ key, value }) => [key, value])),
    timeoutMs: Math.round(values.timeoutSeconds * 1000),
    retry: { ...current.retry, maxAttempts: Number(values.maxAttempts) },
  };
}

const API_FIELDS = { timeoutMs: 'timeoutSeconds', retry: 'maxAttempts' };
const toField = (field) => {
  const [root, name] = field.split('.');
  return root === 'config' ? (API_FIELDS[name] ?? name) : root;
};

const originOf = (url) => URL.parse(url)?.origin;

/** Creates or edits. `onSubmit` receives { name, config } for the API. */
export function IntegrationForm({ connector, integration, onSubmit, submitLabel, onCancel }) {
  const properties = connector.configSchema.properties ?? {};
  const form = useApiForm({
    schema: schemaFor(properties),
    defaultValues: toValues(integration),
    toField,
    onSubmit: async (values, { reset }) => {
      const config = toConfig(values, properties, integration?.config);
      const saved = await onSubmit({ name: values.name, config });
      if (saved) reset(toValues(saved));
    },
  });
  const losesCredentials =
    integration?.credentials.configured &&
    originOf(form.watch('baseUrl')) !== originOf(integration.config.baseUrl);

  return (
    <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
      <FormField label="Name" error={form.errorOf('name')}>
        {(field) => <Input placeholder={connector.name} {...field} {...form.register('name')} />}
      </FormField>
      {properties.baseUrl && (
        <FormField label="Base URL" hint="Requests stay under this address. Public https:// addresses only." error={form.errorOf('baseUrl')}>
          {(field) => <Input type="url" spellCheck={false} placeholder="https://api.example.com/v1" className="font-mono" {...field} {...form.register('baseUrl')} />}
        </FormField>
      )}
      {losesCredentials && properties.baseUrl && (
        <Notice tone="warning">A different address removes the stored credentials, so that they are not sent elsewhere. You will have to enter them again.</Notice>
      )}
      {properties.testPath && (
        <FormField label="Test path" hint="Used by “Test connection”. Choose one that a GET request can read without side effects." error={form.errorOf('testPath')}>
          {(field) => <Input spellCheck={false} className="font-mono" {...field} {...form.register('testPath')} />}
        </FormField>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Timeout in seconds" hint="Per attempt" error={form.errorOf('timeoutSeconds')}>
          {(field) => <Input type="number" min="0.5" max="30" step="0.5" {...field} {...form.register('timeoutSeconds')} />}
        </FormField>
        <FormField label="Attempts" hint="For direct GET requests. Workflow steps have their own setting." error={form.errorOf('maxAttempts')}>
          {(field) => (
            <Select {...field} {...form.register('maxAttempts')}>
              <option value="1">1, no retries</option>
              <option value="2">2</option>
              <option value="3">3</option>
              <option value="4">4</option>
            </Select>
          )}
        </FormField>
      </div>
      <div className="flex flex-col gap-1">
        <Controller
          name="headers"
          control={form.control}
          render={({ field }) => <KeyValueEditor label="Headers" rows={field.value} onChange={field.onChange} addLabel="Add header" />}
        />
        <p className="text-caption text-ink-subtle">Sent with every request, and visible to all members. Keys and tokens belong in the credentials.</p>
        {form.errorOf('headers') && <p className="text-caption text-danger">{form.errorOf('headers')}</p>}
      </div>
      <ErrorMessage error={form.formError} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" isPending={form.isSubmitting} disabled={Boolean(integration) && !form.formState.isDirty}>
          {submitLabel}
        </Button>
        {onCancel && <Button onClick={onCancel}>Back</Button>}
      </div>
    </form>
  );
}
