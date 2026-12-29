import { z } from 'zod';
import { withOrganization } from '../../database/access-context.js';
import { isUniqueViolation } from '../../database/client.js';
import { OutboundError } from '../../outbound/outbound-error.js';
import { AppError } from '../../utils/app-error.js';
import { toPage } from '../../utils/pagination.js';
import { credentialContext } from '../../utils/secret-box.js';
import { integrationsRepository as repository } from './integrations.repository.js';

export const integrationNotFound = () =>
  new AppError(404, 'NOT_FOUND', 'Integration not found');

const invalid = (part, issues) =>
  new AppError(400, 'VALIDATION_ERROR', 'The request is invalid', {
    details: issues.map(({ path, message }) => ({
      in: 'body',
      field: [part, ...path].join('.'),
      message,
    })),
  });

const toIntegration = (row) => ({
  id: row.id,
  connector: row.connectorKey,
  name: row.name,
  config: row.config,
  enabled: row.status === 'ACTIVE',
  connectionStatus: row.connectionStatus,
  lastTestedAt: row.lastTestedAt,
  credentials: {
    type: row.authType,
    configured: row.credential !== null,
    updatedAt: row.credential?.updatedAt ?? null,
    expiresAt: row.credential?.expiresAt ?? null,
  },
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

async function rejectDuplicateName(work) {
  try {
    return await work();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError(409, 'CONFLICT', 'An integration with this name already exists');
    }
    throw err;
  }
}

export function createIntegrationService({ prisma, connectors, httpClient, secretBox }) {
  /** Validates settings and refuses base URLs that could never be called. */
  function parseConfig(connector, input) {
    const result = connector.configSchema.safeParse(input);
    if (!result.success) throw invalid('config', result.error.issues);
    try {
      httpClient.assertUrlAllowed(new URL(connector.getBaseUrl(result.data)));
    } catch (err) {
      if (!(err instanceof OutboundError)) throw err;
      throw invalid('config', [{ path: ['baseUrl'], message: err.message }]);
    }
    return result.data;
  }

  /** Runs a change on an existing integration, one at a time. */
  function change(organizationId, integrationId, work) {
    return withOrganization(prisma, organizationId, async (tx) => {
      await repository.lock(tx, organizationId, integrationId);
      const current = await repository.find(tx, organizationId, integrationId);
      if (!current) throw integrationNotFound();
      return work(tx, current);
    });
  }

  return {
    async listConnectors() {
      const enabled = await repository.listConnectors(prisma);
      return enabled
        .filter(({ key }) => connectors.get(key))
        .map(({ key }) => {
          const { name, description, authTypes, configSchema } = connectors.get(key);
          return {
            key,
            name,
            description,
            authTypes,
            configSchema: z.toJSONSchema(configSchema, { io: 'input' }),
          };
        });
    },

    async create({ organizationId, userId, connector: key, name, config }) {
      const connector = connectors.get(key);
      if (!connector || !(await repository.isConnectorEnabled(prisma, key))) {
        throw new AppError(400, 'UNKNOWN_CONNECTOR', 'This connector is not available');
      }
      const data = {
        organizationId,
        connectorKey: key,
        name,
        config: parseConfig(connector, config),
        createdById: userId,
      };
      const row = await rejectDuplicateName(() =>
        withOrganization(prisma, organizationId, (tx) => repository.create(tx, data)),
      );
      return toIntegration(row);
    },

    async list(organizationId, page) {
      const rows = await withOrganization(prisma, organizationId, (tx) =>
        repository.list(tx, organizationId, page),
      );
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(toIntegration), nextCursor };
    },

    async get(organizationId, integrationId) {
      const row = await withOrganization(prisma, organizationId, (tx) =>
        repository.find(tx, organizationId, integrationId),
      );
      if (!row) throw integrationNotFound();
      return toIntegration(row);
    },

    async update({ organizationId, integrationId, name, config: input, enabled }) {
      const row = await rejectDuplicateName(() =>
        change(organizationId, integrationId, async (tx, current) => {
          const data = {
            name,
            ...(enabled !== undefined && { status: enabled ? 'ACTIVE' : 'DISABLED' }),
          };
          if (input !== undefined) {
            const connector = connectors.get(current.connectorKey);
            if (!connector) throw new AppError(409, 'CONNECTOR_UNAVAILABLE', 'This connector is not available');
            data.config = parseConfig(connector, input);
            data.connectionStatus = 'UNTESTED';
            const originOf = (config) => new URL(connector.getBaseUrl(config)).origin;
            // Otherwise someone who may not see a secret could have it sent to
            // a server they control.
            if (originOf(data.config) !== originOf(current.config)) {
              await repository.deleteCredential(tx, organizationId, integrationId);
            }
          }
          return repository.update(tx, organizationId, integrationId, data);
        }),
      );
      return toIntegration(row);
    },

    /** Erases the credentials at once and keeps the execution history. */
    async remove(organizationId, integrationId) {
      await change(organizationId, integrationId, async (tx) => {
        await repository.deleteCredential(tx, organizationId, integrationId);
        await repository.deleteSchedules(tx, organizationId, integrationId);
        await repository.update(tx, organizationId, integrationId, {
          deletedAt: new Date(),
          status: 'DISABLED',
        });
      });
    },

    async setCredentials({ organizationId, integrationId, credentials }) {
      const { type, expiresAt = null, ...secret } = credentials;
      const row = await change(organizationId, integrationId, async (tx, current) => {
        const connector = connectors.get(current.connectorKey);
        if (!connector?.authTypes.includes(type)) {
          throw invalid('type', [{ path: [], message: 'Not supported by this connector' }]);
        }
        if (type === 'NONE') {
          await repository.deleteCredential(tx, organizationId, integrationId);
        } else {
          const context = credentialContext({ organizationId, integrationId });
          const encrypted = secretBox.encrypt(secret, context);
          await repository.saveCredential(tx, organizationId, integrationId, {
            ...encrypted,
            expiresAt,
          });
        }
        return repository.update(tx, organizationId, integrationId, {
          authType: type,
          connectionStatus: 'UNTESTED',
        });
      });
      return toIntegration(row);
    },

    /**
     * Erases the stored secret. The type stays, so requests are refused until
     * new credentials are set, rather than being sent without any.
     */
    async revokeCredentials(organizationId, integrationId) {
      await change(organizationId, integrationId, async (tx) => {
        await repository.deleteCredential(tx, organizationId, integrationId);
        await repository.update(tx, organizationId, integrationId, { connectionStatus: 'UNTESTED' });
      });
    },
  };
}
