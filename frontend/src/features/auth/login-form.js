'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField, Input, SecretInput } from '@/components/ui/form-field';
import { ErrorMessage, Notice } from '@/components/ui/states';
import { useApiForm } from '@/hooks/use-api-form';
import { login } from '@/lib/session';

const schema = z.object({
  email: z.email('Enter your email address'),
  password: z.string().min(1, 'Enter your password'),
});

/** Keeps the destination, including an invitation token after "#". */
export function AuthLink({ to, children }) {
  const query = useSearchParams().toString();
  const href = query ? `${to}?${query}` : to;
  return (
    <Link
      href={href}
      onClick={(event) => {
        if (window.location.hash) event.currentTarget.href = href + window.location.hash;
      }}
      className="font-medium text-accent hover:underline"
    >
      {children}
    </Link>
  );
}

export function LoginForm() {
  const params = useSearchParams();
  const form = useApiForm({
    schema,
    defaultValues: { email: '', password: '' },
    // GuestGate continues to the destination.
    onSubmit: login,
  });
  return (
    <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
      <h1 className="text-title font-semibold tracking-tight">Sign in</h1>
      {params.get('reason') === 'expired' && (
        <Notice>Your session has ended. Sign in again to continue where you were.</Notice>
      )}
      {params.get('next')?.startsWith('/invitations/') && (
        <Notice>Sign in with the invited email address to accept the invitation.</Notice>
      )}
      <FormField label="Email" error={form.errorOf('email')}>
        {(field) => <Input type="email" autoComplete="email" {...field} {...form.register('email')} />}
      </FormField>
      <FormField label="Password" error={form.errorOf('password')}>
        {(field) => <SecretInput autoComplete="current-password" {...field} {...form.register('password')} />}
      </FormField>
      <ErrorMessage error={form.formError} />
      <Button type="submit" variant="primary" isPending={form.isSubmitting}>
        Sign in
      </Button>
      <p className="text-ink-muted">
        New to RelayOps? <AuthLink to="/register">Create an account</AuthLink>
      </p>
    </form>
  );
}
