import { dataOf, del, getAll, patch, post } from '../api-client';

const at = (organizationId, rest = '') => `/organizations/${organizationId}/webhooks${rest}`;

export const listWebhooks = (organizationId, options) => getAll(at(organizationId), options);
export const createWebhook = (organizationId, body) => post(at(organizationId), body).then(dataOf);
export const updateWebhook = (organizationId, id, body) =>
  patch(at(organizationId, `/${id}`), body).then(dataOf);
export const deleteWebhook = (organizationId, id) => del(at(organizationId, `/${id}`));
