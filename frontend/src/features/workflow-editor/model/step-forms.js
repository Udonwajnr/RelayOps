import { isWholeReference } from './templates';

/**
 * Converts steps to what the forms edit, and back. Forms hold text and rows,
 * because half-typed values have to be representable. `toStep` reports what
 * cannot be converted instead of guessing.
 */
export const DEFAULT_DURATION = 3600;
export const UNITS = [
  { value: 'seconds', label: 'Seconds', size: 1 },
  { value: 'minutes', label: 'Minutes', size: 60 },
  { value: 'hours', label: 'Hours', size: 3600 },
  { value: 'days', label: 'Days', size: 86_400 },
];
export const UNARY = new Set(['exists', 'is_empty']);
export const OPERATORS = [
  { value: 'equals', label: 'equals' },
  { value: 'not_equals', label: 'does not equal' },
  { value: 'greater_than', label: 'is greater than' },
  { value: 'less_than', label: 'is less than' },
  { value: 'contains', label: 'contains' },
  { value: 'exists', label: 'exists' },
  { value: 'is_empty', label: 'is empty' },
];

const toRows = (object = {}) => Object.entries(object).map(([key, value]) => ({ key, value }));
const toNumber = (text) => (String(text).trim() === '' ? undefined : Number(text));

export const jsonToText = (value) => {
  if (value === undefined) return '';
  return typeof value === 'string' && isWholeReference(value) ? value : JSON.stringify(value, null, 2);
};
export function textToJson(text) {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  return isWholeReference(trimmed) ? trimmed : JSON.parse(trimmed);
}

/** Conditions convert nothing, so the type of a value matters: 5 is not "5". */
export function toOperand(value) {
  if (typeof value === 'string') return { type: 'text', value };
  if (typeof value === 'number') return { type: 'number', value: String(value) };
  if (typeof value === 'boolean') return { type: 'boolean', value: String(value) };
  return { type: 'json', value: JSON.stringify(value) };
}
export const emptyRule = () => ({ left: toOperand(''), operator: 'equals', right: toOperand('') });

function toDuration(seconds) {
  const unit = [...UNITS].reverse().find(({ size }) => seconds % size === 0) ?? UNITS[0];
  return { amount: String(seconds / unit.size), unit: unit.value };
}
export const toSeconds = ({ amount, unit }) => {
  const number = toNumber(amount);
  return number === undefined ? undefined : number * UNITS.find(({ value }) => value === unit).size;
};

export const triggerToForm = ({ trigger, settings }) => ({
  kind: 'trigger',
  type: trigger.type,
  webhookId: trigger.webhookId ?? '',
  pattern: trigger.pattern ?? '0 9 * * *',
  timezone: trigger.timezone ?? 'UTC',
  limit: toDuration(settings?.maxDurationSeconds ?? DEFAULT_DURATION),
});

export function formToTrigger({ type, webhookId, pattern, timezone, limit }) {
  const trigger = {
    manual: { type },
    webhook: { type, webhookId },
    schedule: { type, pattern: pattern.trim().replace(/\s+/g, ' '), timezone: timezone.trim() },
  }[type];
  return { trigger, settings: { maxDurationSeconds: toSeconds(limit) } };
}

const isTextRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every((item) => typeof item === 'string');

const TO_FORM = {
  http: ({ integrationId, request, timeoutSeconds = 30, retry = {} }) => ({
    integrationId,
    method: request.method,
    path: request.path,
    query: toRows(request.query),
    headers: toRows(request.headers),
    body: jsonToText(request.body),
    timeoutSeconds: String(timeoutSeconds),
    maxAttempts: String(retry.maxAttempts ?? 1),
    delaySeconds: String(retry.delaySeconds ?? 10),
  }),
  condition: ({ match = 'all', rules }) => ({
    match,
    rules: rules.map(({ left, operator, right }) => ({
      left: toOperand(left),
      operator,
      right: UNARY.has(operator) ? toOperand('') : toOperand(right),
    })),
  }),
  transform: ({ output }) =>
    isTextRecord(output)
      ? { mode: 'fields', fields: toRows(output), json: jsonToText(output) }
      : { mode: 'json', fields: [], json: jsonToText(output) },
  delay: ({ seconds }) => toDuration(seconds),
};

export const stepToForm = (step) => ({
  kind: step.type,
  stepId: step.id,
  name: step.name ?? '',
  onError: step.onError ?? 'stop',
  ...TO_FORM[step.type](step),
});

const BLANK = {
  http: { integrationId: '', request: { method: 'GET', path: '/' } },
  condition: { rules: [{ left: '', operator: 'equals', right: '' }] },
  transform: { output: { '': '' } },
  delay: { seconds: 60 },
};
export const blankForm = (kind, id) => stepToForm({ type: kind, id, ...BLANK[kind] });

/** Returns { step, problems: [{ field, message }] }. Branches of a condition are added by the caller. */
export function formToStep(form) {
  const problems = [];
  const report = (field, message) => problems.push({ field, message });

  const record = (rows, field) => {
    const result = {};
    rows.forEach(({ key, value }, index) => {
      const name = key.trim();
      if (name === '') {
        if (value !== '') report(`${field}.${index}`, 'Enter a name');
      } else if (Object.hasOwn(result, name)) report(`${field}.${index}`, `"${name}" is there twice`);
      else Object.defineProperty(result, name, { value, enumerable: true, configurable: true, writable: true });
    });
    return result;
  };
  const json = (text, field) => {
    try {
      return textToJson(text);
    } catch {
      report(field, 'This is not valid JSON. Text needs "double quotes".');
      return undefined;
    }
  };
  const operand = ({ type, value }, field) => {
    if (type === 'text') return value;
    if (type === 'boolean') return value === 'true';
    if (type === 'json') return json(value, field) ?? null;
    const number = toNumber(value);
    if (number === undefined || !Number.isFinite(number)) report(field, 'Enter a number');
    return number;
  };

  const TO_STEP = {
    http: () => {
      const body = form.method === 'GET' ? undefined : json(form.body, 'request.body');
      return {
        integrationId: form.integrationId,
        request: {
          method: form.method,
          path: form.path.trim(),
          query: record(form.query, 'request.query'),
          headers: record(form.headers, 'request.headers'),
          ...(body !== undefined && { body }),
        },
        timeoutSeconds: toNumber(form.timeoutSeconds),
        retry: {
          maxAttempts: form.method === 'GET' ? Number(form.maxAttempts) : 1,
          delaySeconds: toNumber(form.delaySeconds),
        },
      };
    },
    condition: () => ({
      match: form.match,
      rules: form.rules.map(({ left, operator, right }, index) => ({
        left: operand(left, `rules.${index}.left`),
        operator,
        ...(!UNARY.has(operator) && { right: operand(right, `rules.${index}.right`) }),
      })),
    }),
    transform: () => {
      if (form.mode === 'fields') return { output: record(form.fields, 'output') };
      const output = json(form.json, 'output');
      if (output === undefined && problems.length === 0) report('output', 'Enter the output');
      return { output };
    },
    delay: () => ({ seconds: toSeconds(form) }),
  };
  const step = {
    id: form.stepId,
    ...(form.name.trim() && { name: form.name.trim() }),
    onError: form.onError,
    type: form.kind,
    ...TO_STEP[form.kind](),
  };
  return { step, problems };
}
