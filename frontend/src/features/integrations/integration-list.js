'use client';

import { Plug, Plus } from 'lucide-react';
import Link from 'next/link';
import { PageBody } from '@/components/app-shell';
import { Button, ButtonLink } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Time } from '@/components/ui/details';
import { FilterDropdown, SearchInput } from '@/components/ui/filters';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { StatusBadge, statusOf } from '@/components/ui/status-badge';
import { useOrganization } from '@/features/organizations/organization-context';
import { useUrlState } from '@/hooks/use-url-state';
import { AUTH_LABELS } from './create-integration';
import { credentialProblem, integrationStatus, useConnectors, useIntegrations } from './use-integrations';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...['HEALTHY', 'FAILING', 'UNTESTED', 'DISABLED'].map((value) => ({ value, label: statusOf(value).label })),
];

export function IntegrationList() {
  const { path, can } = useOrganization();
  const { data = [], isPending, error, refetch } = useIntegrations();
  const connectors = useConnectors();
  const { values, update, isFiltered, reset } = useUrlState({ q: '', status: '' });
  const connectorName = (key) => connectors.data?.find((item) => item.key === key)?.name ?? key;

  const text = values.q.trim().toLowerCase();
  const rows = data.filter(
    (integration) =>
      (!values.status || integrationStatus(integration) === values.status) &&
      `${integration.name} ${integration.config.baseUrl ?? ''} ${connectorName(integration.connector)}`.toLowerCase().includes(text),
  );
  const create = can('integration:manage') && (
    <ButtonLink variant="primary" icon={Plus} href={path('/integrations/new')}>
      Add integration
    </ButtonLink>
  );

  const columns = [
    {
      key: 'name',
      header: 'Name',
      className: 'w-full max-w-0 min-w-44',
      render: ({ id, name, config }) => (
        <div className="flex min-w-0 flex-col">
          <Link href={path(`/integrations/${id}`)} className="truncate rounded-control font-medium hover:underline" title={name}>
            {name}
          </Link>
          {config.baseUrl && (
            <span className="truncate font-mono text-caption text-ink-subtle" title={config.baseUrl}>
              {config.baseUrl}
            </span>
          )}
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <StatusBadge status={integrationStatus(row)} /> },
    { key: 'connector', header: 'Connector', hideBelow: 'md', className: 'whitespace-nowrap', render: (row) => connectorName(row.connector) },
    {
      key: 'credentials',
      header: 'Credentials',
      hideBelow: 'md',
      className: 'whitespace-nowrap',
      render: (row) =>
        credentialProblem(row) ? (
          <span className="text-warning" title={credentialProblem(row)}>
            Needs attention
          </span>
        ) : (
          (AUTH_LABELS[row.credentials.type] ?? row.credentials.type)
        ),
    },
    { key: 'tested', header: 'Last tested', hideBelow: 'lg', render: ({ lastTestedAt }) => <Time value={lastTestedAt} fallback="Never" /> },
  ];

  return (
    <PageBody>
      <PageHeader title="Integrations" description="Services that your workflows can call." actions={create} />
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Search integrations" value={values.q} onChange={(q) => update({ q })} className="min-w-52 flex-1 md:max-w-80" />
        <FilterDropdown label="Status" value={values.status} onChange={(status) => update({ status })} options={STATUS_OPTIONS} className="w-40" />
      </div>
      <DataTable
        label="Integrations"
        columns={columns}
        rows={rows}
        isLoading={isPending}
        error={data.length === 0 ? error : null}
        onRetry={refetch}
        empty={
          isFiltered && data.length > 0 ? (
            <EmptyState title="No integrations match" action={<Button onClick={reset}>Clear filters</Button>} />
          ) : (
            <EmptyState icon={Plug} title="No integrations yet" action={create}>
              An integration holds the address and credentials of a service. Workflows can call services only through one.
            </EmptyState>
          )
        }
      />
    </PageBody>
  );
}
