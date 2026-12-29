import { sendPage } from '../../utils/pagination.js';

export function createOrganizationController({ organizationService, invitationService }) {
  return {
    async create(req, res) {
      const data = await organizationService.create(req.user.id, req.validated.body);
      res.status(201).json({ data });
    },
    async list(req, res) {
      sendPage(res, await organizationService.list(req.user.id, req.validated.query));
    },
    async get(req, res) {
      const { organizationId } = req.validated.params;
      res.json({ data: await organizationService.get(organizationId, req.membership.role) });
    },
    async update(req, res) {
      const { params, body } = req.validated;
      const { role } = req.membership;
      res.json({ data: await organizationService.update(params.organizationId, role, body) });
    },
    async listMembers(req, res) {
      const { params, query } = req.validated;
      sendPage(res, await organizationService.listMembers(params.organizationId, query));
    },
    async updateMember(req, res) {
      const { params, body } = req.validated;
      const change = { ...params, actorId: req.user.id, role: body.role };
      res.json({ data: await organizationService.updateMemberRole(change) });
    },
    async removeMember(req, res) {
      await organizationService.removeMember({ ...req.validated.params, actorId: req.user.id });
      res.status(204).end();
    },
    async invite(req, res) {
      const { params, body } = req.validated;
      const data = await invitationService.create({
        ...body,
        organizationId: params.organizationId,
        invitedById: req.user.id,
      });
      res.set('Cache-Control', 'no-store');
      res.status(201).json({ data });
    },
    async listInvitations(req, res) {
      const { params, query } = req.validated;
      sendPage(res, await invitationService.list(params.organizationId, query));
    },
    async resendInvitation(req, res) {
      const data = await invitationService.resend(req.validated.params);
      res.set('Cache-Control', 'no-store');
      res.json({ data });
    },
    async cancelInvitation(req, res) {
      await invitationService.cancel(req.validated.params);
      res.status(204).end();
    },
  };
}
