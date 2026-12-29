'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form-field';
import { Menu } from '@/components/ui/menu';
import { CreateWebhookDialog } from '@/features/integrations/webhooks-section';
import { useEditorContext } from '../editor-context';
import { TRIGGERS } from '../step-kinds';
import { DurationFields } from './duration-fields';
import { usePanel } from './use-field';

const PRESETS = [
  { value: '* * * * *', label: 'Every minute' },
  { value: '*/5 * * * *', label: 'Every 5 minutes' },
  { value: '*/15 * * * *', label: 'Every 15 minutes' },
  { value: '0 * * * *', label: 'Every hour' },
  { value: '0 9 * * *', label: 'Every day at 09:00' },
  { value: '0 9 * * 1-5', label: 'Monday to Friday at 09:00' },
  { value: '0 9 * * 1', label: 'Every Monday at 09:00' },
  { value: '0 9 1 * *', label: 'On the first of each month at 09:00' },
];

function WebhookFields() {
  const { form, bind, change, errorOf } = usePanel();
  const { webhooks, integrations, isReadOnly } = useEditorContext();
  const [integrationId, setIntegrationId] = useState(null);
  const isMissing = form.webhookId && webhooks && !webhooks.some(({ id }) => id === form.webhookId);
  return (
    <>
      <FormField
        label="Webhook"
        error={errorOf('webhookId') ?? (isMissing ? 'This webhook no longer exists' : undefined)}
        hint="The event is available as {{trigger.body}}."
      >
        {(field) => (
          <Select {...field} {...bind('webhookId')}>
            <option value="">Choose a webhook</option>
            {(isMissing || (form.webhookId && !webhooks)) && <option value={form.webhookId}>{form.webhookId}</option>}
            {webhooks?.map(({ id, name, enabled }) => (
              <option key={id} value={id}>
                {name}
                {enabled ? '' : ' (disabled)'}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      {!isReadOnly &&
        (integrations?.length > 0 ? (
          <div>
            <Menu
              label="Integration of the new webhook"
              align="start"
              items={integrations.map(({ id, name }) => ({ key: id, label: name, onSelect: () => setIntegrationId(id) }))}
              trigger={(props) => (
                <Button {...props} size="sm" icon={Plus}>
                  New webhook for…
                </Button>
              )}
            />
          </div>
        ) : (
          <p className="text-ink-muted">Webhooks belong to an integration. Add an integration first.</p>
        ))}
      <CreateWebhookDialog
        isOpen={integrationId !== null}
        integrationId={integrationId}
        onClose={() => setIntegrationId(null)}
        onCreated={({ id }) => change({ webhookId: id })}
      />
    </>
  );
}

function ScheduleFields() {
  const { form, bind, change, errorOf } = usePanel();
  const [timezones] = useState(() => ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? []).filter((zone) => zone !== 'UTC')]);
  const isPreset = PRESETS.some(({ value }) => value === form.pattern);
  return (
    <>
      <FormField label="Repeat">
        {(field) => (
          <Select {...field} value={isPreset ? form.pattern : ''} onChange={(event) => event.target.value && change({ pattern: event.target.value })}>
            {PRESETS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
            <option value="">Custom</option>
          </Select>
        )}
      </FormField>
      <FormField label="Cron pattern" error={errorOf('pattern')} hint="Minute, hour, day of month, month, day of week. A * means every: * * * * * runs every minute, but 1 * * * * runs once an hour, at minute 1.">
        {(field) => <Input spellCheck={false} className="font-mono" {...field} {...bind('pattern')} />}
      </FormField>
      <FormField label="Time zone" error={errorOf('timezone')}>
        {(field) => (
          <>
            <Input spellCheck={false} list={`${field.id}-zones`} {...field} {...bind('timezone')} />
            <datalist id={`${field.id}-zones`}>
              {timezones.map((zone) => (
                <option key={zone} value={zone} />
              ))}
            </datalist>
          </>
        )}
      </FormField>
    </>
  );
}

export function TriggerPanel() {
  const { form, change, bind, errorOf } = usePanel();
  return (
    <>
      <FormField label="Start this workflow" error={errorOf('steps')}>
        {(field) => (
          <Select {...field} {...bind('type')}>
            {Object.entries(TRIGGERS).map(([value, { label, hint }]) => (
              <option key={value} value={value}>
                {label}: {hint.toLowerCase()}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      {form.type === 'webhook' && <WebhookFields />}
      {form.type === 'schedule' && <ScheduleFields />}
      {form.type === 'manual' && <p className="text-ink-muted">Input given at the start is available as {'{{trigger.body}}'}.</p>}
      <DurationFields
        label="Time limit of an execution"
        hint="Including delays and retries. The execution fails when it takes longer."
        value={form.limit}
        onChange={(limit) => change({ limit })}
        error={errorOf('maxDurationSeconds')}
      />
    </>
  );
}
