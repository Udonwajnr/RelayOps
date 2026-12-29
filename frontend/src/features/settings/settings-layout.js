'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PageBody } from '@/components/app-shell';
import { PageHeader } from '@/components/ui/page-header';
import { useOrganization } from '@/features/organizations/organization-context';
import { cx } from '@/lib/format';

const SECTIONS = [
  { label: 'Profile', path: '/settings' },
  { label: 'Security', path: '/settings/security' },
  { label: 'Organization', path: '/settings/organization' },
  { label: 'Team', path: '/team' },
];

export function SettingsLayout({ children }) {
  const { path } = useOrganization();
  const pathname = usePathname();
  return (
    <PageBody>
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-6 md:flex-row md:gap-12">
        <nav aria-label="Settings" className="-mx-1 overflow-x-auto px-1 py-1 md:w-44 md:shrink-0">
          <ul className="flex gap-1 md:flex-col">
            {SECTIONS.map(({ label, path: rest }) => {
              const isCurrent = pathname === path(rest);
              return (
                <li key={rest}>
                  <Link
                    href={path(rest)}
                    aria-current={isCurrent ? 'page' : undefined}
                    className={cx('flex h-11 items-center rounded-control px-3 md:h-8', isCurrent ? 'bg-sunken font-medium' : 'text-ink-muted hover:bg-sunken/60 hover:text-ink')}
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="flex max-w-xl min-w-0 flex-1 flex-col gap-8">{children}</div>
      </div>
    </PageBody>
  );
}
