import { QueueArt } from '@/features/marketing/art/scenes';
import { QueueDemo } from '@/features/marketing/demos/queue-demo';
import { FeaturePage } from '@/features/marketing/feature-page';
import { pageMetadata } from '@/features/marketing/site';

const href = '/features/background-processing';
export const metadata = pageMetadata({
  title: 'Background processing',
  description: 'RelayOps stores jobs before it runs them, repeats what is safe to repeat, and continues after a restart.',
  path: href,
});

export default function BackgroundProcessingPage() {
  return (
    <FeaturePage
      href={href}
      art={QueueArt}
      title="Work that outlives a restart."
      intro="Every job is written to the database first and queued second. Whatever stops in between, the job is still there."
      demo={<QueueDemo />}
      detailsTitle="How jobs behave"
      details={[
        ['Stored first', 'An event and its job are saved in one transaction. The sender gets an answer only after that.'],
        ['Retries with pauses', 'Temporary failures are tried again after growing pauses, with some variation so that jobs do not return all at once.'],
        ['No accidental repeats', 'A request that may have had an effect is not sent twice. The job ends as “outcome unknown” and a person decides.'],
        ['Idempotency keys', 'Send the same key twice and you get the first job back.'],
        ['Later or regularly', 'Run a request at a set time within a year, or on a cron schedule.'],
        ['Orderly shutdown', 'A worker that is stopped finishes what it is running and takes nothing new.'],
        ['Lost jobs are found', 'Every minute, RelayOps compares the database with the queue and publishes again what is missing.'],
      ]}
      limitsTitle="Where it ends"
      limits={[
        ['At least once', 'After a crash, a read may run again. Services you call should recognise repeats by the run ID.'],
        ['Shared workers', 'All organizations share the workers. A very large backlog of one can delay the others.'],
        ['Order', 'Jobs start in order, but run side by side. One can overtake another.'],
        ['Retention', 'Finished jobs are deleted after 30 days, unless the operator chooses otherwise.'],
      ]}
    />
  );
}
