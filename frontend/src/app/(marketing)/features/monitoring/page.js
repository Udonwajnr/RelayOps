import { MonitorArt } from '@/features/marketing/art/scenes';
import { MonitorDemo } from '@/features/marketing/demos/monitor-demo';
import { FeaturePage } from '@/features/marketing/feature-page';
import { pageMetadata } from '@/features/marketing/site';

const href = '/features/monitoring';
export const metadata = pageMetadata({
  title: 'Monitoring',
  description: 'See every workflow run in RelayOps step by step, with its data, duration and error. Operators get metrics and dashboards.',
  path: href,
});

export default function MonitoringPage() {
  return (
    <FeaturePage
      href={href}
      art={MonitorArt}
      title="Know what ran, and why it stopped."
      intro="Each run keeps its steps, results and durations. You can answer the question without searching through log files."
      demo={<MonitorDemo />}
      detailsTitle="What you can see"
      details={[
        ['Overview', 'Runs over the last hours or days, succeeded and failed.'],
        ['One run', 'Trigger, version, input, and for each step the result, duration, attempts and error.'],
        ['Requests', 'Every call to an external service, including direct ones, with status and duration.'],
        ['Webhook deliveries', 'Accepted, repeated and rejected requests, and the reason for each rejection.'],
        ['Queue health', 'Whether a worker is running, and how many of your jobs wait, run or failed.'],
        ['Request IDs', 'Every answer of the API carries an ID that leads to its log line.'],
      ]}
      limitsTitle="For operators, and where it ends"
      limits={[
        ['Metrics', 'The API and the worker offer Prometheus metrics. Four Grafana dashboards and a set of alert rules come with the source code.'],
        ['No names in metrics', 'Metrics contain no organization, user or run IDs.'],
        ['No notifications yet', 'RelayOps does not send email or messages when a run fails. You have to look, or ask the API.'],
        ['Data is erased', 'The data of finished runs is erased after 30 days by default. The history itself stays.'],
      ]}
    />
  );
}
