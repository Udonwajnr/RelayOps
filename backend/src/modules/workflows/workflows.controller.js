import { sendPage } from '../../utils/pagination.js';

export function createWorkflowController({ workflowService, workflowExecutionService }) {
  const target = (req) => ({
    organizationId: req.validated.query.organizationId,
    workflowId: req.validated.params.workflowId,
    userId: req.user.id,
  });
  /** For actions that take a workflow and return its new state. */
  const respondWith = (action, status = 200) => async (req, res) => {
    const data = await action({ ...req.validated.body, ...target(req) });
    res.status(status).json({ data });
  };

  return {
    async create(req, res) {
      const { query, body } = req.validated;
      const { organizationId } = query;
      const data = await workflowService.create({ ...body, organizationId, userId: req.user.id });
      res.status(201).json({ data });
    },
    async list(req, res) {
      const { organizationId, ...query } = req.validated.query;
      sendPage(res, await workflowService.list(organizationId, query));
    },
    async get(req, res) {
      const { organizationId, workflowId } = target(req);
      res.json({ data: await workflowService.get(organizationId, workflowId) });
    },
    update: respondWith(workflowService?.update),
    async remove(req, res) {
      await workflowService.remove(target(req));
      res.status(204).end();
    },
    duplicate: respondWith(workflowService?.duplicate, 201),
    publish: respondWith(workflowService?.publish),
    activate: respondWith(workflowService?.activate),
    deactivate: respondWith(workflowService?.deactivate),

    async execute(req, res) {
      const { replayed, execution } = await workflowExecutionService.execute({
        ...target(req),
        input: req.validated.body.input,
        idempotencyKey: req.validated.headers['idempotency-key'],
        requestId: req.id,
      });
      res.status(replayed ? 200 : 202).json({ data: execution, meta: { replayed } });
    },
    async listExecutions(req, res) {
      const { organizationId, ...query } = req.validated.query;
      const { workflowId } = req.validated.params;
      sendPage(res, await workflowExecutionService.list(organizationId, workflowId, query));
    },
    async getExecution(req, res) {
      const { params, query } = req.validated;
      const { organizationId } = query;
      const { role } = req.membership;
      const data = await workflowExecutionService.get(organizationId, params.executionId, role);
      res.set('Cache-Control', 'no-store');
      res.json({ data });
    },
    async cancelExecution(req, res) {
      const { params, query } = req.validated;
      const { organizationId } = query;
      res.json({ data: await workflowExecutionService.cancel(organizationId, params.executionId) });
    },
  };
}
