/** Set NEXT_PUBLIC_SITE_URL to the public address. Search engines need it. */
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || (vercelUrl ? `https://${vercelUrl}` : 'http://localhost:3000');

/** Without an address there is no contact page, and nothing links to one. */
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || null;

export const FEATURES = [
  {
    href: '/features/workflow-automation',
    name: 'Workflow automation',
    summary: 'Triggers, requests, conditions, transforms and delays on one canvas.',
  },
  {
    href: '/features/api-integrations',
    name: 'API integrations',
    summary: 'Call any HTTPS API with stored credentials and a record of every request.',
  },
  {
    href: '/features/background-processing',
    name: 'Background processing',
    summary: 'Jobs that wait, retry and survive a restart.',
  },
  {
    href: '/features/monitoring',
    name: 'Monitoring',
    summary: 'Every run, step by step, with its data, duration and error.',
  },
];

export const PAGES = [
  { href: '/features', name: 'Features' },
  { href: '/pricing', name: 'Pricing' },
  { href: '/about', name: 'About' },
  ...(CONTACT_EMAIL ? [{ href: '/contact', name: 'Contact' }] : []),
];

const IMAGE = { url: '/opengraph-image', width: 1200, height: 630, alt: 'RelayOps: automate the work between your APIs' };

/** Metadata of one page, with the fields that shared links show. */
export function pageMetadata({ title, description, path }) {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: 'RelayOps', type: 'website', images: [IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [IMAGE] },
  };
}
