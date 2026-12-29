import { GuestGate } from '@/features/auth/guest-gate';
import { RegisterForm } from '@/features/auth/register-form';

export const metadata = { title: 'Create an account' };

export default function Page() {
  return (
    <GuestGate>
      <RegisterForm />
    </GuestGate>
  );
}
