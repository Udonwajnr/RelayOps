'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { createContext, use, useEffect } from 'react';
import { Building2 } from 'lucide-react';
import { ButtonLink } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { listOrganizations } from '@/lib/api/organizations';
import { can } from '@/lib/permissions';
import { savePreference } from '@/lib/preferences';
import { keys } from '@/lib/query-keys';

const OrganizationContext = createContext(null);

export const useOrganizations = () =>
  useQuery({ queryKey: keys.organizations, queryFn: ({ signal }) => listOrganizations({ signal }) });

/** The organization in the URL, with the caller's role: { id, slug, name, role, path, can }. */
export const useOrganization = () => use(OrganizationContext);

export function OrganizationValue({ organization, children }) {
  const value = {
    ...organization,
    path: (rest = '') => `/o/${organization.slug}${rest}`,
    can: (permission) => can(organization.role, permission),
  };
  return <OrganizationContext value={value}>{children}</OrganizationContext>;
}

export function OrganizationProvider({ fallback, children }) {
  const { org: slug } = useParams();
  const { data, error, refetch } = useOrganizations();
  const client = useQueryClient();
  const organization =
    data?.find((item) => item.slug === slug) ?? data?.find((item) => item.previousSlug === slug);
  const id = organization?.id;

  useEffect(() => {
    if (!id) return undefined;
    savePreference('organization', slug);
    // Leaving an organization also removes its data from memory.
    return () => client.removeQueries({ queryKey: keys.organization(id), type: 'inactive' });
  }, [id, slug, client]);

  if (organization) return <OrganizationValue organization={organization}>{children}</OrganizationValue>;
  if (!data && !error) return fallback;
  return (
    <main className="flex min-h-dvh items-center justify-center">
      {error ? (
        <ErrorState error={error} onRetry={refetch} title="Your organizations could not be loaded" />
      ) : (
        <EmptyState
          icon={Building2}
          title="This organization is not available"
          action={<ButtonLink href="/o">Go to your organizations</ButtonLink>}
        >
          It does not exist, its address has changed, or you are not a member.
        </EmptyState>
      )}
    </main>
  );
}
