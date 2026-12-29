/**
 * node scripts/deploy/cli.js deploy   <environment> --version <v> --api-image <ref> --worker-image <ref>
 * node scripts/deploy/cli.js verify   <environment> [--version <v>] [--with-frontend]
 * node scripts/deploy/cli.js rollback <environment> --api-deploy <id> --worker-deploy <id>
 * Secrets come from the environment: METRICS_TOKEN, and RENDER_API_KEY except for verify.
 */
import { parseArgs } from 'node:util';
import { deployBackend, rollBack } from './backend.js';
import { loadTarget, requireSecret } from './config.js';
import { createRenderClient } from './render-client.js';
import { verifyDeployment } from './verify.js';

const text = { type: 'string' };

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      version: text,
      'api-image': text,
      'worker-image': text,
      'api-deploy': text,
      'worker-deploy': text,
      'with-frontend': { type: 'boolean' },
    },
  });
  const [command, environment] = positionals;
  const need = (name) => {
    if (!values[name]) throw new Error(`--${name} is required`);
    return values[name];
  };
  const commands = { deploy, verify, rollback };
  if (!Object.hasOwn(commands, command ?? '')) throw new Error('Use deploy, verify or rollback');

  const target = await loadTarget(environment);
  const verification = {
    apiUrl: target.apiUrl,
    frontendUrl: target.frontendUrl,
    token: requireSecret('METRICS_TOKEN'),
    version: values.version,
    withFrontend: values['with-frontend'],
  };
  const render = () => createRenderClient({ apiKey: requireSecret('RENDER_API_KEY') });
  return commands[command]();

  function deploy() {
    need('version');
    const images = { api: need('api-image'), worker: need('worker-image') };
    return deployBackend({ render: render(), target, images, verification });
  }
  function verify() {
    return verifyDeployment(verification);
  }
  async function rollback() {
    const steps = [
      { name: 'api', serviceId: target.render.apiServiceId, previous: need('api-deploy') },
      { name: 'worker', serviceId: target.render.workerServiceId, previous: need('worker-deploy') },
    ];
    return (await rollBack({ render: render(), steps })) && verifyDeployment(verification);
  }
}

try {
  if (!(await main())) process.exitCode = 1;
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
