/** Everything that belongs to an organization starts with its ID, so it can be dropped at once. */
const org = (organizationId, ...rest) => ['organization', organizationId, ...rest];

export const keys = {
  organizations: ['organizations'],
  connectors: ['connectors'],
  organization: org,
  workflows: (id) => org(id, 'workflows'),
  workflow: (id, workflowId) => org(id, 'workflow', workflowId),
  executions: (id) => org(id, 'executions'),
  execution: (id, executionId) => org(id, 'execution', executionId),
  integrations: (id) => org(id, 'integrations'),
  integration: (id, integrationId) => org(id, 'integration', integrationId),
  webhooks: (id) => org(id, 'webhooks'),
  members: (id) => org(id, 'members'),
  invitations: (id) => org(id, 'invitations'),
  queues: (id) => org(id, 'queues'),
};
