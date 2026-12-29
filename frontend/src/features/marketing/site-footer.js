import Link from 'next/link';
import { Logo } from '@/components/logo';
import { FEATURES, PAGES } from './site';

const COLUMNS = [
  { title: 'Product', links: FEATURES },
  { title: 'RelayOps', links: PAGES },
  { title: 'Account', links: [{ href: '/login', name: 'Sign in' }, { href: '/register', name: 'Create an account' }] },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto grid max-w-[1360px] gap-12 px-4 py-16 md:grid-cols-[1.4fr_2fr] md:px-8">
        <div className="flex flex-col gap-4">
          <Logo className="text-lg" />
          <p className="max-w-xs text-ink-muted">Workflow automation and API integration for teams that need to know what ran.</p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3">
          {COLUMNS.map(({ title, links }) => (
            <div key={title} className="flex flex-col gap-3">
              <h2 className="text-body font-medium text-ink-subtle">{title}</h2>
              <ul className="flex flex-col gap-1">
                {links.map(({ href, name }) => (
                  <li key={href}>
                    <Link href={href} prefetch={false} className="inline-block py-1 text-[0.9375rem] text-ink-muted hover:text-ink">
                      {name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
