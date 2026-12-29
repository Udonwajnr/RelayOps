import { Suspense } from 'react';
import { Logo } from '@/components/logo';
import { AuthSkeleton } from '@/features/auth/guest-gate';

export default function AccountLayout({ children }) {
  return (
    <main className="flex min-h-dvh flex-col items-center px-4 py-12 md:pt-[14vh]">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <Logo className="text-heading" />
        <Suspense fallback={<AuthSkeleton />}>{children}</Suspense>
      </div>
    </main>
  );
}
