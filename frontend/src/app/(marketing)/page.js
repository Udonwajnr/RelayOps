import Image from 'next/image';
import { ButtonLink } from '@/components/ui/button';
import { BridgeArt, VaultArt } from '@/features/marketing/art/scenes';
import { BranchDemo } from '@/features/marketing/demos/branch-demo';
import { DeveloperExamples } from '@/features/marketing/demos/developer-examples';
import { Globe } from '@/features/marketing/demos/globe';
import { HeroRun } from '@/features/marketing/demos/hero-run';
import { MonitorDemo } from '@/features/marketing/demos/monitor-demo';
import { QueueDemo } from '@/features/marketing/demos/queue-demo';
import { RequestDemo } from '@/features/marketing/demos/request-demo';
import { Container, FactList, FinalCall, MoreLink, Section, SectionHeading, StartButton } from '@/features/marketing/section';
import { pageMetadata, SITE_URL } from '@/features/marketing/site';
import workflowEditor from '@/features/marketing/workflow-editor.png';

const DESCRIPTION =
  'Connect your applications, orchestrate workflows and build reliable automations. RelayOps records every step of every run.';

export const metadata = {
  ...pageMetadata({ title: 'RelayOps: automate the work between your APIs', description: DESCRIPTION, path: '/' }),
  title: { absolute: 'RelayOps: automate the work between your APIs' },
};

const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'RelayOps',
  description: DESCRIPTION,
  url: SITE_URL,
  applicationCategory: 'DeveloperApplication',
  operatingSystem: 'Web browser',
};

const PROBLEMS = [
  ['The script that runs every night', 'Until it stops, and someone notices a week later.', 'A schedule with a history of every run'],
  ['The endpoint that receives events', 'It answers, crashes, and the event is gone.', 'Events are stored before they are acknowledged'],
  ['The loop that tries again', 'Three times in a row, and the customer pays three times.', 'Only requests that are safe to repeat are repeated'],
];

const STEPS = [
  ['Connect', 'Add an API with its base URL and credential. Test the connection before anything depends on it.'],
  ['Configure', 'Choose what starts the workflow and arrange its steps on the canvas. Problems are shown at the step they belong to.'],
  ['Automate', 'Publish a version and activate it. Drafts never affect what is running.'],
  ['Monitor', 'Open any run to see its steps, data and durations, and the reason if it failed.'],
];

const PROTECTION = [
  ['Credentials are write-only', 'They are encrypted with AES-256-GCM and tied to their organization. Neither the interface nor the API returns them.'],
  ['Organizations are separated twice', 'The application checks membership on every request. PostgreSQL enforces the same rule again with row-level security.'],
  ['Unsigned events are refused', 'Every webhook endpoint verifies an HMAC signature. There is no setting to turn that off.'],
  ['Private networks stay out of reach', 'Requests go to public addresses over HTTPS only. The address is checked when the connection is made.'],
  ['Jobs survive a crash', 'A job is stored together with the event or run that needs it. If a queue or a worker disappears, it is found and continued.'],
  ['Three roles', 'Members see what runs. Admins change and start it, and see the data. Owners decide who the owners are.'],
];

