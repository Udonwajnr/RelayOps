'use client';

import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { Menu } from '@/components/ui/menu';
import { cx } from '@/lib/format';
import { roleLabel } from '@/lib/permissions';
import { useOrganization, useOrganizations } from './organization-context';

export function OrganizationSwitcher({ isCollapsed = false }) {
  const current = useOrganization();
  const { data = [] } = useOrganizations();
  const items = data.map(({ id, slug, name, role }) => ({
    key: id,
    label: name,
    hint: roleLabel(role),
    href: `/o/${slug}`,
    isCurrent: id === current.id,
    icon: id === current.id ? Check : Blank,
  }));
  return (
    <Menu
      label="Organizations"
      align="start"
      className="w-60"
      items={[...items, null, { label: 'New organization', icon: Plus, href: '/organizations/new' }]}
      trigger={(props) => (
        <button
          type="button"
          {...props}
          aria-label={`Organization: ${current.name}. Switch organization`}
          title={isCollapsed ? current.name : undefined}
          className="flex h-11 w-full items-center gap-2 rounded-control border border-line bg-surface px-2 text-left hover:bg-sunken"
        >
          <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-control bg-accent-soft text-caption font-semibold text-accent">
            {current.name.trim()[0].toUpperCase()}
          </span>
          <span className={cx('flex min-w-0 flex-1 flex-col', isCollapsed && 'sr-only')}>
            <span className="truncate font-medium">{current.name}</span>
          </span>
          {!isCollapsed && <ChevronsUpDown aria-hidden size={14} className="shrink-0 text-ink-subtle" />}
        </button>
      )}
    />
  );
}
const Blank = () => <span className="w-4 shrink-0" />;
