import { readFile } from 'node:fs/promises';

const DIRECTORY = new URL('../../infrastructure/deploy/', import.meta.url);

/** Reads infrastructure/deploy/<name>.json, which holds no secrets. */
export async function loadTarget(name, directory = DIRECTORY) {
  if (!/^[a-z][a-z0-9-]*$/.test(name ?? '')) throw new Error('Name the environment, for example: production');
  const target = JSON.parse(await readFile(new URL(`${name}.json`, directory), 'utf8'));
  if (!target.enabled) {
    throw new Error(`infrastructure/deploy/${name}.json is not enabled. Fill it in first, see docs/DEPLOYMENT.md`);
  }
  for (const key of ['apiUrl', 'frontendUrl']) {
    const url = new URL(target[key]);
    if (url.protocol !== 'https:') throw new Error(`${name}: ${key} must use https`);
    target[key] = url.origin;
  }
  for (const key of ['apiServiceId', 'workerServiceId']) {
    if (!/^[\w-]+$/.test(target.render?.[key] ?? '')) throw new Error(`${name}: render.${key} is missing`);
  }
  return target;
}

export function requireSecret(name, env = process.env) {
  if (!env[name]) throw new Error(`The environment variable ${name} is required`);
  return env[name];
}
