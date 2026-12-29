'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrganization } from '@/features/organizations/organization-context';
import { getIntegration, listConnectors, listIntegrations } from '@/lib/api/integrations';
import { listWebhooks } from '@/lib/api/webhooks';
import { keys } from '@/lib/query-keys';

export const useConnectors = () =>
  useQuery({ queryKey: keys.connectors, queryFn: ({ signal }) => listConnectors({ signal }), staleTime: 3_600_000 });

export function useIntegrations() {
  const { id } = useOrganization();
  return useQuery({
    queryKey: keys.integrations(id),
    queryFn: ({ signal }) => listIntegrations(id, { signal }),
  });
}

export function useIntegration(integrationId) {
  const { id } = useOrganization();
  return useQuery({
    queryKey: keys.integration(id, integrationId),
    queryFn: ({ signal }) => getIntegration(id, integrationId, { signal }),
  });
}

/** Webhooks are visible to admins only. */
export function useWebhooks() {
  const { id, can } = useOrganization();
  return useQuery({
    queryKey: keys.webhooks(id),
    enabled: can('webhook:manage'),
    queryFn: ({ signal }) => listWebhooks(id, { signal }),
  });
}

/** Refreshes the integration and the list afterwards, even on failure: a test changes both. */
export function useIntegrationMutation(integrationId, mutationFn, options) {
  const { id } = useOrganization();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input) => mutationFn(id, integrationId, input),
    ...options,
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.integration(id, integrationId) }),
        client.invalidateQueries({ queryKey: keys.integrations(id) }),
      ]),
  });
}

/** One status from the two that the API has. */
export const integrationStatus = ({ enabled, connectionStatus }) => (enabled ? connectionStatus : 'DISABLED');

/** Requests are refused while credentials are expected but missing or expired. */
export function credentialProblem({ credentials: { type, configured, expiresAt } }) {
  if (type === 'NONE') return null;
  if (!configured) return 'Credentials are missing, so requests are refused';
  return expiresAt && new Date(expiresAt) <= new Date() ? 'Credentials have expired, so requests are refused' : null;
}
