import { dataOf, del, get, getAll, patch, post } from '../api-client';

const at = (organizationId, rest = '') => `/organizations/${organizationId}${rest}`;

export const listOrganizations = (options) => getAll('/organizations', options);
export const createOrganization = (body) => post('/organizations', body).then(dataOf);
export const updateOrganization = (id, body) => patch(at(id), body).then(dataOf);

export const listMembers = (id, query, options) => get(at(id, '/members'), { ...options, query });
export const updateMember = (id, memberId, body) =>
  patch(at(id, `/members/${memberId}`), body).then(dataOf);
export const removeMember = (id, memberId) => del(at(id, `/members/${memberId}`));

export const listInvitations = (id, query, options) =>
  get(at(id, '/invitations'), { ...options, query });
export const createInvitation = (id, body) => post(at(id, '/invitations'), body).then(dataOf);
export const resendInvitation = (id, invitationId) =>
  post(at(id, `/invitations/${invitationId}/resend`)).then(dataOf);
export const cancelInvitation = (id, invitationId) => del(at(id, `/invitations/${invitationId}`));
export const acceptInvitation = (token) => post('/invitations/accept', { token }).then(dataOf);
