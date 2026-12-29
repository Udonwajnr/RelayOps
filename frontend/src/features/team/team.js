'use client';

import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { PageBody } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { useOrganization } from '@/features/organizations/organization-context';
import { InviteDialog } from './invite-dialog';
import { Invitations } from './invitations';
import { Members } from './members';

export function Team() {
  const { can, name } = useOrganization();
  const [isInviting, setIsInviting] = useState(false);
  const canInvite = can('member:invite');
  return (
    <PageBody>
      <PageHeader
        title="Team"
        description={`People who can use ${name}.`}
        actions={
          canInvite && (
            <Button variant="primary" icon={UserPlus} onClick={() => setIsInviting(true)}>
              Invite member
            </Button>
          )
        }
      />
      <Members />
      {canInvite && <Invitations />}
      <InviteDialog isOpen={isInviting} onClose={() => setIsInviting(false)} />
    </PageBody>
  );
}
