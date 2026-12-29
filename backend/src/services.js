import { createAuthService } from './modules/auth/auth.service.js';
import { createExecutionEngine } from './modules/integrations/execution-engine.js';
import { createExecutionService } from './modules/integrations/executions.service.js';
import { createIntegrationService } from './modules/integrations/integrations.service.js';
import { createInvitationService } from './modules/organizations/invitations.service.js';
import { createJobService } from './modules/jobs/jobs.service.js';
import { createScheduleService } from './modules/jobs/schedules.service.js';
import { createOrganizationService } from './modules/organizations/organizations.service.js';
import { createWorkflowEngine } from './modules/workflows/workflow-engine.js';
import { createWorkflowExecutionService } from './modules/workflows/workflow-executions.service.js';
import { createWorkflowService } from './modules/workflows/workflows.service.js';
import { createWebhookService } from './modules/webhooks/webhooks.service.js';
import { createMetrics } from './observability/metrics.js';
import { createSecretBox } from './utils/secret-box.js';

/** Builds every service from its dependencies, for the API and the worker alike. */
export function createServices({
  config,
  logger,
  prisma,
  connectors,
  httpClient,
  queues = null,
  webhookEventHandlers = [],
  metrics = createMetrics(),
}) {
  const secretBox = createSecretBox(config.encryption);
  const engine = createExecutionEngine({ httpClient });
  const { maxAttempts } = config.jobs;
  const jobService = createJobService({ prisma, secretBox, queues, logger, maxAttempts });
  const executionService = createExecutionService({
    prisma,
    connectors,
    engine,
    secretBox,
    jobService,
    logger,
    metrics,
  });

  const workflowExecutionService = createWorkflowExecutionService({
    prisma,
    secretBox,
    jobService,
    logger,
    metrics,
  });

  return {
    workflowExecutionService,
    workflowService: createWorkflowService({ prisma, workflowExecutionService, logger }),
    workflowEngine: createWorkflowEngine({
      prisma,
      secretBox,
      executionService,
      jobService,
      logger,
      metrics,
    }),
    jobService,
    executionService,
    scheduleService: createScheduleService({
      prisma,
      secretBox,
      executionService,
      jobService,
      logger,
    }),
    authService: createAuthService({ prisma, config, logger }),
    organizationService: createOrganizationService({ prisma }),
    invitationService: createInvitationService({ prisma, config }),
    integrationService: createIntegrationService({ prisma, connectors, httpClient, secretBox }),
    webhookService: createWebhookService({
      prisma,
      secretBox,
      jobService,
      eventHandlers: [workflowExecutionService.startFromEvent, ...webhookEventHandlers],
      logger,
    }),
  };
}
