'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ellipsis, Plus, Power, PowerOff, Trash2, Webhook } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { Button, IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { CopyField, Time } from '@/components/ui/details';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { FormField, Input, SecretInput, Select } from '@/components/ui/form-field';
import { Menu } from '@/components/ui/menu';
import { Section } from '@/components/ui/page-header';
import { EmptyState, ErrorMessage, Notice } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { toastError } from '@/components/ui/toaster';
import { useOrganization } from '@/features/organizations/organization-context';
import { useApiForm } from '@/hooks/use-api-form';
import { API_ORIGIN } from '@/lib/api-client';
import { createWebhook, deleteWebhook, updateWebhook } from '@/lib/api/webhooks';
import { keys } from '@/lib/query-keys';
import { useWebhooks } from './use-integrations';

/** Layouts from docs/WEBHOOK_ARCHITECTURE.md. */
const PRESETS = {
  custom: {
    label: 'Signature in a header (HMAC)',
    verification: ({ signatureHeader }) => ({ strategy: 'hmac-body', signatureHeader }),
  },
  github: {
    label: 'GitHub',
    verification: () => ({
      strategy: 'hmac-body',
      signatureHeader: 'x-hub-signature-256',
      prefix: 'sha256=',
      eventId: { in: 'header', name: 'x-github-delivery' },
    }),
  },
  paystack: {
    label: 'Paystack',
    verification: () => ({ strategy: 'hmac-body', signatureHeader: 'x-paystack-signature', algorithm: 'sha512' }),
    needsSecret: 'Paystack signs with your secret key. Paste it here.',
  },
  slack: {
    label: 'Slack',
    verification: () => ({
      strategy: 'hmac-timestamped',
      signatureHeader: 'x-slack-signature',
      prefix: 'v0=',
      timestampHeader: 'x-slack-request-timestamp',
      signedPayload: 'v0:{timestamp}:{body}',
      eventId: { in: 'body', name: 'event_id' },
    }),
    needsSecret: 'Paste the signing secret of your Slack app. Slack’s URL verification request is not answered yet.',
  },
};

const schema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(100, 'Use at most 100 characters'),
    preset: z.enum(Object.keys(PRESETS)),
    signatureHeader: z.string().trim().toLowerCase(),
    signingSecret: z.string().refine((value) => !value || value.length >= 16, 'Use at least 16 characters'),
  })
  .refine(({ preset, signatureHeader }) => preset !== 'custom' || /^[a-z0-9-]{1,100}$/.test(signatureHeader), {
    path: ['signatureHeader'],
    message: 'Use letters, digits and "-"',
  })
  .refine(({ preset, signingSecret }) => !PRESETS[preset].needsSecret || signingSecret, {
    path: ['signingSecret'],
    message: 'Enter the secret that the sender uses',
  });

function useWebhookMutation(mutationFn, options) {
  const { id } = useOrganization();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input) => mutationFn(id, input),
    ...options,
    onSettled: () => client.invalidateQueries({ queryKey: keys.webhooks(id) }),
  });
}

