import { IntegrationsArt } from '@/features/marketing/art/scenes';
import { RequestDemo } from '@/features/marketing/demos/request-demo';
import { FeaturePage } from '@/features/marketing/feature-page';
import { pageMetadata } from '@/features/marketing/site';

const href = '/features/api-integrations';
export const metadata = pageMetadata({
  title: 'API integrations',
  description: 'Connect any HTTPS API to RelayOps. Credentials are stored encrypted, and every request leaves a record.',
  path: href,
});

export default function ApiIntegrationsPage() {
  return (
    <FeaturePage
      href={href}
      art={IntegrationsArt}
      title="One place for every API you call."
      intro="Address, credential, time limit and retries are set once. Workflows and requests use them without ever seeing the secret."
      demo={<RequestDemo />}
      detailsTitle="What an integration does"
      details={[
        ['Any REST API', 'Give the base URL and a path to test. Workflows then call it with a method and a path.'],
        ['Five kinds of authentication', 'None, API key in a header or the query, bearer token, user name and password, or an OAuth 2.0 access token.'],
        ['Connection test', 'Checks address, certificate and credential before you rely on them.'],
        ['Clear results', 'Failures get a stable code: a time limit, a refused login, a service that is down, or a rejected request.'],
        ['Careful repetition', 'Only GET requests are repeated. A POST that timed out may have worked, so a person has to look.'],
        ['Protected targets', 'Requests to private networks and redirects to other origins are refused, so a credential cannot end up at a stranger.'],
      ]}
      limitsTitle="Where it ends"
      limits={[
        ['Connectors', 'The REST connector is the one for real services. Two more, for JSONPlaceholder and Postman Echo, are there to try things out.'],
        ['OAuth', 'You provide the tokens. RelayOps does not run the sign-in at the service and does not renew expired tokens.'],
        ['Time', 'One attempt takes at most 30 seconds.'],
        ['Reachability', 'Only public addresses over HTTPS. Services inside your own network cannot be called.'],
      ]}
    />
  );
}
