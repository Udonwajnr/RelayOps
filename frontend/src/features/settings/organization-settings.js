'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { CopyField, Facts, Time } from '@/components/ui/details';
import { FormField, Input } from '@/components/ui/form-field';
import { Card, Section } from '@/components/ui/page-header';
import { ErrorMessage, Notice } from '@/components/ui/states';
import { toast } from '@/components/ui/toaster';
import { useOrganization } from '@/features/organizations/organization-context';
import { organizationSchema } from '@/features/organizations/organization-schema';
import { useApiForm } from '@/hooks/use-api-form';
import { updateOrganization } from '@/lib/api/organizations';
import { roleLabel } from '@/lib/permissions';
import { keys } from '@/lib/query-keys';

function OrganizationForm({ organization }) {
  const client = useQueryClient();
  const router = useRouter();
  const { id, name, slug } = organization;
  const form = useApiForm({
    schema: organizationSchema,
    defaultValues: { name, slug },
    onSubmit: async (values) => {
      const saved = await updateOrganization(id, values);
      // Until the new address is open, the page is still found under the old one.
      const updated = { ...saved, previousSlug: slug };
      client.setQueryData(keys.organizations, (list) => list.map((item) => (item.id === id ? updated : item)));
      if (saved.slug !== slug) router.replace(`/o/${saved.slug}/settings/organization`);
      form.reset({ name: saved.name, slug: saved.slug });
      toast('Organization saved');
    },
  });
  const { isDirty } = form.formState;
  return (
    <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
      <FormField label="Name" error={form.errorOf('name')}>
        {(field) => <Input {...field} {...form.register('name')} />}
      </FormField>
      <FormField label="Address" hint="Changing it breaks existing links to this organization." error={form.errorOf('slug')}>
        {(field) => <Input spellCheck={false} className="font-mono" {...field} {...form.register('slug')} />}
      </FormField>
      <ErrorMessage error={form.formError} />
      <div>
        <Button type="submit" variant="primary" disabled={!isDirty} isPending={form.isSubmitting}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

export function OrganizationSettings() {
  const organization = useOrganization();
  const { id, name, slug, role, createdAt, can } = organization;
  const canUpdate = can('organization:update');
  return (
    <>
      <Section title="Organization">
        <Card>
          {canUpdate ? (
            <OrganizationForm key={id} organization={organization} />
          ) : (
            <div className="flex flex-col gap-4">
              <Facts items={[['Name', name], ['Address', slug]]} />
              <Notice>Only admins and owners can change these details.</Notice>
            </div>
          )}
        </Card>
      </Section>
      <Section title="Details">
        <Card className="flex flex-col gap-4">
          <Facts items={[['Your role', roleLabel(role)], ['Created', <Time key="created" value={createdAt} />]]} />
          <CopyField label="Organization ID" value={id} />
        </Card>
      </Section>
    </>
  );
}