function WebhookForm({ integrationId, onCreated, onClose }) {
  const create = useWebhookMutation(createWebhook);
  const form = useApiForm({
    schema,
    defaultValues: { name: '', preset: 'custom', signatureHeader: 'x-signature', signingSecret: '' },
    toField: (field) => (field.startsWith('verification') ? 'signatureHeader' : field),
    onSubmit: async (values) => {
      const webhook = await create.mutateAsync({
        integrationId,
        name: values.name,
        verification: PRESETS[values.preset].verification(values),
        ...(values.signingSecret && { signingSecret: values.signingSecret }),
      });
      onCreated(webhook);
    },
  });
  const preset = form.watch('preset');
  const { needsSecret } = PRESETS[preset];
  return (
    <form onSubmit={form.submit} noValidate autoComplete="off" className="flex flex-col gap-4">
      <FormField label="Name" error={form.errorOf('name')}>
        {(field) => <Input autoFocus placeholder="Order events" {...field} {...form.register('name')} />}
      </FormField>
      <FormField label="Sender" hint="Determines how the signature of each event is checked. Unsigned events are always refused.">
        {(field) => (
          <Select {...field} {...form.register('preset')}>
            {Object.entries(PRESETS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      {preset === 'custom' && (
        <FormField label="Signature header" hint="HMAC-SHA256 of the request body, in hex." error={form.errorOf('signatureHeader')}>
          {(field) => <Input spellCheck={false} className="font-mono" {...field} {...form.register('signatureHeader')} />}
        </FormField>
      )}
      <FormField
        label="Signing secret"
        isOptional={!needsSecret}
        hint={needsSecret ?? 'Leave empty to have one generated.'}
        error={form.errorOf('signingSecret')}
      >
        {(field) => <SecretInput autoComplete="new-password" {...field} {...form.register('signingSecret')} />}
      </FormField>
      <ErrorMessage error={form.formError} />
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" isPending={form.isSubmitting}>
          Create webhook
        </Button>
      </DialogActions>
    </form>
  );
}

function CreatedWebhook({ webhook, onClose }) {
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="warning" title="Copy this now">
        It is shown only once. If you lose it, create another webhook.
      </Notice>
      <CopyField label="Webhook URL" value={`${API_ORIGIN}${webhook.path}`} />
      {webhook.signingSecret && <CopyField label="Signing secret" value={webhook.signingSecret} />}
      <p className="text-ink-muted">Enter these in the service that sends the events. Then choose this webhook as the trigger of a workflow.</p>
      <DialogActions>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </div>
  );
}

/** Used here and in the workflow editor, where a trigger can need a new webhook. */
export function CreateWebhookDialog({ isOpen, onClose, integrationId, onCreated }) {
  const [webhook, setWebhook] = useState(null);
  const close = () => {
    setWebhook(null);
    onClose();
  };
  return (
    <Dialog isOpen={isOpen} onClose={close} title={webhook ? `Webhook “${webhook.name}” created` : 'New webhook'}>
      {webhook ? (
        <CreatedWebhook webhook={webhook} onClose={close} />
      ) : (
        <WebhookForm
          integrationId={integrationId}
          onClose={close}
          onCreated={(created) => {
            setWebhook(created);
            onCreated?.(created);
          }}
        />
      )}
    </Dialog>
  );
}

export function WebhooksSection({ integration }) {
  const webhooks = useWebhooks();
  const [isCreating, setIsCreating] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const toggle = useWebhookMutation((organizationId, { id, enabled }) => updateWebhook(organizationId, id, { enabled: !enabled }), { onError: toastError });
  const remove = useWebhookMutation((organizationId, { id }) => deleteWebhook(organizationId, id));
  const rows = webhooks.data?.filter(({ integrationId }) => integrationId === integration.id) ?? [];

  const columns = [
    { key: 'name', header: 'Name', className: 'max-w-60', render: ({ name }) => <span className="block truncate font-medium">{name}</span> },
    { key: 'status', header: 'Status', render: ({ enabled }) => <StatusBadge status={enabled ? 'ACTIVE' : 'DISABLED'} /> },
    {
      key: 'header',
      header: 'Signature header',
      hideBelow: 'sm',
      render: ({ verification }) => <code className="font-mono text-code">{verification.signatureHeader}</code>,
    },
    { key: 'created', header: 'Created', hideBelow: 'md', render: ({ createdAt }) => <Time value={createdAt} /> },
    {
      key: 'actions',
      header: 'Actions',
      isHeaderHidden: true,
      className: 'w-12',
      render: (webhook) => (
        <Menu
          label={`Actions for ${webhook.name}`}
          items={[
            webhook.enabled
              ? { label: 'Disable', icon: PowerOff, onSelect: () => toggle.mutate(webhook) }
              : { label: 'Enable', icon: Power, onSelect: () => toggle.mutate(webhook) },
            null,
            { label: 'Delete', icon: Trash2, isDanger: true, onSelect: () => setDeleting(webhook) },
          ]}
          trigger={(props) => <IconButton {...props} label={`Actions for ${webhook.name}`} icon={Ellipsis} size="sm" />}
        />
      ),
    },
  ];
  return (
    <Section
      title="Webhooks"
      description="Addresses that receive events from this service and can start workflows."
      action={
        <Button icon={Plus} onClick={() => setIsCreating(true)}>
          New webhook
        </Button>
      }
    >
      <DataTable
        label="Webhooks"
        columns={columns}
        rows={rows}
        isLoading={webhooks.isPending}
        error={webhooks.data ? null : webhooks.error}
        onRetry={webhooks.refetch}
        empty={<EmptyState icon={Webhook} title="No webhooks" className="py-8" />}
      />
      <CreateWebhookDialog isOpen={isCreating} onClose={() => setIsCreating(false)} integrationId={integration.id} />
      <ConfirmDialog
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => remove.mutateAsync(deleting)}
        title={`Delete “${deleting?.name}”?`}
        confirmLabel="Delete webhook"
      >
        Its address stops working and its recorded events are deleted. Workflows that listen to it are no longer triggered.
      </ConfirmDialog>
    </Section>
  );
}
