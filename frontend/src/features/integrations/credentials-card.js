'use client';

import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Facts, Time } from '@/components/ui/details';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { FormField, Input, SecretInput, Select } from '@/components/ui/form-field';
import { Card, Section } from '@/components/ui/page-header';
import { ErrorMessage, Notice } from '@/components/ui/states';
import { toast } from '@/components/ui/toaster';
import { useApiForm } from '@/hooks/use-api-form';
import { revokeCredentials, setCredentials } from '@/lib/api/integrations';
import { AUTH_LABELS } from './create-integration';
import { credentialProblem, useIntegrationMutation } from './use-integrations';

const EMPTY = {
  in: 'header', name: '', value: '', token: '', username: '', password: '',
  accessToken: '', refreshToken: '', clientId: '', clientSecret: '', expiresAt: '',
};
const secret = (label) =>
  z.string().min(1, `Enter the ${label}`).regex(/^[\x21-\x7e]*$/, 'Must not contain spaces or special characters');

const SCHEMAS = {
  NONE: z.object({ type: z.literal('NONE') }),
  API_KEY: z.object({
    type: z.literal('API_KEY'),
    in: z.enum(['header', 'query']),
    name: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'Use letters, digits, "-" and "_"'),
    value: secret('key'),
  }),
  BEARER: z.object({ type: z.literal('BEARER'), token: secret('token') }),
  BASIC: z.object({
    type: z.literal('BASIC'),
    username: z.string().min(1, 'Enter the username').regex(/^[^:]*$/, 'Must not contain a colon'),
    password: z.string(),
  }),
  OAUTH2: z.object({
    type: z.literal('OAUTH2'),
    accessToken: secret('access token'),
    refreshToken: z.string(),
    clientId: z.string(),
    clientSecret: z.string(),
    expiresAt: z.string(),
  }),
};
const schema = z.discriminatedUnion('type', Object.values(SCHEMAS));

/** Leaves out optional fields that are empty, which the API would refuse. */
export function toCredentials(values) {
  if (values.type !== 'OAUTH2') return values;
  const { expiresAt, ...rest } = values;
  return {
    ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== '')),
    ...(expiresAt && { expiresAt: new Date(expiresAt).toISOString() }),
  };
}

function CredentialsForm({ connector, integration, onClose }) {
  const save = useIntegrationMutation(integration.id, setCredentials);
  const types = connector.authTypes;
  const current = integration.credentials.type;
  const initial = current !== 'NONE' && types.includes(current) ? current : (types.find((type) => type !== 'NONE') ?? 'NONE');
  const form = useApiForm({
    schema,
    defaultValues: { type: initial, ...EMPTY },
    onSubmit: async (values) => {
      await save.mutateAsync(toCredentials(values));
      toast('Credentials saved. Test the connection to check them.');
      onClose();
    },
  });
  const type = form.watch('type');
  const secretField = (name, label, props = {}) => (
    <FormField key={name} label={label} error={form.errorOf(name)} {...props}>
      {(field) => <SecretInput autoComplete="new-password" {...field} {...form.register(name)} />}
    </FormField>
  );
  const textField = (name, label, props = {}) => (
    <FormField key={name} label={label} error={form.errorOf(name)} {...props}>
      {(field) => <Input autoComplete="off" spellCheck={false} {...field} {...form.register(name)} />}
    </FormField>
  );

  return (
    <form onSubmit={form.submit} noValidate autoComplete="off" className="flex flex-col gap-4">
      <FormField label="Type">
        {(field) => (
          <Select {...field} {...form.register('type')}>
            {types.map((value) => (
              <option key={value} value={value}>
                {AUTH_LABELS[value] ?? value}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      {type === 'API_KEY' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Send as">
              {(field) => (
                <Select {...field} {...form.register('in')}>
                  <option value="header">Header</option>
                  <option value="query">Query parameter</option>
                </Select>
              )}
            </FormField>
            {textField('name', 'Name', { hint: 'For example X-Api-Key' })}
          </div>
          {secretField('value', 'Key')}
        </>
      )}
      {type === 'BEARER' && secretField('token', 'Token')}
      {type === 'BASIC' && (
        <>
          {textField('username', 'Username')}
          {secretField('password', 'Password')}
        </>
      )}
      {type === 'OAUTH2' && (
        <>
          <Notice>RelayOps does not renew this token. Once it expires, requests are refused until you enter a new one.</Notice>
          {secretField('accessToken', 'Access token')}
          <FormField label="Expires" isOptional error={form.errorOf('expiresAt')}>
            {(field) => <Input type="datetime-local" {...field} {...form.register('expiresAt')} />}
          </FormField>
          {secretField('refreshToken', 'Refresh token', { isOptional: true })}
          {textField('clientId', 'Client ID', { isOptional: true })}
          {secretField('clientSecret', 'Client secret', { isOptional: true })}
        </>
      )}
      {type === 'NONE' && <p className="text-ink-muted">Requests are sent without credentials. Stored ones are deleted.</p>}
      <ErrorMessage error={form.formError} />
      <p className="text-caption text-ink-subtle">Stored encrypted. Nobody can read them here afterwards, only replace them.</p>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" isPending={form.isSubmitting}>
          Save credentials
        </Button>
      </DialogActions>
    </form>
  );
}

export function CredentialsCard({ connector, integration, canManage }) {
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const revoke = useIntegrationMutation(integration.id, revokeCredentials);
  const { type, configured, updatedAt, expiresAt } = integration.credentials;
  const problem = credentialProblem(integration);
  const isUnsupported = connector.authTypes.every((value) => value === 'NONE');

  return (
    <Section title="Credentials">
      <Card className="flex flex-col gap-4">
        {isUnsupported ? (
          <p className="text-ink-muted">This service needs no credentials.</p>
        ) : (
          <>
            {problem && <Notice tone="warning">{problem}.</Notice>}
            <Facts
              items={[
                ['Type', AUTH_LABELS[type] ?? type],
                ['Stored value', type === 'NONE' ? 'Not needed' : configured ? 'Saved, hidden' : 'Missing'],
                ...(configured ? [['Saved', <Time key="saved" value={updatedAt} />]] : []),
                ...(expiresAt ? [['Expires', <Time key="expires" value={expiresAt} />]] : []),
              ]}
            />
            {canManage && (
              <div className="flex gap-2">
                <Button icon={KeyRound} onClick={() => setDialog('edit')}>
                  {configured ? 'Replace credentials' : 'Set credentials'}
                </Button>
                {configured && (
                  <Button variant="ghost" onClick={() => setDialog('revoke')}>
                    Delete credentials
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </Card>
      <Dialog isOpen={dialog === 'edit'} onClose={close} title={`Credentials for ${integration.name}`}>
        <CredentialsForm connector={connector} integration={integration} onClose={close} />
      </Dialog>
      <ConfirmDialog
        isOpen={dialog === 'revoke'}
        onClose={close}
        onConfirm={() => revoke.mutateAsync()}
        title="Delete the stored credentials?"
        confirmLabel="Delete credentials"
      >
        Requests through this integration are refused until new credentials are set, and workflow steps that use it fail.
      </ConfirmDialog>
    </Section>
  );
}
