/**
 * Mirrors backend/src/modules/organizations/permissions.js, to hide controls
 * that would fail. The API decides what is allowed.
 */
const ADMIN = new Set([
  'organization:update',
  'member:invite',
  'member:update',
  'member:remove',
  'integration:manage',
  'integration:execute',
  'workflow:manage',
  'workflow:execute',
  'webhook:manage',
]);

export function can(role, permission) {
  if (role === 'OWNER') return ADMIN.has(permission) || permission === 'owner:manage';
  return role === 'ADMIN' && ADMIN.has(permission);
}

export const ROLES = [
  { value: 'OWNER', label: 'Owner', description: 'Everything, including managing other owners' },
  { value: 'ADMIN', label: 'Admin', description: 'Manages workflows, integrations and members' },
  { value: 'MEMBER', label: 'Member', description: 'Sees workflows, integrations and run results' },
];
export const roleLabel = (role) => ROLES.find(({ value }) => value === role)?.label ?? role;
