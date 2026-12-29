import { AuthSkeleton } from '@/features/auth/guest-gate';
import { SessionGate } from '@/features/auth/session-gate';
import { CreateOrganization } from '@/features/organizations/create-organization';

export const metadata = { title: 'New organization' };

export default function Page() {
  return (
    <SessionGate fallback={<AuthSkeleton />}>
      <CreateOrganization />
    </SessionGate>
  );
}
