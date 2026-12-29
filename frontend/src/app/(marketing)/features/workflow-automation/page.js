import { WorkflowArt } from '@/features/marketing/art/scenes';
import { BranchDemo } from '@/features/marketing/demos/branch-demo';
import { DEFINITION } from '@/features/marketing/demos/developer-examples';
import { Code, toJson } from '@/features/marketing/code';
import { FeaturePage } from '@/features/marketing/feature-page';
import { pageMetadata } from '@/features/marketing/site';

const href = '/features/workflow-automation';
export const metadata = pageMetadata({
  title: 'Workflow automation',
  description: 'Build workflows from triggers, HTTP requests, conditions, transforms and delays. Publish versions and follow every run.',
  path: href,
});

export default function WorkflowAutomationPage() {
  return (
    <FeaturePage
      href={href}
      art={WorkflowArt}
      title="A workflow you can see and read."
      intro="Arrange steps on a canvas. Behind it is a plain document, with no scripts and no hidden behaviour."
      demo={
        <div className="grid gap-6 lg:grid-cols-2">
          <BranchDemo />
          <figure className="flex min-w-0 flex-col overflow-hidden rounded-card border border-line bg-surface">
            <figcaption className="border-b border-line px-4 py-3 text-body font-medium">The start of the same workflow, as the API stores it</figcaption>
            <Code text={toJson(DEFINITION)} label="Workflow definition" className="flex-1 py-4" />
          </figure>
        </div>
      }
      detailsTitle="What a workflow is made of"
      details={[
        ['Triggers', 'Start a workflow by hand, with a signed webhook, or on a schedule with a cron expression and a time zone.'],
        ['HTTP request', 'Calls an API through an integration. A GET can be tried up to 5 times, with pauses that double.'],
        ['Condition', 'Compares values and continues on one of two branches. Text and numbers are never converted silently.'],
        ['Transform', 'Builds the data that later steps or services need.'],
        ['Delay', 'Waits from seconds to 30 days. A waiting run occupies no worker.'],
        ['References', 'Any step can use the event and the results of earlier steps, with a fallback for missing values.'],
        ['Drafts and versions', 'Changes stay in the draft until you publish. A run finishes with the version it started with.'],
        ['When a step fails', 'Stop the run, or continue with the next step. You decide for each step.'],
      ]}
      limitsTitle="Where it ends"
      limits={[
        ['Size', '50 steps in a workflow, and conditions inside conditions up to 5 levels.'],
        ['Data', '256 KB for the event or one step, 1 MB for a whole run.'],
        ['Duration', 'One hour by default, up to 30 days.'],
        ['No code steps', 'There are no scripts, loops or calculations. Work like that belongs in a service that the workflow calls.'],
      ]}
    />
  );
}
