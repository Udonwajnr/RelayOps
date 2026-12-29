'use client';

import Link from 'next/link';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { cx } from '@/lib/format';

const GAP = 4;
const MARGIN = 8;

function place(menu, trigger, align) {
  const button = trigger.getBoundingClientRect();
  const { width, height } = menu.getBoundingClientRect();
  const left = align === 'end' ? button.right - width : button.left;
  const fitsBelow = button.bottom + GAP + height <= window.innerHeight - MARGIN;
  const top = fitsBelow ? button.bottom + GAP : Math.max(MARGIN, button.top - GAP - height);
  menu.style.left = `${Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN))}px`;
  menu.style.top = `${top}px`;
}

/**
 * An action menu. `trigger` receives the properties for the button that opens it.
 * Items: { label, icon, onSelect | href, isDanger, isCurrent, hint }, or null for
 * a divider.
 */
export function Menu({ label, items, trigger, align = 'end', className }) {
  const id = useId();
  const menuRef = useRef(null);
  const buttonRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    return () => menu.hidePopover?.();
  }, []);

  const options = () => [...menuRef.current.querySelectorAll('[role="menuitem"]')];
  const close = () => {
    menuRef.current.hidePopover();
    buttonRef.current?.focus();
  };

  function onKeyDown(event) {
    const all = options();
    const index = all.indexOf(document.activeElement);
    const targets = {
      ArrowDown: all[(index + 1) % all.length],
      ArrowUp: all[(index - 1 + all.length) % all.length],
      Home: all[0],
      End: all.at(-1),
    };
    let target = targets[event.key];
    if (!target && /^[a-z0-9]$/i.test(event.key) && !event.metaKey && !event.ctrlKey) {
      const rest = [...all.slice(index + 1), ...all.slice(0, index + 1)];
      target = rest.find((item) => item.textContent.trim().toLowerCase().startsWith(event.key.toLowerCase()));
    }
    if (event.key === 'Tab') menuRef.current.hidePopover();
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    target.focus();
  }

  const itemClass = (item) =>
    cx(
      'flex min-h-8 w-full items-center gap-2 rounded-control px-2 py-1 text-left hover:bg-sunken focus-visible:bg-sunken focus-visible:outline-offset-[-2px]',
      item.isDanger ? 'text-danger' : 'text-ink',
    );
  const contentOf = ({ icon: Icon, label: text, hint, isCurrent }) => (
    <>
      {Icon && <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cx('truncate', isCurrent && 'font-medium')}>{text}</span>
        {hint && <span className="truncate text-caption text-ink-subtle">{hint}</span>}
      </span>
    </>
  );

  return (
    <>
      {trigger({
        ref: buttonRef,
        'aria-haspopup': 'menu',
        'aria-expanded': isOpen,
        'aria-controls': id,
        popoverTarget: id,
      })}
      <div
        ref={menuRef}
        id={id}
        popover="auto"
        role="menu"
        tabIndex={-1}
        aria-label={label}
        onKeyDown={onKeyDown}
        onToggle={(event) => {
          const willOpen = event.newState === 'open';
          setIsOpen(willOpen);
          if (!willOpen) return;
          place(menuRef.current, buttonRef.current, align);
          options()[0]?.focus();
        }}
        // Inside React Flow, the surrounding layer lets clicks through to the canvas.
        className={cx(
          'nodrag nopan pointer-events-auto fixed inset-auto m-0 max-h-[60vh] w-56 overflow-y-auto rounded-overlay border border-line bg-surface p-1 text-ink shadow-overlay',
          className,
        )}
      >
        {items.map((item, index) => {
          if (item === null) return <div key={`divider-${index}`} role="separator" className="my-1 border-t border-line" />;
          const shared = { role: 'menuitem', tabIndex: -1, className: itemClass(item) };
          return item.href ? (
            <Link
              key={item.label}
              href={item.href}
              aria-current={item.isCurrent || undefined}
              onClick={() => menuRef.current.hidePopover()}
              {...shared}
            >
              {contentOf(item)}
            </Link>
          ) : (
            <button
              key={item.key ?? item.label}
              type="button"
              aria-current={item.isCurrent || undefined}
              onClick={() => {
                close();
                item.onSelect();
              }}
              {...shared}
            >
              {contentOf(item)}
            </button>
          );
        })}
      </div>
    </>
  );
}
