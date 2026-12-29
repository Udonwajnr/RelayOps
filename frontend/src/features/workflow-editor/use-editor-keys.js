'use client';

import { useEffect, useEffectEvent } from 'react';

const isTyping = (target) => target.closest?.('input, textarea, select');
/** Where keys already have a meaning. */
const isBusy = (target) => isTyping(target) || target.closest?.('button, dialog, [role="menu"]');

/** Ctrl/⌘ S saves, Z undoes, Shift Z redoes, Delete removes what is selected, Escape deselects. */
export function useEditorKeys({ graph, dispatch, isReadOnly, onSave }) {
  const onKeyDown = useEffectEvent((event) => {
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const { target } = event;
    if (event.key === 'Escape' && !isBusy(target)) dispatch({ type: 'select', id: null });
    if (isReadOnly) return;
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key === 's') {
        event.preventDefault();
        onSave();
      } else if (!isTyping(target) && (key === 'z' || key === 'y')) {
        event.preventDefault();
        dispatch({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }
      return;
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && !isBusy(target)) {
      const idsOf = (items) => items.filter(({ selected }) => selected).map(({ id }) => id);
      const nodeIds = idsOf(graph.nodes);
      const edgeIds = idsOf(graph.edges);
      if (nodeIds.length + edgeIds.length === 0) return;
      event.preventDefault();
      dispatch({ type: 'remove', nodeIds, edgeIds });
    }
  });
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
