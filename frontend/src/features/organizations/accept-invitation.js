'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, ButtonLink } from '@/components/ui/button';
import { ErrorMessage, Notice } from '@/components/ui/states';
import { acceptInvitation } from '@/lib/api/organizations';
import { keys } from '@/lib/query-keys';
import { logout, useSession } from '@/lib/session';

/** The token is after "#", which browsers do not send to any server. */
const readToken = () => new URLSearchParams(window.location.hash.slice(1)).get('token');

export function AcceptInvitation() {
  const [token] = useState(readToken);
  const { user } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const accept = useMutation({
    mutationFn: () => acceptInvitation(token),
    onSuccess: async ({ organization }) => {
      await client.invalidateQueries({ queryKey: keys.organizations, refetchType: 'all' });
      router.replace(`/o/${organization.slug}`);
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-title font-semibold tracking-tight">Join an organization</h1>
      {token ? (
        <>
          <p className="text-ink-muted">
            You are signed in as <span className="break-all text-ink">{user.email}</span>. An invitation works
            only for the address it was made for.
          </p>
          <ErrorMessage error={accept.error} />
          <Button variant="primary" isPending={accept.isPending} onClick={() => accept.mutate()}>
            Accept invitation
          </Button>
          <Button variant="ghost" onClick={() => logout().catch(() => {})}>
            Use another account
          </Button>
        </>
      ) : (
        <>
          <Notice tone="warning">This link is incomplete. Ask for it again and copy all of it.</Notice>
          <ButtonLink href="/o">Go to RelayOps</ButtonLink>
        </>
      )}
    </div>
  );
}
