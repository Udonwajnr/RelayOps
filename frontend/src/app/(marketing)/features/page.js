import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { StackArt } from '@/features/marketing/art/scenes';
import { Container, FactList, FinalCall, PageHero, Section, SectionHeading } from '@/features/marketing/section';
import { FEATURES, pageMetadata } from '@/features/marketing/site';

export const metadata = pageMetadata({
  title: 'Features',
  description: 'Workflows, API integrations, background jobs, webhooks and monitoring in RelayOps, with their real limits.',
  path: '/features',
});

const ALSO = [
  ['Signed webhooks', 'Receive events from any service that signs them with HMAC. GitHub, Paystack and Slack signature formats are described and tested.'],
  ['Teams and roles', 'Invite people with a link, as member, admin or owner. One account can belong to several organizations.'],
  ['Versions', 'Publishing freezes a workflow. Runs keep the version they started with.'],
  ['Protection against overwriting', 'If two people edit the same workflow, the second one is asked which version to keep.'],
  ['HTTP API', 'Everything on screen is available as JSON over HTTP.'],
];

export default function FeaturesPage() {
  return (
    <>
      <PageHero art={StackArt} title="What RelayOps does, and how far it goes.">
        Four parts that work together. Each page shows the part in use and names its limits.
      </PageHero>
      <Container className="pb-24 md:pb-32">
        <ul className="border-t border-line">
          {FEATURES.map(({ href, name, summary }) => (
            <li key={href} className="appear border-b border-line">
              <Link href={href} className="group grid items-center gap-x-10 gap-y-3 py-9 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)_auto] md:py-12">
                <h2 className="display text-section transition-colors duration-150 group-hover:text-accent">{name}</h2>
                <p className="text-lead text-ink-muted">{summary}</p>
                <ArrowRight aria-hidden size={28} strokeWidth={1.5} className="text-accent transition-transform duration-200 group-hover:translate-x-2 max-md:hidden" />
              </Link>
            </li>
          ))}
        </ul>
      </Container>
      <Section id="also" className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-20">
        <SectionHeading id="also" title="Also included" />
        <FactList items={ALSO} />
      </Section>
      <FinalCall />
    </>
  );
}
