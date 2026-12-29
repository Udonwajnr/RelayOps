import { checkStep, checkTrigger, LIMITS } from './definition-schema';
import { readGraph, TRIGGER_ID } from './graph';
import { readTemplates } from './templates';

const areExclusive = (a, b) =>
  a.guards.some((guard) => b.guards.some(({ nodeId, isTrue }) => nodeId === guard.nodeId && isTrue !== guard.isTrue));

/** Where a step can have references: [field of the form, value]. */
function templatesOf(step) {
  if (step.type === 'http') return Object.entries(step.request).map(([key, value]) => [`request.${key}`, value]);
  if (step.type === 'transform') return [['output', step.output]];
  if (step.type !== 'condition') return [];
  return step.rules.flatMap(({ left, right }, index) => [
    [`rules.${index}.left`, left],
    [`rules.${index}.right`, right],
  ]);
}

function checkReference(path, entry, earlier) {
  const [root, name, field] = path;
  const text = `{{${path.join('.')}}}`;
  if (root === 'trigger') {
    return ['type', 'body', 'event', 'scheduledFor'].includes(name) ? null : `${text}: use trigger.body, .event, .scheduledFor or .type`;
  }
  if (root === 'execution') return name === 'id' && path.length === 2 ? null : `${text}: only execution.id is available`;
  if (root !== 'steps') return `${text} must start with trigger, steps or execution`;
  const source = earlier.get(name);
  if (!source) return `${text}: there is no earlier step “${name}”`;
  if (areExclusive(source, entry)) return `${text}: “${name}” is in the other branch`;
  return ['output', 'status'].includes(field) ? null : `${text}: use steps.${name}.output or .status`;
}

const hasValidPath = (path) => !/[?#\s]/.test(path.replaceAll(/\{\{[^{}]*\}\}/g, ''));

/** Returns { definition, plan, places, problems }. A problem is { nodeId, field, message }. */
export function checkGraph(graph) {
  const result = readGraph(graph);
  const { definition, plan, problems } = result;
  const { maxDurationSeconds } = definition.settings;
  for (const problem of checkTrigger(definition)) problems.push({ nodeId: TRIGGER_ID, ...problem });

  if (plan.length > LIMITS.steps) {
    problems.push({ nodeId: TRIGGER_ID, field: 'steps', message: `A workflow can have at most ${LIMITS.steps} steps` });
  }
  const earlier = new Map();
  for (const entry of plan) {
    const { node, step, guards } = entry;
    const known = new Set(problems.filter(({ nodeId }) => nodeId === node.id).map(({ field }) => field));
    const report = (field, message) => problems.push({ nodeId: node.id, field, message });

    for (const { field, message } of checkStep(step)) if (!known.has(field)) report(field, message);
    if (guards.length > LIMITS.branchDepth) report('connection', `Conditions can be nested ${LIMITS.branchDepth} deep at most`);
    if (earlier.has(step.id)) report('id', `Another step is also called “${step.id}”`);
    if (step.type === 'delay' && step.seconds >= maxDurationSeconds) {
      report('seconds', 'This is longer than the time limit of the workflow, which is set in the trigger');
    }
    if (step.type === 'http' && !hasValidPath(step.request.path)) {
      report('request.path', 'Must not contain "?", "#" or spaces. Use the query parameters below.');
    }
    for (const [field, value] of templatesOf(step)) {
      if (value === undefined) continue;
      const { references, error } = readTemplates(value);
      if (error) report(field, error);
      for (const reference of references) {
        const message = checkReference(reference, entry, earlier);
        if (message) report(field, message);
      }
    }
    earlier.set(step.id, entry);
  }
  return result;
}

/** Turns `definition.steps.0.then.1.request` from an API error into a node and field. */
export function locateApiDetails(details, places) {
  return details.map(({ field, message }) => {
    const path = field.replace(/^definition\./, '');
    const [root, ...rest] = path.split('.');
    if (root !== 'steps') return { nodeId: TRIGGER_ID, field: rest.join('.') || root, message };
    let end = path.length;
    while (end > 0 && !places.has(path.slice(0, end))) end = path.lastIndexOf('.', end - 1);
    return end > 0
      ? { nodeId: places.get(path.slice(0, end)), field: path.slice(end + 1), message }
      : { nodeId: TRIGGER_ID, field: root, message };
  });
}

/** References that a step can use, for the menu that inserts them. */
export function referencesFor(nodeId, plan, triggerType) {
  const fixed = [
    { path: 'trigger.body', hint: triggerType === 'webhook' ? 'The event' : 'The input of a manual start' },
    ...(triggerType === 'webhook' ? [{ path: 'trigger.event.id', hint: 'ID of the event' }] : []),
    ...(triggerType === 'schedule' ? [{ path: 'trigger.scheduledFor', hint: 'Planned time' }] : []),
    { path: 'execution.id', hint: 'Unique for each execution' },
  ];
  const at = plan.findIndex(({ node }) => node.id === nodeId);
  if (at === -1) return fixed;
  const steps = plan
    .slice(0, at)
    .filter((entry) => entry.step.type !== 'delay' && !areExclusive(entry, plan[at]))
    .map(({ step }) => ({ path: `steps.${step.id}.output`, hint: step.name ?? (step.type === 'http' ? 'Response body' : 'Output') }));
  return [...steps.reverse(), ...fixed];
}
