import { Router } from 'express';
import { organizationAccess } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { createWebhookController } from './webhooks.controller.js';
import {
  createWebhookSchema,
  deliveryListQuery,
  eventListQuery,
  updateWebhookSchema,
  webhookEventParams,
  webhookListQuery,
  webhookParams,
} from './webhooks.schemas.js';

/** Management endpoints. Mounted at /organizations; expects an authenticated request. */
export function webhooksRouter({ services }) {
  const router = Router();
  const controller = createWebhookController(services.webhookService);
  const access = organizationAccess(services.organizationService);
  const manage = (params) => access('webhook:manage', params);

  const collection = '/:organizationId/webhooks';
  const item = `${collection}/:webhookId`;

  router.post(collection, manage(), validate({ body: createWebhookSchema }), controller.create);
  router.get(collection, manage(), validate({ query: webhookListQuery }), controller.list);
  router.get(item, manage(webhookParams), controller.get);
  router.patch(
    item,
    manage(webhookParams),
    validate({ body: updateWebhookSchema }),
    controller.update,
  );
  router.delete(item, manage(webhookParams), controller.remove);
  router.get(
    `${item}/events`,
    manage(webhookParams),
    validate({ query: eventListQuery }),
    controller.listEvents,
  );
  router.get(`${item}/events/:eventId`, manage(webhookEventParams), controller.getEvent);
  router.get(
    `${item}/deliveries`,
    manage(webhookParams),
    validate({ query: deliveryListQuery }),
    controller.listDeliveries,
  );

  return router;
}
