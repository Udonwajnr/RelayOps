import { writeFileSync } from 'node:fs';
import { createWorkflowOpenApi } from '../src/modules/workflows/workflows.openapi.js';

const target = new URL('../../docs/openapi-workflows.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(createWorkflowOpenApi(), null, 2)}\n`);
