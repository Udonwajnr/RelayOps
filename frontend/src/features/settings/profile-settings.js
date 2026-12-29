'use client';

import { Facts, Time } from '@/components/ui/details';
import { Card, Section } from '@/components/ui/page-header';
import { useOrganization } from '@/features/organizations/organization-context';
import { roleLabel } from '@/lib/permissions';
import { useSession } from '@/lib/session';

export function ProfileSettings() {
  const { user } = useSession();
  const { name, role } = useOrganization();
  return (
    <Section title="Profile" description="These details cannot be changed in RelayOps yet.">
      <Card>
        <Facts
          items={[
            ['Name', user.name],
            ['Email', user.email],
            [`Role in ${name}`, roleLabel(role)],
            ['Account created', <Time key="created" value={user.createdAt} />],
          ]}
        />
      </Card>
    </Section>
  );
}
