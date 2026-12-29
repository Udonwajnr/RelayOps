'use client';

import { usePathname, useSearchParams } from 'next/navigation';

/**
 * Filters and sorting that live in the URL, so a view can be shared and
 * survives a reload. Values equal to their default are left out.
 */
export function useUrlState(defaults) {
  const params = useSearchParams();
  const pathname = usePathname();
  const values = Object.fromEntries(
    Object.entries(defaults).map(([key, fallback]) => [key, params.get(key) ?? fallback]),
  );
  const update = (changes) => {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(changes)) {
      if (value === defaults[key]) next.delete(key);
      else next.set(key, value);
    }
    const text = next.toString();
    window.history.replaceState(null, '', text ? `${pathname}?${text}` : pathname);
  };
  const isFiltered = Object.keys(defaults).some((key) => values[key] !== defaults[key]);
  const reset = () => window.history.replaceState(null, '', pathname);
  return { values, update, isFiltered, reset };
}
