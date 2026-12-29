import { BaseConnector } from './base-connector.js';

export function createConnectorRegistry(connectors) {
  const byKey = new Map();
  for (const connector of connectors) {
    if (!(connector instanceof BaseConnector)) throw new Error('Connectors must extend BaseConnector');
    const { key, name, description } = connector;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key ?? '') || !name || !description) {
      throw new Error(`Connector ${connector.constructor.name} needs a key, name and description`);
    }
    if (byKey.has(key)) throw new Error(`Connector "${key}" is registered twice`);
    byKey.set(key, connector);
  }

  return {
    get: (key) => byKey.get(key),
    list: () => [...byKey.values()],
  };
}
