'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/states';
import { readPreference } from '@/lib/preferences';
import { useOrganizations } from './organization-context';

/** Continues to the organization used last, or to creating the first one. */
export function HomeRedirect({ fallback }) {
  const { data, error, refetch } = useOrganizations();
  const router = useRouter();
  useEffect(() => {
    if (!data) return;
    const last = readPreference('organization');
    const target = data.find(({ slug }) => slug === last) ?? data[0];
    router.replace(target ? `/o/${target.slug}` : '/organizations/new');
  }, [data, router]);
  return error ? <ErrorState error={error} onRetry={refetch} title="Your organizations could not be loaded" /> : fallback;
}
