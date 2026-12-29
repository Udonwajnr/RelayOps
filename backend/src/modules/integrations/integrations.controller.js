import { sendPage } from '../../utils/pagination.js';

export function createIntegrationController({ integrationService, executionService }) {
  const caller = (req) => ({
    organizationId: req.validated.params.organizationId,
    integrationId: req.validated.params.integrationId,
    userId: req.user.id,
    requestId: req.id,
  });

  return {
    async listConnectors(req, res) {
      res.json({ data: await integrationService.listConnectors() });
    },
    async create(req, res) {
      const data = await integrationService.create({ ...req.validated.body, ...caller(req) });
      res.status(201).json({ data });
    },
    async list(req, res) {
      const { params, query } = req.validated;
      sendPage(res, await integrationService.list(params.organizationId, query));
    },
    async get(req, res) {
      const { organizationId, integrationId } = req.validated.params;
      res.json({ data: await integrationService.get(organizationId, integrationId) });
    },
    async update(req, res) {
      const { params, body } = req.validated;
      res.json({ data: await integrationService.update({ ...body, ...params }) });
    },
    async remove(req, res) {
      const { organizationId, integrationId } = req.validated.params;
      await integrationService.remove(organizationId, integrationId);
      res.status(204).end();
    },
    async setCredentials(req, res) {
      const { params, body } = req.validated;
      res.json({ data: await integrationService.setCredentials({ ...params, credentials: body }) });
    },
    async revokeCredentials(req, res) {
      const { organizationId, integrationId } = req.validated.params;
      await integrationService.revokeCredentials(organizationId, integrationId);
      res.status(204).end();
    },
    async test(req, res) {
      const { execution } = await executionService.test(caller(req));
      res.json({ data: execution });
    },
    async execute(req, res) {
      const { body: input, headers } = req.validated;
      const idempotencyKey = headers['idempotency-key'];
      const { replayed, execution, response } = await executionService.execute({
        ...caller(req),
        input,
        idempotencyKey,
      });
      res.set('Cache-Control', 'no-store');
      res.status(replayed ? 200 : 201).json({ data: { execution, response }, meta: { replayed } });
    },
    async enqueue(req, res) {
      const { body, headers } = req.validated;
      const { replayed, job } = await executionService.enqueue({
        ...caller(req),
        input: body.request,
        runAt: body.runAt,
        idempotencyKey: headers['idempotency-key'],
      });
      res.status(replayed ? 200 : 202).json({ data: job, meta: { replayed } });
    },
    async listExecutions(req, res) {
      const { params, query } = req.validated;
      sendPage(res, await executionService.list(params.organizationId, query));
    },
    async getExecution(req, res) {
      const { organizationId, executionId } = req.validated.params;
      res.json({ data: await executionService.get(organizationId, executionId) });
    },
  };
}
