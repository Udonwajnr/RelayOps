import { sendPage } from '../../utils/pagination.js';

export function createWebhookController(webhookService) {
  return {
    async create(req, res) {
      const { params, body } = req.validated;
      res.set('Cache-Control', 'no-store');
      res.status(201).json({ data: await webhookService.create({ ...body, ...params }) });
    },
    async list(req, res) {
      const { params, query } = req.validated;
      sendPage(res, await webhookService.list(params.organizationId, query));
    },
    async get(req, res) {
      const { organizationId, webhookId } = req.validated.params;
      res.json({ data: await webhookService.get(organizationId, webhookId) });
    },
    async update(req, res) {
      const { params, body } = req.validated;
      res.json({ data: await webhookService.update({ ...body, ...params }) });
    },
    async remove(req, res) {
      const { organizationId, webhookId } = req.validated.params;
      await webhookService.remove(organizationId, webhookId);
      res.status(204).end();
    },
    async listEvents(req, res) {
      const { params, query } = req.validated;
      sendPage(res, await webhookService.listEvents(params.organizationId, params.webhookId, query));
    },
    async getEvent(req, res) {
      res.json({ data: await webhookService.getEvent(req.validated.params) });
    },
    async listDeliveries(req, res) {
      const { organizationId, webhookId } = req.validated.params;
      const page = await webhookService.listDeliveries(organizationId, webhookId, req.validated.query);
      sendPage(res, page);
    },
  };
}
