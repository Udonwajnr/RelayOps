'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { FormField, Input } from '@/components/ui/form-field';
import { ErrorMessage } from '@/components/ui/states';
import { useApiForm } from '@/hooks/use-api-form';
import { createOrganization } from '@/lib/api/organizations';
import { keys } from '@/lib/query-keys';
import { useOrganizations } from './organization-context';
import { organizationSchema, toSlug } from './organization-schema';

export function CreateOrganization() {
  const router = useRouter();
  const client = useQueryClient();
  const { data } = useOrganizations();
  const isFirst = data?.length === 0;
  const form = useApiForm({
    schema: organizationSchema,
    defaultValues: { name: '', slug: '' },
    onSubmit: async (values) => {
      const organization = await createOrganization(values);
      client.setQueryData(keys.organizations, (list = []) => [...list, organization]);
      router.push(`/o/${organization.slug}`);
    },
  });
  const nameField = form.register('name', {
    onChange: ({ target }) => {
      if (!form.formState.dirtyFields.slug) form.setValue('slug', toSlug(target.value));
    },
  });
  return (
    <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold tracking-tight">
          {isFirst ? 'Set up your organization' : 'New organization'}
        </h1>
        <p className="text-ink-muted">
          Workflows, integrations and members belong to an organization. You will be its owner.
          {isFirst && ' If a colleague invited you, open their link instead.'}
        </p>
      </div>
      <FormField label="Name" error={form.errorOf('name')}>
        {(field) => <Input autoComplete="organization" {...field} {...nameField} />}
      </FormField>
      <FormField label="Address" hint="Appears in links, for example /o/acme" error={form.errorOf('slug')}>
        {(field) => <Input spellCheck={false} className="font-mono" {...field} {...form.register('slug')} />}
      </FormField>
      <ErrorMessage error={form.formError} />
      <Button type="submit" variant="primary" isPending={form.isSubmitting}>
        Create organization
      </Button>
    </form>
  );
}
