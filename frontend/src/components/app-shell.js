'use client';

import { useState } from 'react';
import { readPreference, savePreference } from '@/lib/preferences';
import { AppHeader } from './app-header';
import { AppSidebar } from './app-sidebar';
import { LoadingSkeleton, Skeleton } from './ui/states';

/** Rendered once, by the organization layout, around every page. */
export function AppShell({ children }) {
  const [isCollapsed, setIsCollapsed] = useState(() => readPreference('sidebar') === 'collapsed');
  const toggle = () => {
    savePreference('sidebar', isCollapsed ? null : 'collapsed');
    setIsCollapsed(!isCollapsed);
  };
  return (
    <div className="flex min-h-dvh">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-40 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <AppSidebar isCollapsed={isCollapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader isCollapsed={isCollapsed} onToggle={toggle} />
        <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
          {children}
        </main>
      </div>
    </div>
  );
}

/** The usual page: padded, with a readable maximum width. */
export const PageBody = ({ className = '', children }) => (
  <div className={`mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6 xl:px-8 ${className}`}>{children}</div>
);

export const PageSkeleton = () => (
  <LoadingSkeleton label="Loading page" className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6 xl:px-8">
    <Skeleton className="h-7 w-48" />
    <Skeleton className="h-24" />
    <Skeleton className="h-64" />
  </LoadingSkeleton>
);

export const ShellSkeleton = () => (
  <div className="flex min-h-dvh">
    <div className="hidden w-60 shrink-0 flex-col gap-3 border-r border-line p-3 md:flex">
      <Skeleton className="h-8" />
      <Skeleton className="h-11" />
      <Skeleton className="h-52" />
    </div>
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="h-14 border-b border-line md:h-12" />
      <PageSkeleton />
    </div>
  </div>
);
