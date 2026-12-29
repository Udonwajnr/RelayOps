import { Suspense } from 'react';
import { ShellSkeleton } from '@/components/app-shell';
import { SessionGate } from '@/features/auth/session-gate';
import { HomeRedirect } from '@/features/organizations/home-redirect';

/** The entrance to the application: continues to an organization. */
export default function ApplicationEntrance() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <SessionGate fallback={<ShellSkeleton />}>
        <HomeRedirect fallback={<ShellSkeleton />} />
      </SessionGate>
    </Suspense>
  );
}
