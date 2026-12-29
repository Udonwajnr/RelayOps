'use client';

import { Braces, CircleCheck, Globe, RotateCcw, Split, Webhook } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cx } from '@/lib/format';
import { Code, toJson } from '../code';
import { useSteps } from '../use-steps';
import { NodeCard } from './node-card';

const ORDER = { id: 'ord_4821', total: 1840, customer: 'cus_92' };

/** One event and what each step makes of it, in the format of real workflows. */
export const HERO_STEPS = [
  {
    icon: Webhook,
    title: 'Webhook trigger',
    summary: 'Order created',
    isTrigger: true,
    note: 'The signature is verified over the exact bytes received. Then the event is stored.',
    input: { label: 'The shop sends', text: `POST /hooks/…\nX-Signature: 5d61c0…e2\n\n${toJson(ORDER)}`, marked: [1] },
    output: { label: 'trigger', text: toJson({ type: 'webhook', body: ORDER }), marked: [3, 4, 5] },
  },
  {
    icon: Split,
    title: 'is_large',
    summary: 'total over 1000',
    note: 'A condition chooses one of two branches. The other one is recorded as skipped.',
    input: {
      label: 'Rule',
      text: toJson({ left: '{{trigger.body.total}}', operator: 'greater_than', right: 1000 }),
      marked: [1],
    },
    output: { label: 'is_large', text: toJson({ result: true }), marked: [1] },
  },
  {
    icon: Globe,
    title: 'get_customer',
    summary: 'GET /customers',
    note: 'The request goes through an integration, which adds the stored credential.',
    input: { label: 'Request', text: toJson({ method: 'GET', path: '/customers/{{trigger.body.customer}}' }), marked: [2] },
    output: { label: 'get_customer', text: toJson({ id: 'cus_92', name: 'Mara Lindt', plan: 'business' }), marked: [2, 3] },
  },
  {
    icon: Braces,
    title: 'build_summary',
    summary: 'order, customer',
    note: 'References pick values from earlier steps. A number stays a number.',
    input: {
      label: 'Template',
      text: toJson({
        order: '{{trigger.body.id}}',
        customer: '{{steps.get_customer.output.name}}',
        amount: '{{trigger.body.total}}',
      }),
      marked: [2],
    },
    output: { label: 'build_summary', text: toJson({ order: 'ord_4821', customer: 'Mara Lindt', amount: 1840 }), marked: [1, 2, 3] },
  },
  {
    icon: CircleCheck,
    title: 'Succeeded',
    summary: 'All on record',
    note: 'The run stays in the history, with the data and duration of each step.',
    input: { label: 'Execution', text: toJson({ status: 'SUCCEEDED', trigger: 'WEBHOOK', version: 3 }), marked: [1] },
    output: {
      label: 'steps',
      text: 'is_large        SUCCEEDED    2 ms\nget_customer    SUCCEEDED  184 ms\nbuild_summary   SUCCEEDED    1 ms',
      marked: [],
    },
  },
];

function Link({ state }) {
  return (
    <span aria-hidden className="relative mx-auto h-6 w-px shrink-0 bg-line-strong/60 lg:mx-0 lg:h-px lg:w-auto lg:min-w-6 lg:flex-1">
      <span
        className={cx(
          'absolute inset-0 origin-top bg-accent transition-transform duration-500 lg:origin-left',
          state === 'ahead' ? 'scale-y-0 lg:scale-x-0 lg:scale-y-100' : 'scale-100',
        )}
      />
      {state === 'arriving' && <span className="packet" />}
    </span>
  );
}

function Pane({ part, className }) {
  return (
    <div className={cx('min-w-0 py-4', className)}>
      <p className="px-4 pb-2 font-mono text-caption text-ink-subtle">{part.label}</p>
      <Code text={part.text} label={part.label} marked={part.marked} />
    </div>
  );
}

/** The path of one event across the page, and its data at the chosen step. */
export function HeroRun() {
  const { index, isPlaying, select, replay } = useSteps(HERO_STEPS.length, 1900);
  const step = HERO_STEPS[index];
  const isLast = index === HERO_STEPS.length - 1;
  return (
    <section aria-label="Example of a workflow run, with sample data" className="flex flex-col gap-6 text-body">
      <ol className="flex flex-col lg:flex-row lg:items-center">
        {HERO_STEPS.map(({ icon, title, summary, isTrigger }, at) => (
          <li key={title} className="flex flex-col not-first:lg:flex-1 lg:flex-row lg:items-center">
            {at > 0 && <Link state={at > index ? 'ahead' : at === index && isPlaying ? 'arriving' : 'done'} />}
            <button type="button" aria-pressed={at === index} onClick={() => select(at)} className="w-full rounded-card lg:w-[200px] lg:shrink-0 xl:w-[222px]">
              <NodeCard
                icon={icon}
                title={title}
                summary={summary}
                isTrigger={isTrigger}
                isSelected={at === index}
                status={at < index || (at === index && (isLast || !isPlaying)) ? 'SUCCEEDED' : at === index ? 'RUNNING' : undefined}
              />
            </button>
          </li>
        ))}
      </ol>
      <div className="overflow-hidden rounded-card border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
          <p className="min-h-15 flex-1 basis-full text-body text-ink-muted sm:flex sm:min-h-10 sm:basis-64 sm:items-center">{step.note}</p>
          <span className="text-caption text-ink-subtle">Sample data</span>
          <Button size="sm" icon={RotateCcw} onClick={replay}>
            Run again
          </Button>
        </div>
        <div key={index} className="swap grid min-h-[250px] md:grid-cols-2">
          {/* Phones show only the result, so that the page stays short. */}
          <Pane part={step.input} className="hidden md:block" />
          <Pane part={step.output} className="border-line md:border-l" />
        </div>
      </div>
    </section>
  );
}
