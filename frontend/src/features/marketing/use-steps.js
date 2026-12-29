'use client';

import { useEffect, useState } from 'react';

export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Walks once from the first to the last step and stops there. Choosing a step
 * stops the walk. Without motion, it starts at the end.
 */
export function useSteps(count, everyMs) {
  const [state, setState] = useState({ index: 0, isPlaying: true });
  const { index, isPlaying } = state;
  useEffect(() => {
    if (!isPlaying) return undefined;
    const isStill = prefersReducedMotion();
    const timer = setTimeout(
      () => {
        const next = isStill ? count - 1 : index + 1;
        setState({ index: next, isPlaying: next < count - 1 });
      },
      isStill ? 0 : everyMs,
    );
    return () => clearTimeout(timer);
  }, [index, isPlaying, count, everyMs]);
  return {
    index,
    isPlaying,
    select: (next) => setState({ index: next, isPlaying: false }),
    replay: () => setState({ index: 0, isPlaying: true }),
  };
}
