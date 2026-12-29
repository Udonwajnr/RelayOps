import { Router } from 'express';
import { organizationAccess } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { createOrganizationController } from './organizations.controller.js';
import {
  createInvitationSchema,
  createOrganizationSchema,
  invitationParams,
  listQuery,
  memberParams,
  updateMemberSchema,
  updateOrganizationSchema,
} from './organizations.schemas.js';

/** Expects an authenticated request. */
export function organizationsRouter({ organizationService, invitationService }) {
  const router = Router();
  const controller = createOrganizationController({ organizationService, invitationService });
  const access = organizationAccess(organizationService);

  router.post('/', validate({ body: createOrganizationSchema }), controller.create);
  router.get('/', validate({ query: listQuery }), controller.list);

  router.get('/:organizationId', access('organization:read'), controller.get);
  router.patch(
    '/:organizationId',
    access('organization:update'),
    validate({ body: updateOrganizationSchema }),
    controller.update,
  );

  router.get(
    '/:organizationId/members',
    access('member:read'),
    validate({ query: listQuery }),
    controller.listMembers,
  );
  router.patch(
    '/:organizationId/members/:memberId',
    access('member:update', memberParams),
    validate({ body: updateMemberSchema }),
    controller.updateMember,
  );
  // Members may remove themselves, so the service decides who may remove whom.
  router.delete(
    '/:organizationId/members/:memberId',
    access('member:read', memberParams),
    controller.removeMember,
  );

  router.post(
    '/:organizationId/invitations',
    access('member:invite'),
    validate({ body: createInvitationSchema }),
    controller.invite,
  );
  router.get(
    '/:organizationId/invitations',
    access('member:invite'),
    validate({ query: listQuery }),
    controller.listInvitations,
  );
  router.post(
    '/:organizationId/invitations/:invitationId/resend',
    access('member:invite', invitationParams),
    controller.resendInvitation,
  );
  router.delete(
    '/:organizationId/invitations/:invitationId',
    access('member:invite', invitationParams),
    controller.cancelInvitation,
  );

  return router;
}
