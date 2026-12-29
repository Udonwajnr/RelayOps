'use client';

import { Ellipsis, PlugZap, Power, PowerOff, Trash2 } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageBody, PageSkeleton } from '@/components/app-shell';
import { Button, IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Facts, Time } from '@/components/ui/details';
import { Menu } from '@/components/ui/menu';
import { Card, PageHeader, Section } from '@/components/ui/page-header';
import { ErrorMessage, ErrorState, Notice } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { toast, toastError } from '@/components/ui/toaster';
import { useOrganization } from '@/features/organizations/organization-context';
import { deleteIntegration, testIntegration, updateIntegration } from '@/lib/api/integrations';
import { formatDuration } from '@/lib/format';
import { CredentialsCard } from './credentials-card';
import { IntegrationForm } from './integration-form';
import { RecentRequests } from './recent-requests';
import { integrationStatus, useConnectors, useIntegration, useIntegrationMutation } from './use-integrations';
import { WebhooksSection } from './webhooks-section';

function TestResult({ test }) {
  if (test.isPending) return <Notice role="status">Sending the test request. This can take up to a minute.</Notice>;
  if (test.error) return <ErrorMessage error={test.error} />;
  if (!test.data) return null;
  const { status, httpStatus, durationMs, error, method, url } = test.data;
  const isGood = status === 'SUCCEEDED';
  return (
    <Notice tone={isGood ? 'info' : 'danger'} role="status" title={isGood ? 'Connection works' : 'Connection failed'}>
      <p>
        {isGood ? `The service answered with ${httpStatus} in ${formatDuration(durationMs)}.` : `${error.message}${httpStatus ? ` (${httpStatus})` : ''}.`}
      </p>
      <code className="font-mono text-code break-all">
        {method} {url}
      </code>
    </Notice>
  );
}

function ReadOnlySettings({ integration }) {
  const { baseUrl, testPath, timeoutMs, headers = {} } = integration.config;
  const names = Object.keys(headers);
  return (
    <Facts
      items={[
        ...(baseUrl ? [['Base URL', <code key="url" className="font-mono text-code break-all">{baseUrl}</code>]] : []),
        ...(testPath ? [['Test path', <code key="path" className="font-mono text-code break-all">{testPath}</code>]] : []),
        ['Timeout', formatDuration(timeoutMs)],
        ['Headers', names.length > 0 ? names.join(', ') : 'None'],
      ]}
    />
  );
}

export function IntegrationDetails() {
  const { integrationId } = useParams();
  const { path, can } = useOrganization();
  const router = useRouter();
  const { data: integration, error, refetch } = useIntegration(integrationId);
  const connectors = useConnectors();
  const [isDeleting, setIsDeleting] = useState(false);
  const test = useIntegrationMutation(integrationId, testIntegration);
  const update = useIntegrationMutation(integrationId, updateIntegration);
  const remove = useIntegrationMutation(integrationId, deleteIntegration);
  const canManage = can('integration:manage');

  const failure = (!integration && error) || (!connectors.data && connectors.error);
  if (failure) {
    return (
      <PageBody>
        <ErrorState
          error={failure}
          onRetry={() => Promise.all([refetch(), connectors.refetch()])}
          title={failure.status === 404 ? 'This integration does not exist' : undefined}
        />
      </PageBody>
    );
  }
  if (!integration || !connectors.data) return <PageSkeleton />;

  const connector = connectors.data.find(({ key }) => key === integration.connector);
  const toggle = () =>
    update.mutate(
      { enabled: !integration.enabled },
      { onSuccess: ({ enabled }) => toast(enabled ? 'Integration enabled' : 'Integration disabled'), onError: toastError },
    );

  return (
    <PageBody className="max-w-5xl">
      <PageHeader
        breadcrumbs={[{ label: 'Integrations', href: path('/integrations') }]}
        title={integration.name}
        badge={<StatusBadge status={integrationStatus(integration)} />}
        description={
          <>
            {connector?.name ?? integration.connector} · Last tested <Time value={integration.lastTestedAt} fallback="never" />
          </>
        }
        actions={
          <>
            {can('integration:execute') && (
              <Button variant="primary" icon={PlugZap} isPending={test.isPending} onClick={() => test.mutate()} disabled={!integration.enabled} title={integration.enabled ? undefined : 'Enable the integration first'}>
                Test connection
              </Button>
            )}
            {canManage && (
              <Menu
                label="More actions"
                items={[
                  integration.enabled
                    ? { label: 'Disable', icon: PowerOff, onSelect: toggle }
                    : { label: 'Enable', icon: Power, onSelect: toggle },
                  null,
                  { label: 'Delete', icon: Trash2, isDanger: true, onSelect: () => setIsDeleting(true) },
                ]}
                trigger={(props) => <IconButton {...props} label="More actions" icon={Ellipsis} variant="secondary" />}
              />
            )}
          </>
        }
      />
      {!integration.enabled && (
        <Notice tone="warning" action={canManage && <Button size="sm" isPending={update.isPending} onClick={toggle}>Enable</Button>}>
          This integration is disabled. Its webhooks refuse events, and workflow steps that use it fail.
        </Notice>
      )}
      <TestResult test={test} />
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <Section title="Settings">
          <Card>
            {canManage && connector ? (
              <IntegrationForm
                key={integration.id}
                connector={connector}
                integration={integration}
                submitLabel="Save settings"
                onSubmit={async (body) => {
                  const saved = await update.mutateAsync(body);
                  toast('Settings saved');
                  return saved;
                }}
              />
            ) : (
              <ReadOnlySettings integration={integration} />
            )}
          </Card>
        </Section>
        {connector && <CredentialsCard connector={connector} integration={integration} canManage={canManage} />}
      </div>
      {can('webhook:manage') && <WebhooksSection integration={integration} />}
      <RecentRequests integrationId={integration.id} />
      <ConfirmDialog
        isOpen={isDeleting}
        onClose={() => setIsDeleting(false)}
        onConfirm={async () => {
          await remove.mutateAsync();
          toast(`Deleted “${integration.name}”`);
          router.replace(path('/integrations'));
        }}
        title={`Delete “${integration.name}”?`}
        confirmLabel="Delete integration"
      >
        Its credentials are erased immediately, and workflow steps that use it will fail. Execution history is kept.
      </ConfirmDialog>
    </PageBody>
  );
}
