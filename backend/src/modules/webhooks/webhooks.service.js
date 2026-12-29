import { createHash } from 'node:crypto';
import { withOrganization } from '../../database/access-context.js';
import { AppError } from '../../utils/app-error.js';
import { toPage } from '../../utils/pagination.js';
import { webhookSecretContext } from '../../utils/secret-box.js';
import { generateToken, hashToken } from '../../utils/secure-token.js';
import { verifySignature } from './signatures.js';
import { webhooksRepository as repository } from './webhooks.repository.js';

const webhookNotFound = () => new AppError(404, 'NOT_FOUND', 'Webhook not found');

/** PostgreSQL text cannot hold invalid UTF-8 or NUL, and neither can JSON. */
function decodeBody(body) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
    return text.includes('\0') ? null : text;
  } catch {
    return null;
  }
}

function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function dedupeKeyOf({ verification, headers, body, payload }) {
  const { eventId } = verification;
  const id = eventId?.in === 'header' ? headers[eventId.name] : payload?.[eventId?.name];
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  // Hashing gives any ID a fixed length. The prefixes keep the two kinds apart.
  const hasId = (typeof id === 'string' && id !== '') || typeof id === 'number';
  return hasId ? `id:${hash(String(id))}` : `body:${hash(body)}`;
}

/**
 * `eventHandlers` are functions called with `{ organizationId, webhookId, event }`
 * for each event. They return whether they used the event. Delivery is at least
 * once, so a handler must use `event.id` to recognise a repeat.
 */
