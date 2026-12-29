'use client';

import { History, LayoutDashboard, Plug, Settings, Users, Workflow } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { OrganizationSwitcher } from '@/features/organizations/organization-switcher';
import { useOrganization } from '@/features/organizations/organization-context';
import { cx } from '@/lib/format';
import { Logo } from './logo';

const ITEMS = [
  { label: 'Overview', path: '', icon: LayoutDashboard },
  { label: 'Workflows', path: '/workflows', icon: Workflow },
  { label: 'Integrations', path: '/integrations', icon: Plug },
  { label: 'Executions', path: '/executions', icon: History },
  { label: 'Team', path: '/team', icon: Users },
  { label: 'Settings', path: '/settings', icon: Settings },
];

export function MainNavigation({ isCollapsed = false, onNavigate }) {
  const { path } = useOrganization();
  const pathname = usePathname();
  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-1">
        {ITEMS.map(({ label, path: rest, icon: Icon }) => {
          const href = path(rest);
          const isActive = rest ? pathname === href || pathname.startsWith(`${href}/`) : pathname === href;
          return (
            <li key={label}>
              <Link
                href={href}
                onClick={onNavigate}
                aria-current={isActive ? 'page' : undefined}
                title={isCollapsed ? label : undefined}
                className={cx(
                  'relative flex h-11 items-center gap-3 rounded-control px-3 transition-colors duration-150 md:h-9',
                  isActive
                    ? 'bg-sunken font-medium text-ink before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-accent'
                    : 'text-ink-muted hover:bg-sunken/60 hover:text-ink',
                )}
              >
                <Icon aria-hidden size={18} strokeWidth={1.75} className={cx('shrink-0', isActive && 'text-accent')} />
                <span className={isCollapsed ? 'sr-only' : undefined}>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AppSidebar({ isCollapsed }) {
  return (
    <aside
      className={cx(
        'sticky top-0 hidden h-dvh shrink-0 flex-col gap-4 border-r border-line px-3 py-3 md:flex',
        isCollapsed ? 'w-[66px]' : 'w-60',
      )}
    >
      <div className="flex h-8 items-center overflow-hidden px-2">
        <Logo className={isCollapsed ? 'w-5 gap-4 overflow-hidden' : ''} />
      </div>
      <OrganizationSwitcher isCollapsed={isCollapsed} />
      <MainNavigation isCollapsed={isCollapsed} />
    </aside>
  );
}
