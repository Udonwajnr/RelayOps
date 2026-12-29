'use client';

import { useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { CopyField } from '@/components/ui/details';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { FormField, Input, Select } from '@/components/ui/form-field';
import { ErrorMessage, Notice } from '@/components/ui/states';
import { useApiForm } from '@/hooks/use-api-form';
import { createInvitation } from '@/lib/api/organizations';
import { formatDateTime } from '@/lib/format';
import { ROLES } from '@/lib/permissions';
import { useTeamMutation } from './use-team';

const schema = z.object({ email: z.email('Enter an email address'), role: z.enum(['ADMIN', 'MEMBER']) });

/** RelayOps sends no email, and the API returns the link only now. */
export function InvitationLink({ invitation, onClose }) {
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="warning" title="Send this link yourself">
        RelayOps does not send emails. The link is shown only once, and whoever has it can use it with the address{' '}
        <span className="break-all">{invitation.email}</span>.
      </Notice>
      <CopyField label="Invitation link" value={invitation.url} />
      <p className="text-ink-muted">Valid until {formatDateTime(invitation.expiresAt)}. It works once.</p>
      <DialogActions>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </div>
  );
}

function InviteForm({ onInvited, onClose }) {
  const invite = useTeamMutation(createInvitation);
  const form = useApiForm({
    schema,
    defaultValues: { email: '', role: 'MEMBER' },
    onSubmit: async (values) => onInvited(await invite.mutateAsync(values)),
  });
  const role = ROLES.find(({ value }) => value === form.watch('role'));
  return (
    <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
      <FormField label="Email" hint="Inviting the same address again replaces the earlier link." error={form.errorOf('email')}>
        {(field) => <Input autoFocus type="email" autoComplete="off" {...field} {...form.register('email')} />}
      </FormField>
      <FormField label="Role" hint={role?.description} error={form.errorOf('role')}>
        {(field) => (
          <Select {...field} {...form.register('role')}>
            <option value="MEMBER">Member</option>
            <option value="ADMIN">Admin</option>
          </Select>
        )}
      </FormField>
      <ErrorMessage error={form.formError} />
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" isPending={form.isSubmitting}>
          Create invitation link
        </Button>
      </DialogActions>
    </form>
  );
}

export function InviteDialog({ isOpen, onClose }) {
  const [invitation, setInvitation] = useState(null);
  const close = () => {
    setInvitation(null);
    onClose();
  };
  return (
    <Dialog isOpen={isOpen} onClose={close} title={invitation ? 'Invitation created' : 'Invite member'}>
      {invitation ? <InvitationLink invitation={invitation} onClose={close} /> : <InviteForm onInvited={setInvitation} onClose={close} />}
    </Dialog>
  );
}
