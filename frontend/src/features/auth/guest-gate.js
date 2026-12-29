'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { LoadingSkeleton, Skeleton } from '@/components/ui/states';
import { safePath } from '@/lib/safe-path';
import { restoreSession, useSession } from '@/lib/session';
import { Unreachable } from './session-gate';

export const AuthSkeleton = () => (
  <LoadingSkeleton className="flex w-full flex-col gap-4">
    <Skeleton className="h-7 w-32" />
    <Skeleton className="h-9" />
    <Skeleton className="h-9" />
    <Skeleton className="h-9" />
  </LoadingSkeleton>
);

/** For login and registration. Whoever is signed in continues, including right after login. */
export function GuestGate({ children }) {
  const { status } = useSession();
  const router = useRouter();
  const next = safePath(useSearchParams().get('next'));

  useEffect(() => {
    if (status === 'loading') restoreSession();
    if (status === 'authenticated') router.replace(next + window.location.hash);
  }, [status, next, router]);

  if (status === 'unreachable') return <Unreachable />;
  return status === 'anonymous' ? children : <AuthSkeleton />;
}
