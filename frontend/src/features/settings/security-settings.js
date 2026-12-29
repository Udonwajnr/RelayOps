'use client';

import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, Section } from '@/components/ui/page-header';
import { Notice } from '@/components/ui/states';
import { toastError } from '@/components/ui/toaster';
import { logout } from '@/lib/session';

export function SecuritySettings() {
  const [isPending, setIsPending] = useState(false);
  const signOut = () => {
    setIsPending(true);
    logout().catch(toastError);
  };
  return (
    <>
      <Section title="This session" description="You stay signed in on this browser for up to 30 days after signing in.">
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <p>Sign out to end this session immediately.</p>
          <Button icon={LogOut} isPending={isPending} onClick={signOut}>
            Sign out
          </Button>
        </Card>
      </Section>
      <Section title="Password and other sessions">
        <Notice title="Not available yet">
          You cannot change your password, or see and end sessions on other devices. A forgotten password cannot be reset, so keep yours in a password manager.
        </Notice>
      </Section>
    </>
  );
}
