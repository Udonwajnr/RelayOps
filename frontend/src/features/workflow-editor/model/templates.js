/** The reference syntax of docs/WORKFLOW_DEFINITION.md, as far as an editor needs it. */
const EXPRESSION = /\{\{([^{}]*)\}\}/g;
const SEGMENT = /^[A-Za-z0-9_-]{1,100}$/;
const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);
export const STEP_ID = /^[a-z][a-z0-9_]{0,49}$/;
export const isStepId = (id) => STEP_ID.test(id) && !FORBIDDEN.has(id);

const isSingleValue = (text) => {
  try {
    const value = JSON.parse(text);
    return value === null || typeof value !== 'object';
  } catch {
    return false;
  }
};

/** Returns { references, error } for one text. A reference is a list of names. */
export function readTemplate(text) {
  const references = [];
  for (const [whole, source] of text.matchAll(EXPRESSION)) {
    const operator = source.indexOf('??');
    const path = (operator === -1 ? source : source.slice(0, operator)).trim().split('.');
    if (path.length < 2 || path.length > 20 || !path.every((part) => SEGMENT.test(part) && !FORBIDDEN.has(part))) {
      return { references, error: `${whole} is not a valid reference` };
    }
    if (operator !== -1 && !isSingleValue(source.slice(operator + 2))) {
      return { references, error: `${whole}: after ?? use a "text", a number, true, false or null` };
    }
    references.push(path);
  }
  const rest = text.replaceAll(EXPRESSION, '');
  return { references, error: rest.includes('{{') ? '"{{" must be followed by a reference and "}}"' : null };
}

/** The same for all texts in a JSON value. */
export function readTemplates(value) {
  if (typeof value === 'string') return readTemplate(value);
  if (value === null || typeof value !== 'object') return { references: [], error: null };
  const names = Array.isArray(value) ? [] : Object.keys(value);
  const forbidden = names.find((name) => FORBIDDEN.has(name));
  if (forbidden) return { references: [], error: `The name "${forbidden}" is not allowed` };
  const parts = Object.values(value).map(readTemplates);
  return {
    references: parts.flatMap(({ references }) => references),
    error: parts.find(({ error }) => error)?.error ?? null,
  };
}

/** Whether a text is one reference and nothing else. It then keeps the type of its value. */
export const isWholeReference = (text) => /^\{\{[^{}]*\}\}$/.test(text);

/** Follows the new ID of a step in everything that refers to it. */
export function renameReferences(value, from, to) {
  if (typeof value === 'string') {
    return value.replaceAll(new RegExp(`(\\{\\{\\s*steps\\.)${from}(?=[.\\s}?])`, 'g'), `$1${to}`);
  }
  if (Array.isArray(value)) return value.map((item) => renameReferences(item, from, to));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renameReferences(item, from, to)]));
}
