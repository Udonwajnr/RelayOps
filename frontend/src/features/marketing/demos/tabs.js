'use client';

import { useId, useState } from 'react';
import { cx } from '@/lib/format';

/** items: { name, content }. Arrow keys move between tabs. */
export function Tabs({ label, items, className }) {
  const id = useId();
  const [active, setActive] = useState(0);
  const move = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (active + step + items.length) % items.length;
    setActive(next);
    event.currentTarget.children[next].focus();
  };
  return (
    <div className={cx('flex min-w-0 flex-col', className)}>
      <div role="tablist" aria-label={label} onKeyDown={move} className="flex overflow-x-auto border-b border-line">
        {items.map(({ name }, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-selected={index === active}
            aria-controls={`${id}-panel`}
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
            className="shrink-0 border-b-2 border-transparent px-4 py-3 text-body font-medium text-ink-muted -outline-offset-2 hover:text-ink aria-selected:border-accent aria-selected:text-ink"
          >
            {name}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`} className="min-w-0 flex-1">
        <div key={active} className="swap">
          {items[active].content}
        </div>
      </div>
    </div>
  );
}
