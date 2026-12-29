import { CompleteArt } from '@/features/marketing/art/scenes';
import { FactList, FinalCall, PageHero, Section, SectionHeading, StartButton } from '@/features/marketing/section';
import { pageMetadata } from '@/features/marketing/site';

export const metadata = pageMetadata({
  title: 'Pricing',
  description: 'RelayOps has no paid plans today. Every account has all features, with the limits listed here.',
  path: '/pricing',
});

const LIMITS = [
  ['Workflows, integrations and members', 'Not limited'],
  ['Direct requests and jobs', '60 per minute and organization'],
  ['Webhook events', '300 per minute and endpoint, up to 1 MB each'],
  ['Steps in a workflow', '50'],
  ['Data of one run', '1 MB'],
  ['Data of finished runs', 'Erased after 30 days, the history stays'],
];
const QUESTIONS = [
  ['Is there a trial period?', 'No, because there is nothing that ends. RelayOps does not ask for payment details anywhere.'],
  ['Will there be paid plans?', 'That is not decided. This page will change before anything else does.'],
  ['Is there a guarantee of availability?', 'No. RelayOps is an early product. Please do not run anything on it that cannot wait.'],
];

export default function PricingPage() {
  return (
    <>
      <PageHero art={CompleteArt} title="No plans. No card. All features." action={<StartButton>Create an account</StartButton>}>
        RelayOps has no paid plans today. Every organization gets the whole product, within the limits below.
      </PageHero>
      <Section id="limits" className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-20">
        <SectionHeading id="limits" title="What every account includes" />
        <FactList items={LIMITS} />
      </Section>
      <Section id="questions" className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-20">
        <SectionHeading id="questions" title="Questions" />
        <FactList items={QUESTIONS} />
      </Section>
      <FinalCall />
    </>
  );
}
