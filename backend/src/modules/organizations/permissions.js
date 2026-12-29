import { AppError } from '../../utils/app-error.js';

const MEMBER = ['organization:read', 'member:read', 'integration:read', 'job:read', 'workflow:read'];
const ADMIN = [
  ...MEMBER,
  'organization:update',
  'member:invite',
  'member:update',
  'member:remove',
  'integration:manage',
  // Running a request uses the organization's credentials with any input.
  'integration:execute',
  'job:manage',
  'workflow:manage',
  // Includes cancelling, and seeing the data that executions process.
  'workflow:execute',
  // Includes reading events, whose bodies may hold customer data.
  'webhook:manage',
];
const OWNER = [...ADMIN, 'owner:manage'];

const ROLE_PERMISSIONS = {
  MEMBER: new Set(MEMBER),
  ADMIN: new Set(ADMIN),
  OWNER: new Set(OWNER),
};

/** Unknown roles have no permissions. */
export function can(role, permission) {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function assertCan(role, permission) {
  if (!can(role, permission)) {
    throw new AppError(403, 'FORBIDDEN', 'Your role does not allow this action');
  }
}
