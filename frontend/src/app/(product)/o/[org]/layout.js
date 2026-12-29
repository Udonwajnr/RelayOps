import { Suspense } from 'react';
import { AppShell, PageSkeleton, ShellSkeleton } from '@/components/app-shell';
import { SessionGate } from '@/features/auth/session-gate';
import { OrganizationProvider } from '@/features/organizations/organization-context';

export default function OrganizationLayout({ children }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <SessionGate fallback={<ShellSkeleton />}>
        <OrganizationProvider fallback={<ShellSkeleton />}>
          <AppShell>
            <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
          </AppShell>
        </OrganizationProvider>
      </SessionGate>
    </Suspense>
  );
}
