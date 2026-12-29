import { BridgeArt } from '@/features/marketing/art/scenes';
import { FactList, FinalCall, PageHero, Section, SectionHeading } from '@/features/marketing/section';
import { pageMetadata } from '@/features/marketing/site';

export const metadata = pageMetadata({
  title: 'About',
  description: 'Why RelayOps exists, how it is built, and what it does not do yet.',
  path: '/about',
});

const PRINCIPLES = [
  ['Record first, then act', 'An event is stored before it is acknowledged, and a request before it is sent. What happened can always be reconstructed.'],
  ['Do not guess', 'If RelayOps cannot know whether a payment went through, it says so instead of trying again.'],
  ['Say no early', 'A workflow with a mistake cannot be published. The problem is shown at the step, before anything runs.'],
  ['One rule, enforced twice', 'Separation between organizations does not depend on one line of code being right.'],
];
const PARTS = [
  ['Interface', 'Next.js and React'],
  ['API and worker', 'Node.js and Express, two separate processes'],
  ['Data', 'PostgreSQL, with row-level security'],
  ['Queue', 'Redis and BullMQ. PostgreSQL keeps the truth, Redis keeps the pace.'],
  ['Observation', 'Prometheus and Grafana'],
];
const MISSING = [
  ['Email', 'No verification of addresses, password reset or notifications'],
  ['API keys', 'Programs sign in like people do'],
  ['Ready-made connectors', 'One general REST connector instead of a catalogue'],
  ['Audit log', 'Changes to settings are not recorded for organizations'],
];

export default function AboutPage() {
  return (
    <>
      <PageHero art={BridgeArt} title="For the work nobody owns.">
        Between two systems there is usually a script, a cron job or a small service that someone wrote once. RelayOps is a proper home for that work: visible, repeatable, and honest about failure.
      </PageHero>
      <Section id="principles" className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-20">
        <SectionHeading id="principles" title="What guides decisions" className="lg:sticky lg:top-28 lg:self-start" />
        <FactList items={PRINCIPLES} />
      </Section>
      <Section id="parts" className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-20">
        <SectionHeading id="parts" title="How it is built" />
        <FactList items={PARTS} />
      </Section>
      <Section id="missing" className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-20">
        <SectionHeading id="missing" title="What it does not do yet" />
        <FactList items={MISSING} />
      </Section>
      <FinalCall />
    </>
  );
}