export function createWebhookService({ prisma, secretBox, jobService, eventHandlers = [], logger }) {
  const encryptSecret = (secret, { organizationId, tokenHash }) => {
    const context = webhookSecretContext({ organizationId, tokenHash });
    const { ciphertext, keyVersion } = secretBox.encrypt(secret, context);
    return { secretCiphertext: ciphertext, keyVersion };
  };

  async function assertExists(tx, organizationId, webhookId) {
    const endpoint = await repository.find(tx, organizationId, webhookId);
    if (!endpoint) throw webhookNotFound();
    return endpoint;
  }

  return {
    /** The URL path, and a generated secret, are returned here and never again. */
    async create({ organizationId, integrationId, name, verification, signingSecret }) {
      const token = generateToken();
      const tokenHash = hashToken(token);
      const secret = signingSecret ?? generateToken();
      const endpoint = await withOrganization(prisma, organizationId, async (tx) => {
        if (!(await repository.integrationExists(tx, organizationId, integrationId))) {
          throw new AppError(404, 'NOT_FOUND', 'Integration not found');
        }
        return repository.create(tx, {
          organizationId,
          integrationId,
          name,
          verification,
          tokenHash,
          ...encryptSecret(secret, { organizationId, tokenHash }),
        });
      });
      return {
        ...endpoint,
        path: `/hooks/${token}`,
        ...(!signingSecret && { signingSecret: secret }),
      };
    },

    async list(organizationId, query) {
      const rows = await withOrganization(prisma, organizationId, (tx) =>
        repository.list(tx, organizationId, query),
      );
      return toPage(rows, query.limit);
    },

    async get(organizationId, webhookId) {
      const { tokenHash: _, ...endpoint } = await withOrganization(prisma, organizationId, (tx) =>
        assertExists(tx, organizationId, webhookId),
      );
      return endpoint;
    },

    update({ organizationId, webhookId, signingSecret, ...changes }) {
      return withOrganization(prisma, organizationId, async (tx) => {
        const { tokenHash } = await assertExists(tx, organizationId, webhookId);
        return repository.update(tx, organizationId, webhookId, {
          ...changes,
          ...(signingSecret && encryptSecret(signingSecret, { organizationId, tokenHash })),
        });
      });
    },

    /** Also removes the endpoint's events and deliveries. */
    async remove(organizationId, webhookId) {
      const removed = await withOrganization(prisma, organizationId, (tx) =>
        repository.remove(tx, organizationId, webhookId),
      );
      if (!removed) throw webhookNotFound();
    },

    async listEvents(organizationId, webhookId, query) {
      const rows = await withOrganization(prisma, organizationId, async (tx) => {
        await assertExists(tx, organizationId, webhookId);
        return repository.listEvents(tx, organizationId, webhookId, query);
      });
      return toPage(rows, query.limit);
    },

    async getEvent({ organizationId, webhookId, eventId }) {
      const event = await withOrganization(prisma, organizationId, (tx) =>
        repository.findEvent(tx, organizationId, webhookId, eventId),
      );
      if (!event) throw new AppError(404, 'NOT_FOUND', 'Webhook event not found');
      return event;
    },

    async listDeliveries(organizationId, webhookId, query) {
      const rows = await withOrganization(prisma, organizationId, async (tx) => {
        await assertExists(tx, organizationId, webhookId);
        return repository.listDeliveries(tx, organizationId, webhookId, query);
      });
      return toPage(rows, query.limit);
    },

    /**
     * Verifies and records an incoming request. Nothing in it is interpreted
     * before the signature is confirmed. A new event is stored together with
     * the job that processes it, so the sender never waits for processing.
     */
    async receive({ token, headers, body, requestId }) {
      const tokenHash = hashToken(token);
      const organizationId = await repository.findOrganizationId(prisma, tokenHash);
      if (!organizationId) throw webhookNotFound();

      const result = await withOrganization(prisma, organizationId, async (tx) => {
        const endpoint = await repository.findForReceiving(tx, organizationId, tokenHash);
        if (!endpoint) return null;
        const delivery = {
          organizationId,
          endpointId: endpoint.id,
          bodyBytes: body.length,
          requestId,
        };

        const { verification, secretCiphertext: ciphertext, keyVersion } = endpoint;
        const context = webhookSecretContext({ organizationId, tokenHash });
        const secret = secretBox.decrypt({ ciphertext, keyVersion }, context);
        const failureReason = verifySignature({ verification, secret, headers, body });
        if (failureReason) {
          await repository.recordDelivery(tx, { ...delivery, outcome: 'REJECTED', failureReason });
          return { endpointId: endpoint.id, outcome: 'REJECTED', failureReason };
        }

        const text = decodeBody(body);
        const payload = text === null ? null : parseObject(text);
        // Authentic but unusable events are kept as failed, so they can be found.
        // The sender still gets a success: sending the same bytes again cannot help.
        const { event, isNew } = await repository.recordEvent(tx, {
          organizationId,
          endpointId: endpoint.id,
          dedupeKey: dedupeKeyOf({ verification, headers, body, payload }),
          headers: {
            contentType: headers['content-type'] ?? null,
            userAgent: headers['user-agent'] ?? null,
          },
          body: text ?? '',
          ...(payload === null && { status: 'FAILED', failureReason: 'INVALID_PAYLOAD' }),
        });
        const outcome = isNew ? 'ACCEPTED' : 'DUPLICATE';
        if (isNew && payload !== null) {
          await jobService.enqueue(tx, {
            type: 'webhook.process',
            organizationId,
            integrationId: endpoint.integrationId,
            webhookEventId: event.id,
            requestId,
          });
        }
        await repository.recordDelivery(tx, { ...delivery, eventId: event.id, outcome });
        return { endpointId: endpoint.id, outcome, eventId: event.id, eventStatus: event.status };
      });

      if (!result) throw webhookNotFound();
      const { outcome } = result;
      logger[outcome === 'REJECTED' ? 'warn' : 'info'](
        { requestId, organizationId, ...result },
        'Webhook received',
      );
      // The reason is recorded for the organization, not told to the sender.
      if (outcome === 'REJECTED') {
        throw new AppError(401, 'INVALID_SIGNATURE', 'The request could not be verified');
      }
      return { status: outcome.toLowerCase() };
    },

    /**
     * Hands a stored event to every handler. If none used it, it stays RECEIVED
     * instead of claiming otherwise.
     */
    async processEvent({ organizationId, eventId }) {
      const stored = await withOrganization(prisma, organizationId, (tx) =>
        repository.findEventForProcessing(tx, organizationId, eventId),
      );
      if (!stored) throw new AppError(404, 'NOT_FOUND', 'Webhook event not found');
      if (stored.status !== 'RECEIVED') return;
      const { endpointId: webhookId, body, ...event } = stored;
      const call = { organizationId, webhookId, event: { ...event, payload: JSON.parse(body) } };
      let isUsed = false;
      for (const handle of eventHandlers) isUsed = (await handle(call)) || isUsed;
      if (!isUsed) return;
      await withOrganization(prisma, organizationId, (tx) =>
        repository.finishEvent(tx, organizationId, eventId, { status: 'PROCESSED' }),
      );
    },

    /** Joins the transaction that records the final failure of the job. */
    failEvent: (tx, { organizationId, eventId }) =>
      repository.finishEvent(tx, organizationId, eventId, {
        status: 'FAILED',
        failureReason: 'PROCESSING_FAILED',
      }),
  };
}
