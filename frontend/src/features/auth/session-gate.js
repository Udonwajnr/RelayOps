'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';
import { loginPath } from '@/lib/safe-path';
import { restoreSession, useSession } from '@/lib/session';
import { WifiOff } from 'lucide-react';

/**
 * Shows its children to signed-in people only. The check runs in the browser,
 * because the refresh cookie belongs to the API and this server never receives
 * it. The API protects the data; this protects the experience.
 */
export function SessionGate({ fallback, children }) {
  const { status, hasExpired } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === 'loading') restoreSession();
    if (status === 'anonymous') {
      const { search, hash } = window.location;
      const reason = hasExpired ? { reason: 'expired' } : {};
      router.replace(loginPath(pathname + search, reason) + hash);
    }
  }, [status, hasExpired, router, pathname]);

  if (status === 'unreachable') {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <Unreachable />
      </main>
    );
  }
  return status === 'authenticated' ? children : fallback;
}

export function Unreachable() {
  return (
    <>
      <h1 className="sr-only">Connection problem</h1>
      <EmptyState
        icon={WifiOff}
        title="RelayOps cannot be reached"
        action={<Button onClick={restoreSession}>Try again</Button>}
      >
        You may still be signed in. Check your connection, or whether the API is running.
      </EmptyState>
    </>
  );
}
