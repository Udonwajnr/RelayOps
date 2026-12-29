import { CalendarClock, MousePointerClick, Webhook } from 'lucide-react';
import { STEP_TYPES } from '@/features/executions/execution-timeline';
import { plural } from '@/lib/format';
import { OPERATORS, UNARY, UNITS } from './model/step-forms';

const HINTS = {
  http: 'Call an API through an integration',
  condition: 'Continue on one of two branches',
  transform: 'Build data for later steps',
  delay: 'Wait before continuing',
};
export const STEP_KINDS = Object.entries(HINTS).map(([kind, hint]) => ({ kind, hint, ...STEP_TYPES[kind] }));

export const TRIGGERS = {
  manual: { label: 'Manual', icon: MousePointerClick, hint: 'Someone starts it' },
  webhook: { label: 'Webhook', icon: Webhook, hint: 'An event arrives' },
  schedule: { label: 'Schedule', icon: CalendarClock, hint: 'At set times' },
};
export const kindOf = (form) => (form.kind === 'trigger' ? TRIGGERS[form.type] : STEP_TYPES[form.kind]);

const show = ({ type, value }) => (type === 'text' ? value || '""' : value);
const SUMMARY = {
  trigger: ({ type, pattern, timezone, webhookId }, { webhooks }) =>
    ({
      manual: 'Started by hand',
      webhook: webhooks?.find(({ id }) => id === webhookId)?.name ?? (webhookId ? 'Webhook' : 'No webhook chosen'),
      schedule: `${pattern} · ${timezone}`,
    })[type],
  http: ({ method, path }) => `${method} ${path}`,
  condition: ({ rules, match }) => {
    if (rules.length !== 1) return `${match === 'all' ? 'All' : 'Any'} of ${plural(rules.length, 'rule')}`;
    const [{ left, operator, right }] = rules;
    const { label } = OPERATORS.find(({ value }) => value === operator);
    return `${show(left)} ${label}${UNARY.has(operator) ? '' : ` ${show(right)}`}`;
  },
  transform: ({ mode, fields }) => {
    const names = fields.map(({ key }) => key).filter(Boolean);
    return mode === 'json' ? 'JSON' : names.join(', ') || 'No fields yet';
  },
  delay: ({ amount, unit }) => {
    const { label } = UNITS.find(({ value }) => value === unit);
    return `${amount || '?'} ${amount === '1' ? label.slice(0, -1).toLowerCase() : label.toLowerCase()}`;
  },
};
/** One line about what a node does. */
export const summaryOf = (form, context) => SUMMARY[form.kind](form, context);
export const titleOf = (form) => (form.kind === 'trigger' ? `${kindOf(form).label} trigger` : form.name || form.stepId);
