'use client';

import { createContext, use } from 'react';

/**
 * What nodes, connections and forms need from the editor: { dispatch, isReadOnly,
 * problems: Map(nodeId → problems), statuses: Map(stepId → status), plan,
 * triggerType, integrations, webhooks }.
 */
export const EditorContext = createContext(null);
export const useEditorContext = () => use(EditorContext);
