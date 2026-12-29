'use client';

import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField, Input, SecretInput } from '@/components/ui/form-field';
import { ErrorMessage } from '@/components/ui/states';
import { useApiForm } from '@/hooks/use-api-form';
import { register } from '@/lib/session';
import { AuthLink } from './login-form';

const schema = z
  .object({
    name: z.string().trim().min(1, 'Enter your name').max(100, 'Use at most 100 characters'),
    email: z.email('Enter your email address'),
    password: z
      .string()
      .min(12, 'Use at least 12 characters')
      .refine((value) => new TextEncoder().encode(value).length <= 72, 'Use at most 72 characters'),
  })
  .refine(({ email, password }) => !password.toLowerCase().includes(email.trim().toLowerCase()), {
    path: ['password'],
    message: 'Must not contain your email address',
  });

export function RegisterForm() {
  const form = useApiForm({
    schema,
    defaultValues: { name: '', email: '', password: '' },
    onSubmit: register,
  });
  return (
    <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
      <h1 className="text-title font-semibold tracking-tight">Create an account</h1>
      <FormField label="Name" error={form.errorOf('name')}>
        {(field) => <Input autoComplete="name" {...field} {...form.register('name')} />}
      </FormField>
      <FormField label="Email" error={form.errorOf('email')}>
        {(field) => <Input type="email" autoComplete="email" {...field} {...form.register('email')} />}
      </FormField>
      <FormField
        label="Password"
        hint="At least 12 characters. It cannot be reset yet, so keep it in a password manager."
        error={form.errorOf('password')}
      >
        {(field) => <SecretInput autoComplete="new-password" {...field} {...form.register('password')} />}
      </FormField>
      <ErrorMessage error={form.formError} />
      <Button type="submit" variant="primary" isPending={form.isSubmitting}>
        Create account
      </Button>
      <p className="text-ink-muted">
        Already have an account? <AuthLink to="/login">Sign in</AuthLink>
      </p>
    </form>
  );
}
