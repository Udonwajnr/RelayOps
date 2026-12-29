import { sendPage } from '../../utils/pagination.js';

export function createJobController({ jobService, scheduleService }) {
  return {
    async list(req, res) {
      const { organizationId, ...query } = req.validated.query;
      sendPage(res, await jobService.list(organizationId, query));
    },
    async get(req, res) {
      const { params, query } = req.validated;
      res.json({ data: await jobService.get(query.organizationId, params.jobId) });
    },
    async cancel(req, res) {
      const { params, query } = req.validated;
      res.json({ data: await jobService.cancel(query.organizationId, params.jobId) });
    },
    async health(req, res) {
      res.set('Cache-Control', 'no-store');
      res.json({ data: await jobService.health(req.validated.query.organizationId) });
    },
    async createSchedule(req, res) {
      const { params, body } = req.validated;
      const { request: input, ...schedule } = body;
      const data = await scheduleService.create({ ...params, ...schedule, input, userId: req.user.id });
      res.status(201).json({ data });
    },
    async listSchedules(req, res) {
      const { params, query } = req.validated;
      sendPage(res, await scheduleService.list(params.organizationId, query));
    },
    async removeSchedule(req, res) {
      const { organizationId, scheduleId } = req.validated.params;
      await scheduleService.remove(organizationId, scheduleId);
      res.status(204).end();
    },
  };
}
