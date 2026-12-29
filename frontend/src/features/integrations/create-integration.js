'use client';

import { ChevronRight, Plug } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { PageBody, PageSkeleton } from '@/components/app-shell';
import { Card, PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { toast } from '@/components/ui/toaster';
import { useOrganization } from '@/features/organizations/organization-context';
import { useUrlState } from '@/hooks/use-url-state';
import { createIntegration } from '@/lib/api/integrations';
import { IntegrationForm } from './integration-form';
import { useConnectors, useIntegrationMutation } from './use-integrations';

export const AUTH_LABELS = {
  NONE: 'No authentication',
  API_KEY: 'API key',
  BEARER: 'Bearer token',
  BASIC: 'Username and password',
  OAUTH2: 'OAuth 2.0 access token',
};

function ConnectorChoice({ connectors, onChoose }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {connectors.map(({ key, name, description, authTypes }) => (
        <li key={key} className="flex">
          <button
            type="button"
            onClick={() => onChoose(key)}
            className="flex flex-1 items-center gap-3 rounded-card border border-line bg-surface p-4 text-left hover:border-line-strong hover:bg-sunken/60"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="font-medium">{name}</span>
              <span className="text-ink-muted">{description}</span>
              <span className="text-caption text-ink-subtle">{authTypes.map((type) => AUTH_LABELS[type] ?? type).join(', ')}</span>
            </span>
            <ChevronRight aria-hidden size={16} className="shrink-0 text-ink-subtle" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CreateIntegration() {
  const { path, can } = useOrganization();
  const router = useRouter();
  const { data: connectors, error, refetch } = useConnectors();
  const { values, update } = useUrlState({ connector: '' });
  const create = useIntegrationMutation(null, (organizationId, _, body) => createIntegration(organizationId, body));
  const connector = connectors?.find(({ key }) => key === values.connector);

  if (!connectors && !error) return <PageSkeleton />;
  return (
    <PageBody className="max-w-3xl">
      <PageHeader
        breadcrumbs={[{ label: 'Integrations', href: path('/integrations') }]}
        title={connector ? `New ${connector.name} integration` : 'New integration'}
        description={connector ? 'Credentials are added in the next step.' : 'Choose what to connect to.'}
      />
      {!can('integration:manage') ? (
        <EmptyState icon={Plug} title="Only admins and owners can add integrations" />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : connector ? (
        <Card>
          <IntegrationForm
            key={connector.key}
            connector={connector}
            submitLabel="Create integration"
            onCancel={() => update({ connector: '' })}
            onSubmit={async (body) => {
              const { id, name } = await create.mutateAsync({ connector: connector.key, ...body });
              toast(`Created “${name}”`);
              router.push(path(`/integrations/${id}`));
            }}
          />
        </Card>
      ) : (
        <ConnectorChoice connectors={connectors} onChoose={(key) => update({ connector: key })} />
      )}
    </PageBody>
  );
}
