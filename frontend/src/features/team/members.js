'use client';

import { LogOut, UserMinus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { Time } from '@/components/ui/details';
import { Select } from '@/components/ui/form-field';
import { Section } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { toast, toastError } from '@/components/ui/toaster';
import { useOrganization } from '@/features/organizations/organization-context';
import { removeMember, updateMember } from '@/lib/api/organizations';
import { plural } from '@/lib/format';
import { roleLabel, ROLES } from '@/lib/permissions';
import { useSession } from '@/lib/session';
import { useMembers, useTeamMutation } from './use-team';

export function Members() {
  const { can, name: organizationName } = useOrganization();
  const { user } = useSession();
  const router = useRouter();
  const members = useMembers();
  const [change, setChange] = useState(null);
  const update = useTeamMutation((id, { member, role }) => updateMember(id, member.id, { role }));
  const remove = useTeamMutation((id, { member }) => removeMember(id, member.id));

  // Only owners may create owners, or change one.
  const canManageOwners = can('owner:manage');
  const canChange = ({ role }) => can('member:update') && (role !== 'OWNER' || canManageOwners);
  const roles = ROLES.filter(({ value }) => value !== 'OWNER' || canManageOwners);

  const changeRole = (member, role) => {
    // Giving away ownership, or one's own rights, cannot be undone alone.
    if (role === 'OWNER' || member.user.id === user.id) setChange({ kind: 'role', member, role });
    else {
      update.mutate(
        { member, role },
        { onSuccess: () => toast(`${member.user.name} is now ${roleLabel(role).toLowerCase()}`), onError: toastError },
      );
    }
  };

  const columns = [
    {
      key: 'person',
      header: 'Name',
      className: 'max-w-72',
      render: ({ user: person }) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium">
            {person.name}
            {person.id === user.id && <span className="font-normal text-ink-subtle"> (you)</span>}
          </span>
          <span className="truncate text-caption text-ink-subtle" title={person.email}>
            {person.email}
          </span>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (member) =>
        canChange(member) ? (
          <Select
            aria-label={`Role of ${member.user.name}`}
            value={member.role}
            disabled={update.isPending}
            onChange={(event) => changeRole(member, event.target.value)}
            className="w-28"
          >
            {roles.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        ) : (
          roleLabel(member.role)
        ),
    },
    { key: 'joined', header: 'Joined', hideBelow: 'sm', render: ({ joinedAt }) => <Time value={joinedAt} /> },
    {
      key: 'actions',
      header: 'Actions',
      isHeaderHidden: true,
      className: 'text-right',
      render: (member) => {
        if (member.user.id === user.id) {
          return (
            <Button variant="ghost" size="sm" icon={LogOut} onClick={() => setChange({ kind: 'leave', member })}>
              Leave
            </Button>
          );
        }
        if (!can('member:remove') || !canChange(member)) return null;
        return (
          <Button variant="ghost" size="sm" icon={UserMinus} aria-label={`Remove ${member.user.name}`} onClick={() => setChange({ kind: 'remove', member })}>
            Remove
          </Button>
        );
      },
    },
  ];

  const close = () => setChange(null);
  const person = change?.member.user;
  const isSelf = person?.id === user.id;
  return (
    <Section title="Members">
      <DataTable
        label="Members"
        columns={columns}
        rows={members.rows}
        isLoading={members.isPending}
        error={members.rows.length === 0 ? members.error : null}
        onRetry={members.refetch}
        footer={
          members.rows.length > 0 && (
            <Pagination summary={`${plural(members.rows.length, 'member')} shown`} hasMore={members.hasNextPage} onMore={members.fetchNextPage} isLoading={members.isFetchingNextPage} />
          )
        }
      />
      <ConfirmDialog
        isOpen={change?.kind === 'role'}
        onClose={close}
        onConfirm={() => update.mutateAsync(change)}
        title={isSelf ? 'Change your own role?' : `Make ${person?.name} an owner?`}
        confirmLabel="Change role"
        isDestructive={isSelf}
      >
        {isSelf
          ? 'You may lose access to this page, and another person would have to change it back.'
          : 'Owners can do everything, including removing you.'}
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={change?.kind === 'remove' || change?.kind === 'leave'}
        onClose={close}
        onConfirm={async () => {
          await remove.mutateAsync(change);
          if (isSelf) router.replace('/');
          else toast(`Removed ${person.name}`);
        }}
        title={isSelf ? `Leave ${organizationName}?` : `Remove ${person?.name}?`}
        confirmLabel={isSelf ? 'Leave organization' : 'Remove member'}
      >
        {isSelf ? 'You lose' : 'They lose'} access immediately. Existing workflows keep running. To return, a new invitation is needed.
      </ConfirmDialog>
    </Section>
  );
}