export default function HomePage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />
      <Container className="pt-14 pb-20 md:pt-20 md:pb-28 lg:pt-14">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)] lg:gap-8">
          <div>
            <h1 className="display rise max-w-[13ch] text-hero">Automate the work between your APIs.</h1>
            <p className="rise mt-7 max-w-[46ch] text-lead text-ink-muted" style={{ '--order': 1 }}>
              Connect your applications, orchestrate workflows and build reliable automations with RelayOps.
            </p>
            <div className="rise mt-9 flex flex-wrap gap-3" style={{ '--order': 2 }}>
              <StartButton />
              <ButtonLink href="#workflows" size="xl">
                See how it works
              </ButtonLink>
            </div>
          </div>
          <div className="lag">
            <Globe className="rise relative mx-auto w-full max-w-sm lg:max-w-none" />
          </div>
        </div>
        <div className="rise mt-14 lg:mt-10" style={{ '--order': 3 }}>
          <HeroRun />
        </div>
      </Container>

      <Section id="why">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <SectionHeading id="why" title="Work gets lost between two systems.">
            Both systems have logs, alerts and owners. The code that connects them rarely does. RelayOps gives that code a place to run, and a record of what it did.
          </SectionHeading>
          <BridgeArt className="mx-auto w-full max-w-sm lg:max-w-none" />
        </div>
        <ul className="mt-14 border-t border-line">
          {PROBLEMS.map(([name, problem, answer]) => (
            <li key={name} className="appear grid gap-x-10 gap-y-2 border-b border-line py-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,5fr)_minmax(0,5fr)] lg:items-baseline">
              <h3 className="display text-xl">{name}</h3>
              <p className="text-ink-muted">{problem}</p>
              <p className="font-medium text-accent">{answer}</p>
            </li>
          ))}
        </ul>
      </Section>

      <section aria-labelledby="editor-title" className="overflow-hidden border-t border-line/60 bg-surface/40">
        <Container className="pt-20 md:pt-32">
          <div className="mb-12 flex flex-col gap-6 md:mb-16 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
            <h2 id="editor-title" className="display max-w-[16ch] text-section">
              The whole process on one canvas.
            </h2>
            <p className="max-w-[44ch] text-lead text-ink-muted">
              This is the workflow editor. Drag a step onto a connection, set it up on the right, and publish when it is ready.
            </p>
          </div>
          <div className="stage">
            <div className="stage-screen overflow-hidden rounded-t-xl border border-b-0 border-line-strong/60 bg-canvas">
              <Image
                src={workflowEditor}
                alt="The RelayOps workflow editor with an order workflow: a webhook trigger, a request for the customer, and a condition that leads to a review or to a stock reservation. The settings of the condition are open."
                sizes="(width < 48rem) 750px, (width < 85rem) 100vw, 1296px"
                className="aspect-[4/5] w-full object-cover object-[54%_0] md:aspect-[1440/860]"
              />
            </div>
          </div>
        </Container>
      </section>

      <Section id="workflows" className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
        <div className="flex flex-col gap-8 lg:sticky lg:top-28 lg:self-start">
          <SectionHeading id="workflows" title="Change the order. Watch the route.">
            A workflow starts by hand, on a schedule or with an event. Steps call APIs, check conditions, build data or wait. Move the amount past the limit and the run takes the other branch.
          </SectionHeading>
          <MoreLink href="/features/workflow-automation">How workflows work</MoreLink>
        </div>
        <div className="appear">
          <BranchDemo />
        </div>
      </Section>

      <Section id="integrations">
        <div className="mb-14 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading id="integrations" title="Set up an API once. Call it from anywhere.">
            An integration holds the address, credential and limits of a service. Every request through it leaves a record with its status, attempts and duration.
          </SectionHeading>
          <MoreLink href="/features/api-integrations">How integrations work</MoreLink>
        </div>
        <div className="appear">
          <RequestDemo />
        </div>
      </Section>

      <section aria-labelledby="queue-title" className="border-t border-line/60 bg-surface/40">
        <Container>
          <div className="signal relative py-20 pl-5 md:py-32 md:pl-12 lg:pl-20">
            <SectionHeading id="queue" title="Stop the worker. The jobs wait.">
              Work runs in the background, so no request has to wait for a slow service. Jobs are kept in the database until they are finished. Try it: stop the worker, add jobs, and start it again.
            </SectionHeading>
            <div className="appear mt-14 mb-8">
              <QueueDemo />
            </div>
            <MoreLink href="/features/background-processing">How background processing works</MoreLink>
          </div>
        </Container>
      </section>

      <Section id="monitoring" className="grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-20">
        <div className="appear max-lg:order-2">
          <MonitorDemo />
        </div>
        <div className="flex flex-col gap-8 lg:sticky lg:top-28 lg:self-start">
          <SectionHeading id="monitoring" isOnLine={false} title="From “something failed” to the step that did.">
            Choose a run to see how long each step took, what it returned and why it stopped. The history shows the version that ran, even if the workflow has changed since.
          </SectionHeading>
          <MoreLink href="/features/monitoring">How monitoring works</MoreLink>
        </div>
      </Section>

      <Section id="developers" className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
        <div className="flex flex-col gap-8">
          <SectionHeading id="developers" title="An API first. The interface uses it too.">
            Everything you can do on screen is an HTTP request with a JSON answer. Errors carry a stable code and a request ID, and a workflow is a document you can read and compare.
          </SectionHeading>
        </div>
        <DeveloperExamples />
      </Section>

      <Section id="how">
        <SectionHeading id="how" title="From first connection to first run" />
        <ol className="mt-14 grid gap-px overflow-hidden border-y border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([name, text], index) => (
            <li key={name} className="flex flex-col gap-3 bg-canvas py-8 sm:px-6 lg:first:pl-0">
              <span className="font-mono text-code text-accent">{index + 1}</span>
              <h3 className="display text-2xl">{name}</h3>
              <p className="text-ink-muted">{text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="security" className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-20">
        <div className="flex flex-col gap-12 lg:sticky lg:top-28 lg:self-start">
          <SectionHeading id="security" title="Built to be trusted with keys and customer data">
            These are properties of the code, checked by automated tests. RelayOps holds no security certification and gives no uptime guarantee today.
          </SectionHeading>
          <VaultArt className="mx-auto w-full max-w-sm" />
        </div>
        <FactList items={PROTECTION} />
      </Section>

      <FinalCall />
    </>
  );
}
