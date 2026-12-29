import { AuthSkeleton } from '@/features/auth/guest-gate';
import { SessionGate } from '@/features/auth/session-gate';
import { AcceptInvitation } from '@/features/organizations/accept-invitation';

export const metadata = { title: 'Join an organization' };

export default function Page() {
  return (
    <SessionGate fallback={<AuthSkeleton />}>
      <AcceptInvitation />
    </SessionGate>
  );
}
