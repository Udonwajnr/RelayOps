import { assertCan } from '../modules/organizations/permissions.js';
import { organizationParams } from '../modules/organizations/organizations.schemas.js';
import { AppError } from '../utils/app-error.js';
import { validate } from './validate.js';

/**
 * Resolves the caller's membership of the organization in the request and sets
 * req.membership. Non-members get the same 404 as for an unknown organization,
 * so organization IDs cannot be probed.
 */
export function requireMembership(organizationService) {
  return async (req, res, next) => {
    const { params, query } = req.validated;
    const organizationId = params?.organizationId ?? query.organizationId;
    const membership = await organizationService.findMembership(req.user.id, organizationId);
    if (!membership) throw new AppError(404, 'NOT_FOUND', 'Organization not found');
    req.membership = membership;
    next();
  };
}

/** Must run after requireMembership. */
export function requirePermission(permission) {
  return (req, res, next) => {
    assertCan(req.membership.role, permission);
    next();
  };
}

/**
 * Returns a function that builds the guard for a route below an organization ID.
 * Every such route must start with it, so that membership is established before
 * permissions are checked or input is examined.
 */
export function organizationAccess(organizationService) {
  return (permission, params = organizationParams) => [
    validate({ params }),
    requireMembership(organizationService),
    requirePermission(permission),
  ];
}

/**
 * The same guard for routes that name the organization in the query string.
 * `schemas` must require `organizationId` in its query schema.
 */
export function queryOrganizationAccess(organizationService) {
  return (permission, schemas) => [
    validate(schemas),
    requireMembership(organizationService),
    requirePermission(permission),
  ];
}
