import { LIMITS } from './limits.js';
import { findReferences, parseTemplate, TemplateError } from './template.js';

const TRIGGER_FIELDS = new Set(['type', 'body', 'event', 'scheduledFor']);
const STEP_FIELDS = new Set(['output', 'status']);

/**
 * Flattens the tree of steps into the order in which they are considered. Each
 * entry lists the conditions that must have chosen its branch.
 *
 * This is why a workflow cannot loop: every step appears once, and the engine
 * only moves forward through this list.
 */
export function planSteps(steps, guards = [], path = ['steps']) {
  return steps.flatMap((step, index) => {
    const own = [...path, index];
    const entry = { step, guards, path: own };
    if (step.type !== 'condition') return [entry];
    const branch = (name, chosen) =>
      planSteps(step[name], [...guards, { stepId: step.id, chosen }], [...own, name]);
    return [entry, ...branch('then', true), ...branch('else', false)];
  });
}

/** Whether one execution can never run both steps. */
const areExclusive = (a, b) =>
  a.guards.some((guard) =>
    b.guards.some(({ stepId, chosen }) => stepId === guard.stepId && chosen !== guard.chosen),
  );

const templatesOf = (step) => {
  if (step.type === 'http') return { request: step.request };
  if (step.type === 'transform') return { output: step.output };
  if (step.type === 'condition') return { rules: step.rules };
  return {};
};

function checkReference({ path }, entry, earlier) {
  const [root, name, field] = path;
  const text = `{{${path.join('.')}}}`;
  if (root === 'trigger') {
    return TRIGGER_FIELDS.has(name) ? null : `${text}: use trigger.body, .event, .scheduledFor or .type`;
  }
  if (root === 'execution') {
    return name === 'id' && path.length === 2 ? null : `${text}: only execution.id is available`;
  }
  if (root !== 'steps') return `${text}: must start with trigger, steps or execution`;
  const source = earlier.get(name);
  if (!source) return `${text}: there is no earlier step "${name}"`;
  if (areExclusive(source, entry)) return `${text}: step "${name}" is in the other branch`;
  return STEP_FIELDS.has(field) ? null : `${text}: use steps.${name}.output or .status`;
}

/** Rules that span several parts of a definition. Returns `{ path, message }` problems. */
export function checkDefinition({ steps, settings }) {
  const plan = planSteps(steps);
  if (plan.length > LIMITS.steps) {
    return [{ path: ['steps'], message: `A workflow can have at most ${LIMITS.steps} steps` }];
  }
  const problems = [];
  const earlier = new Map();
  for (const entry of plan) {
    const { step, guards, path } = entry;
    const report = (field, message) => problems.push({ path: [...path, field], message });

    if (guards.length > LIMITS.branchDepth) report('type', 'Conditions are nested too deeply');
    if (earlier.has(step.id)) report('id', `The ID "${step.id}" is used twice`);
    if (step.type === 'delay' && step.seconds >= settings.maxDurationSeconds) {
      report('seconds', 'The delay is longer than settings.maxDurationSeconds');
    }
    for (const [field, value] of Object.entries(templatesOf(step))) {
      try {
        for (const reference of findReferences(value)) {
          const message = checkReference(reference, entry, earlier);
          if (message) report(field, message);
        }
      } catch (err) {
        if (!(err instanceof TemplateError)) throw err;
        report(field, err.message);
      }
    }
    if (step.type === 'http' && !hasValidPath(step.request.path)) {
      report('request', 'The path must not contain "?", "#" or spaces. Put query values in "query"');
    }
    earlier.set(step.id, entry);
  }
  return problems;
}

/** Checks the fixed parts only. Values are encoded when they are filled in. */
function hasValidPath(path) {
  try {
    return parseTemplate(path).every((part) => typeof part === 'object' || !/[?#\s]/.test(part));
  } catch {
    // Reported already, as an invalid reference.
    return true;
  }
}
