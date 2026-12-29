import { setTimeout as sleep } from 'node:timers/promises';

const FAILED = new Set(['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled', 'deactivated']);

/** The few calls to https://api-docs.render.com that a deployment needs. */
export function createRenderClient({
  apiKey,
  baseUrl = 'https://api.render.com/v1',
  pollMs = 5000,
  // Render itself gives up on an instance that is not healthy after 15 minutes.
  timeoutMs = 20 * 60_000,
}) {
  async function call(method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Render answered ${res.status} to ${method} ${path}`);
    return text ? JSON.parse(text) : null;
  }

  const list = async (serviceId, query) =>
    (await call('GET', `/services/${serviceId}/deploys?${query}`)).map((entry) => entry.deploy);

  /** Starts a deploy and returns its ID. Render may queue it and answer without one. */
  async function start(serviceId, path, body) {
    const [before] = await list(serviceId, 'limit=1');
    const deploy = await call('POST', `/services/${serviceId}/${path}`, body);
    if (deploy?.id) return deploy.id;
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const [newest] = await list(serviceId, 'limit=1');
      if (newest && newest.id !== before?.id) return newest.id;
      await sleep(pollMs);
    }
    throw new Error(`Render queued a deploy of ${serviceId}, but it never appeared`);
  }

  return {
    /** The ID of the deploy that is serving now, or undefined. */
    liveDeploy: async (serviceId) => (await list(serviceId, 'status=live&limit=1'))[0]?.id,
    deployImage: (serviceId, imageUrl) => start(serviceId, 'deploys', { imageUrl }),
    rollBackTo: (serviceId, deployId) => start(serviceId, 'rollback', { deployId }),

    /** Resolves when the deploy is live. A failed poll is not a failed deploy. */
    async waitUntilLive(serviceId, deployId) {
      const deadline = Date.now() + timeoutMs;
      let status = 'unknown';
      while (Date.now() < deadline) {
        try {
          ({ status } = await call('GET', `/services/${serviceId}/deploys/${deployId}`));
        } catch (err) {
          status = err.message;
        }
        if (status === 'live') return;
        if (FAILED.has(status)) throw new Error(`Deploy ${deployId} ended as ${status}`);
        await sleep(pollMs);
      }
      throw new Error(`Deploy ${deployId} was not live in time, last status: ${status}`);
    },
  };
}
