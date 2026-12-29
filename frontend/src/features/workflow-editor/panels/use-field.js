'use client';

import { createContext, use, useMemo } from 'react';
import { useEditorContext } from '../editor-context';
import { referencesFor } from '../model/validate';

/** The node in the panel: { id, form, change, problems }. */
export const PanelContext = createContext(null);

export function usePanel() {
  const { id, form, change, problems } = use(PanelContext);
  /** The first problem of a field, or of anything inside it. */
  const errorOf = (field) => problems.find((problem) => problem.field === field || problem.field.startsWith(`${field}.`))?.message;
  /** Properties for a control whose value is one entry of the form. */
  const bind = (name) => ({ value: form[name], onChange: (event) => change({ [name]: event.target.value }) });
  return { id, form, change, errorOf, bind };
}

/** null when nothing can be inserted. */
export function useReferences() {
  const { plan, triggerType, isReadOnly } = useEditorContext();
  const { id } = use(PanelContext);
  return useMemo(() => (isReadOnly ? null : referencesFor(id, plan, triggerType)), [id, plan, triggerType, isReadOnly]);
}
