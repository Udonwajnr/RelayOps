import { notFound } from 'next/navigation';
import { PageHero } from '@/features/marketing/section';
import { CONTACT_EMAIL, pageMetadata } from '@/features/marketing/site';

export const metadata = pageMetadata({
  title: 'Contact',
  description: 'How to reach the people behind RelayOps.',
  path: '/contact',
});

/** Exists only if an address is configured, so that no message can go nowhere. */
export default function ContactPage() {
  if (!CONTACT_EMAIL) notFound();
  return (
    <PageHero
      title="Write to us."
      action={
        <a href={`mailto:${CONTACT_EMAIL}`} className="rounded-control border-b border-accent pb-1 text-lead font-medium text-accent">
          {CONTACT_EMAIL}
        </a>
      }
    >
      If something failed, include the request ID from the error message. Please never send passwords, tokens or customer data.
    </PageHero>
  );
}
