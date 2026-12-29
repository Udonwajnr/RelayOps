import { Code, toJson } from '../code';
import { Tabs } from './tabs';

const START = `# The same key never starts a second run
curl -X POST "$API/workflows/$WORKFLOW_ID/execute?organizationId=$ORG_ID" \\
  -H "Authorization: Bearer $TOKEN" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: ord_4821" \\
  -d '{ "input": { "id": "ord_4821", "total": 1840 } }'

# 202 Accepted
{
  "data": {
    "status": "QUEUED",
    "trigger": "MANUAL",
    "version": 3
  }
}`;

const SIGN = `BODY='{"id":"ord_4821","total":1840}'

# Sign exactly the bytes that you send
SIGNATURE=$(printf '%s' "$BODY" \\
  | openssl dgst -sha256 -hmac "$SECRET" -r | cut -d' ' -f1)

curl -X POST "$HOOK_URL" \\
  -H "Content-Type: application/json" \\
  -H "X-Signature: $SIGNATURE" \\
  -d "$BODY"

# 202 Accepted
{ "data": { "status": "accepted" } }`;

export const DEFINITION = {
  schemaVersion: 1,
  trigger: { type: 'webhook', webhookId: '…' },
  settings: {},
  steps: [
    {
      id: 'is_large',
      type: 'condition',
      rules: [{ left: '{{trigger.body.total}}', operator: 'greater_than', right: 1000 }],
      then: [{ id: 'wait', type: 'delay', seconds: 600 }],
      else: [],
    },
  ],
};

export function DeveloperExamples() {
  return (
    <Tabs
      label="Examples"
      className="overflow-hidden rounded-card border border-line bg-surface"
      items={[
        { name: 'Start a run', content: <Code text={START} label="Start a run" marked={[4]} className="min-h-[460px] py-4" /> },
        { name: 'Send an event', content: <Code text={SIGN} label="Send an event" marked={[8]} className="min-h-[460px] py-4" /> },
        { name: 'Define a workflow', content: <Code text={toJson(DEFINITION)} label="Define a workflow" className="max-h-[460px] min-h-[460px] py-4" /> },
      ]}
    />
  );
}
