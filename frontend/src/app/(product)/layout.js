import { Providers } from '@/components/providers';

export const metadata = { robots: { index: false } };

/** Everything that talks to the API. The website does without these providers. */
export default function ProductLayout({ children }) {
  return <Providers>{children}</Providers>;
}
