'use client';

import { Link2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { Time } from '@/components/ui/details';
import { Dialog } from '@/components/ui/dialog';
import { Section } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { toast, toastError } from '@/components/ui/toaster';
import { cancelInvitation, resendInvitation } from '@/lib/api/organizations';
import { plural } from '@/lib/format';
import { roleLabel } from '@/lib/permissions';
import { InvitationLink } from './invite-dialog';
import { useInvitations, useTeamMutation } from './use-team';

export function Invitations() {
  const invitations = useInvitations();
  const [renewed, setRenewed] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const renew = useTeamMutation(resendInvitation, { onSuccess: setRenewed, onError: toastError });
  const cancel = useTeamMutation(cancelInvitation);

  const columns = [
    {
      key: 'email',
      header: 'Email',
      className: 'max-w-64',
      render: ({ email }) => (
        <span className="block truncate font-medium" title={email}>
          {email}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: ({ status }) => <StatusBadge status={status} /> },
    { key: 'role', header: 'Role', hideBelow: 'sm', render: ({ role }) => roleLabel(role) },
    { key: 'expires', header: 'Expires', hideBelow: 'md', render: ({ expiresAt }) => <Time value={expiresAt} /> },
    {
      key: 'actions',
      header: 'Actions',
      isHeaderHidden: true,
      className: 'text-right',
      render: ({ id, email }) => (
        <span className="inline-flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            icon={Link2}
            aria-label={`New link for ${email}`}
            isPending={renew.isPending && renew.variables === id}
            onClick={() => renew.mutate(id)}
          >
            New link
          </Button>
          <Button variant="ghost" size="sm" icon={Trash2} aria-label={`Cancel invitation for ${email}`} onClick={() => setCancelling({ id, email })}>
            Cancel
          </Button>
        </span>
      ),
    },
  ];
  return (
    <Section title="Invitations" description="Links that have not been used yet.">
      <DataTable
        label="Invitations"
        columns={columns}
        rows={invitations.rows}
        isLoading={invitations.isPending}
        error={invitations.rows.length === 0 ? invitations.error : null}
        onRetry={invitations.refetch}
        empty={<EmptyState title="No open invitations" className="py-8" />}
        footer={
          invitations.rows.length > 0 && (
            <Pagination summary={`${plural(invitations.rows.length, 'invitation')} shown`} hasMore={invitations.hasNextPage} onMore={invitations.fetchNextPage} isLoading={invitations.isFetchingNextPage} />
          )
        }
      />
      <Dialog isOpen={renewed !== null} onClose={() => setRenewed(null)} title="New invitation link" description="The previous link no longer works.">
        {renewed && <InvitationLink invitation={renewed} onClose={() => setRenewed(null)} />}
      </Dialog>
      <ConfirmDialog
        isOpen={cancelling !== null}
        onClose={() => setCancelling(null)}
        onConfirm={async () => {
          await cancel.mutateAsync(cancelling.id);
          toast('Invitation cancelled');
        }}
        title="Cancel this invitation?"
        confirmLabel="Cancel invitation"
      >
        The link for <span className="break-all text-ink">{cancelling?.email}</span> stops working.
      </ConfirmDialog>
    </Section>
  );
}
