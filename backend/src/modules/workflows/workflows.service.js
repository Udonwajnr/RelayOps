import { withOrganization } from '../../database/access-context.js';
import { AppError } from '../../utils/app-error.js';
import { toPage } from '../../utils/pagination.js';
import { planSteps } from './plan.js';
import { workflowsRepository as repository } from './workflows.repository.js';

const NAME_LENGTH = 100;
export const workflowNotFound = () => new AppError(404, 'NOT_FOUND', 'Workflow not found');

function toWorkflow({ draftDefinition, publishedRevision, ...workflow }) {
  return {
    ...workflow,
    hasUnpublishedChanges: publishedRevision !== workflow.revision,
    ...(draftDefinition && { definition: draftDefinition }),
  };
}

export function createWorkflowService({ prisma, workflowExecutionService, logger }) {
  /** Runs `work` with the current row, while other changes to it wait. */
  function change(organizationId, workflowId, work) {
    return withOrganization(prisma, organizationId, async (tx) => {
      await repository.lock(tx, organizationId, workflowId);
      const workflow = await repository.find(tx, organizationId, workflowId);
      if (!workflow) throw workflowNotFound();
      return work(tx, workflow);
    });
  }

  function assertRevision(workflow, revision) {
    if (revision === undefined || revision === workflow.revision) return;
    const message = 'The workflow was changed since you loaded it. Load it again';
    throw new AppError(409, 'REVISION_CONFLICT', message);
  }

  /** A definition may be saved while it refers to things that do not exist yet, but not published. */
  async function assertResourcesExist(tx, organizationId, { trigger, steps }) {
    const details = [];
    const missing = (path, message) =>
      details.push({ in: 'definition', field: path.join('.'), message });

    const http = planSteps(steps).filter(({ step }) => step.type === 'http');
    const wanted = [...new Set(http.map(({ step }) => step.integrationId))];
    const found = await repository.findIntegrationIds(tx, organizationId, wanted);
    for (const { step, path } of http) {
      if (!found.has(step.integrationId)) missing([...path, 'integrationId'], 'Integration not found');
    }
    if (trigger.type === 'webhook') {
      const exists = await repository.webhookExists(tx, organizationId, trigger.webhookId);
      if (!exists) missing(['trigger', 'webhookId'], 'Webhook not found');
    }
    if (details.length > 0) {
      const message = 'The workflow refers to things that do not exist';
      throw new AppError(409, 'WORKFLOW_INVALID', message, { details });
    }
  }

  /** Connects the trigger of the published version. Any previous one is replaced. */
  async function connectTrigger(tx, organizationId, workflowId, { trigger }) {
    if (trigger.type === 'schedule') {
      const { pattern, timezone } = trigger;
      await repository.saveSchedule(tx, { organizationId, workflowId, pattern, timezone });
    } else {
      await repository.deleteSchedule(tx, organizationId, workflowId);
    }
    return { webhookEndpointId: trigger.type === 'webhook' ? trigger.webhookId : null };
  }
  async function disconnectTrigger(tx, organizationId, workflowId) {
    await repository.deleteSchedule(tx, organizationId, workflowId);
    return { webhookEndpointId: null };
  }

  const logChange = (message, organizationId, { id: workflowId, publishedVersion }, userId) =>
    logger.info({ organizationId, workflowId, version: publishedVersion, userId }, message);

  return {
    async create({ organizationId, userId, name, description, definition }) {
      const workflow = await withOrganization(prisma, organizationId, (tx) =>
        repository.create(tx, {
          organizationId,
          name,
          description,
          draftDefinition: definition,
          createdById: userId,
        }),
      );
      logChange('Workflow created', organizationId, workflow, userId);
      return toWorkflow(workflow);
    },

    async list(organizationId, query) {
      const rows = await withOrganization(prisma, organizationId, (tx) =>
        repository.list(tx, organizationId, query),
      );
      const { items, nextCursor } = toPage(rows, query.limit);
      return { items: items.map(toWorkflow), nextCursor };
    },

    async get(organizationId, workflowId) {
      const workflow = await withOrganization(prisma, organizationId, (tx) =>
        repository.find(tx, organizationId, workflowId),
      );
      if (!workflow) throw workflowNotFound();
      return toWorkflow(workflow);
    },

    /** Changes the draft. What is published, and what is running, stays as it is. */
    async update({ organizationId, workflowId, userId, revision, name, description, definition }) {
      const updated = await change(organizationId, workflowId, (tx, workflow) => {
        assertRevision(workflow, revision);
        return repository.update(tx, organizationId, workflowId, {
          name,
          description,
          ...(definition && { draftDefinition: definition }),
          revision: { increment: 1 },
        });
      });
      logChange('Workflow draft changed', organizationId, updated, userId);
      return toWorkflow(updated);
    },

    /** Stops running executions too. History is kept. */
    async remove({ organizationId, workflowId, userId }) {
      let afterCommit;
      const removed = await change(organizationId, workflowId, async (tx) => {
        const trigger = await disconnectTrigger(tx, organizationId, workflowId);
        afterCommit = await workflowExecutionService.cancelAllOf(tx, organizationId, workflowId);
        const data = { ...trigger, status: 'INACTIVE', deletedAt: new Date() };
        return repository.update(tx, organizationId, workflowId, data);
      });
      afterCommit();
      logChange('Workflow deleted', organizationId, removed, userId);
    },

    /** Copies the draft only: the copy is unpublished and inactive. */
    async duplicate({ organizationId, workflowId, userId, name }) {
      const copy = await withOrganization(prisma, organizationId, async (tx) => {
        const source = await repository.find(tx, organizationId, workflowId);
        if (!source) throw workflowNotFound();
        const suffix = ' (copy)';
        return repository.create(tx, {
          organizationId,
          name: name ?? source.name.slice(0, NAME_LENGTH - suffix.length) + suffix,
          description: source.description,
          draftDefinition: source.draftDefinition,
          createdById: userId,
        });
      });
      logChange('Workflow duplicated', organizationId, copy, userId);
      return toWorkflow(copy);
    },

    /**
     * Freezes the draft as a new version. If the workflow is active, new
     * executions use it at once. Publishing an unchanged draft does nothing.
     */
    async publish({ organizationId, workflowId, userId, revision }) {
      const published = await change(organizationId, workflowId, async (tx, workflow) => {
        assertRevision(workflow, revision);
        if (workflow.publishedRevision === workflow.revision) return workflow;
        const { draftDefinition: definition } = workflow;
        if (definition.steps.length === 0) {
          throw new AppError(409, 'WORKFLOW_INVALID', 'A workflow needs at least one step');
        }
        await assertResourcesExist(tx, organizationId, definition);
        const version = (workflow.publishedVersion ?? 0) + 1;
        await repository.createVersion(tx, {
          organizationId,
          workflowId,
          version,
          definition,
          publishedById: userId,
        });
        const isActive = workflow.status === 'ACTIVE';
        return repository.update(tx, organizationId, workflowId, {
          publishedVersion: version,
          publishedRevision: workflow.revision,
          ...(isActive && (await connectTrigger(tx, organizationId, workflowId, definition))),
        });
      });
      logChange('Workflow published', organizationId, published, userId);
      return toWorkflow(published);
    },

    async activate({ organizationId, workflowId, userId }) {
      const active = await change(organizationId, workflowId, async (tx, workflow) => {
        if (workflow.publishedVersion === null) {
          throw new AppError(409, 'WORKFLOW_NOT_PUBLISHED', 'Publish the workflow first');
        }
        const { definition } = await repository.findVersion(
          tx,
          organizationId,
          workflowId,
          workflow.publishedVersion,
        );
        await assertResourcesExist(tx, organizationId, definition);
        const trigger = await connectTrigger(tx, organizationId, workflowId, definition);
        return repository.update(tx, organizationId, workflowId, { ...trigger, status: 'ACTIVE' });
      });
      logChange('Workflow activated', organizationId, active, userId);
      return toWorkflow(active);
    },

    /** Nothing new starts. Executions that are running continue. */
    async deactivate({ organizationId, workflowId, userId }) {
      const inactive = await change(organizationId, workflowId, async (tx) => {
        const trigger = await disconnectTrigger(tx, organizationId, workflowId);
        return repository.update(tx, organizationId, workflowId, { ...trigger, status: 'INACTIVE' });
      });
      logChange('Workflow deactivated', organizationId, inactive, userId);
      return toWorkflow(inactive);
    },
  };
}
