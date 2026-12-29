import { GuestGate } from '@/features/auth/guest-gate';
import { LoginForm } from '@/features/auth/login-form';

export const metadata = { title: 'Sign in' };

export default function Page() {
  return (
    <GuestGate>
      <LoginForm />
    </GuestGate>
  );
}
