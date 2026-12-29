'use client';

import { LogOut, Menu as MenuIcon, Moon, PanelLeft, Sun, User, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { OrganizationSwitcher } from '@/features/organizations/organization-switcher';
import { useOrganization } from '@/features/organizations/organization-context';
import { isLightTheme, setTheme } from '@/lib/preferences';
import { logout, useSession } from '@/lib/session';
import { MainNavigation } from './app-sidebar';
import { Logo } from './logo';
import { IconButton } from './ui/button';
import { Menu } from './ui/menu';
import { toast } from './ui/toaster';

const initialsOf = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');

function UserMenu() {
  const { user } = useSession();
  const { path } = useOrganization();
  const [isLight, setIsLight] = useState(isLightTheme);
  const signOut = () =>
    logout().catch(() =>
      toast('You are signed out here, but the server could not be told. Close the browser on a shared device.', { isError: true }),
    );
  return (
    <Menu
      label="Account"
      className="w-60"
      items={[
        { label: user.name, hint: user.email, icon: User, href: path('/settings') },
        null,
        {
          label: isLight ? 'Use dark theme' : 'Use light theme',
          icon: isLight ? Moon : Sun,
          onSelect: () => {
            setTheme(isLight ? 'dark' : 'light');
            setIsLight(!isLight);
          },
        },
        { label: 'Sign out', icon: LogOut, onSelect: signOut },
      ]}
      trigger={(props) => (
        <button
          type="button"
          {...props}
          aria-label={`Account: ${user.name}`}
          title={user.name}
          className="flex size-11 items-center justify-center rounded-full md:size-8"
        >
          <span aria-hidden className="flex size-8 items-center justify-center rounded-full border border-line bg-sunken text-caption font-medium hover:border-line-strong">
            {initialsOf(user.name)}
          </span>
        </button>
      )}
    />
  );
}

/** Below 768 px. A modal dialog, so focus stays inside and Escape closes it. */
function MobileNavigation() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => dialog.close();
  }, []);
  // The menu is of no use on a wide screen, and would block it.
  useEffect(() => {
    const isWide = window.matchMedia('(min-width: 768px)');
    const close = () => isWide.matches && ref.current?.close();
    isWide.addEventListener('change', close);
    return () => isWide.removeEventListener('change', close);
  }, []);
  const close = () => ref.current.close();
  return (
    <>
      <IconButton label="Open navigation" icon={MenuIcon} onClick={() => ref.current.showModal()} className="size-11 md:hidden" />
      <dialog
        ref={ref}
        aria-label="Navigation"
        onClick={(event) => event.target === ref.current && close()}
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-line bg-canvas p-0 text-ink"
      >
        <div className="flex h-full flex-col gap-4 p-3">
          <div className="flex items-center justify-between pl-2">
            <Logo />
            <IconButton label="Close navigation" icon={X} onClick={close} className="size-11" />
          </div>
          <OrganizationSwitcher />
          <MainNavigation onNavigate={close} />
        </div>
      </dialog>
    </>
  );
}

export function AppHeader({ isCollapsed, onToggle }) {
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between border-b border-line bg-canvas px-2 md:h-12 md:px-4">
      <div className="flex items-center gap-1">
        <MobileNavigation />
        <IconButton
          label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          icon={PanelLeft}
          size="sm"
          aria-expanded={!isCollapsed}
          onClick={onToggle}
          className="max-md:hidden"
        />
        <Logo className="md:hidden" />
      </div>
      <UserMenu />
    </header>
  );
}
