import { KeyRound, LockKeyhole } from 'lucide-react';
import { StatusBadge } from '@/components/ui/status-badge';
import { Code, toJson } from '../code';
import { Tabs } from './tabs';

const result = (execution, response) => toJson({ execution, response });
const CASES = [
  {
    name: 'Success',
    status: 'SUCCEEDED',
    note: 'The answer is parsed and size-limited. Cookies are never passed on.',
    text: result(
      { status: 'SUCCEEDED', httpStatus: 200, attempts: 1, durationMs: 184, error: null },
      { status: 200, data: { id: 'cus_92', name: 'Mara Lindt' } },
    ),
    marked: [2, 3],
  },
  {
    name: 'Service down',
    status: 'FAILED',
    note: 'A GET is repeated with growing pauses. Other methods are not, because a repeat could charge a card twice.',
    text: result(
      {
        status: 'FAILED',
        httpStatus: 503,
        attempts: 3,
        durationMs: 1692,
        error: { code: 'UPSTREAM_ERROR', message: 'The service reported an internal error' },
      },
      null,
    ),
    marked: [4, 7],
  },
  {
    name: 'Private address',
    status: 'FAILED',
    note: 'Requests to private networks are refused when the connection is made, whatever the DNS name says.',
    text: result(
      {
        status: 'FAILED',
        httpStatus: null,
        attempts: 1,
        durationMs: 3,
        error: { code: 'DESTINATION_BLOCKED', message: 'This destination is not allowed' },
      },
      null,
    ),
    marked: [7],
  },
];

const SETTINGS = [
  ['Base URL', 'https://api.example.com/v2'],
  ['Time limit', '10 s'],
  ['Retries', 'GET only, up to 3 attempts'],
];

/** How an integration is set up, and what a request through it leaves behind. */
export function RequestDemo() {
  return (
    <figure className="overflow-hidden rounded-card border border-line bg-surface">
      <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <div className="flex flex-col gap-6 border-b border-line p-5 sm:p-6 lg:border-r lg:border-b-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-lg font-semibold">Billing API</p>
              <p className="text-body text-ink-muted">REST API connector</p>
            </div>
            <StatusBadge status="HEALTHY" />
          </div>
          <dl className="flex flex-col divide-y divide-line border-y border-line text-body">
            {SETTINGS.map(([name, value]) => (
              <div key={name} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-3">
                <dt className="text-ink-muted">{name}</dt>
                <dd className="font-mono text-code break-all">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex gap-3 rounded-control bg-sunken p-4">
            <KeyRound aria-hidden size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
            <div className="flex flex-col gap-1 text-body">
              <p className="font-medium">Bearer token stored</p>
              <p className="text-ink-muted">Encrypted. It can be replaced or revoked, but nobody can read it again, including you.</p>
            </div>
          </div>
        </div>
        <Tabs
          label="Results of a request"
          items={CASES.map(({ name, status, note, text, marked }) => ({
            name,
            content: (
              <div className="flex min-h-[390px] flex-col">
                <div className="flex flex-wrap items-center gap-3 px-4 pt-4 font-mono text-code">
                  <span>GET /customers/cus_92</span>
                  <StatusBadge status={status} className="font-sans" />
                </div>
                <Code text={text} label={`Result: ${name}`} marked={marked} className="flex-1 py-4" />
                <p className="flex min-h-14 items-center gap-2 border-t border-line px-4 py-3 text-body text-ink-muted">
                  <LockKeyhole aria-hidden size={14} className="hidden shrink-0 sm:block" />
                  {note}
                </p>
              </div>
            ),
          }))}
        />
      </div>
      <figcaption className="border-t border-line px-5 py-2.5 text-caption text-ink-subtle">Sample data in the format of the API</figcaption>
    </figure>
  );
}
