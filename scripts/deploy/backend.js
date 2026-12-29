import { verifyDeployment } from './verify.js';

/**
 * Rolls services back to earlier deploys, the API first: the older worker must
 * not meet jobs that the newer API still creates. The database stays as it is.
 */
export async function rollBack({ render, steps, log = console.log }) {
  let isComplete = true;
  for (const { name, serviceId, previous } of steps) {
    if (!previous) {
      log(`${name}: no earlier deploy to return to. It needs manual attention`);
      isComplete = false;
      continue;
    }
    try {
      log(`${name}: rolling back to ${previous}`);
      await render.waitUntilLive(serviceId, await render.rollBackTo(serviceId, previous));
      log(`${name}: rolled back`);
    } catch (err) {
      log(`${name}: rollback failed, it needs manual attention. ${err.message}`);
      isComplete = false;
    }
  }
  return isComplete;
}

/**
 * Deploys the worker, then the API, then checks both. The worker is first
 * because it must understand a new kind of job before the API creates one.
 * Returns whether the new version is running; otherwise it was rolled back.
 */
export async function deployBackend({ render, target, images, verification, log = console.log }) {
  const services = [
    { name: 'worker', serviceId: target.render.workerServiceId, image: images.worker },
    { name: 'api', serviceId: target.render.apiServiceId, image: images.api },
  ];
  for (const service of services) service.previous = await render.liveDeploy(service.serviceId);

  const replaced = [];
  try {
    for (const service of services) {
      log(`${service.name}: deploying ${service.image}`);
      const deployId = await render.deployImage(service.serviceId, service.image);
      // Before waiting: a deploy that is lost from sight may still go live.
      replaced.unshift(service);
      await render.waitUntilLive(service.serviceId, deployId);
      log(`${service.name}: ${deployId} is live`);
    }
    if (await verifyDeployment({ ...verification, log })) return true;
    log('The new version is running but not healthy');
  } catch (err) {
    log(`Deployment failed: ${err.message}`);
  }

  // Render keeps the previous deploy running if a new one never became healthy.
  const steps = [];
  for (const service of replaced) {
    const live = await render.liveDeploy(service.serviceId).catch(() => undefined);
    if (live && live === service.previous) log(`${service.name}: still runs ${live}`);
    else steps.push(service);
  }
  const isComplete = await rollBack({ render, steps, log });
  log(isComplete ? 'The previous version is running again' : 'ROLLBACK INCOMPLETE, see docs/ROLLBACK.md');
  return false;
}
