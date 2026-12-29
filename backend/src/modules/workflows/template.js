import { jsonBytes } from '../../utils/json-limits.js';
import { JobFailure } from '../jobs/job-failure.js';
import { LIMITS } from './limits.js';

const EXPRESSION = /\{\{([^{}]*)\}\}/g;
const SEGMENT = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_SEGMENTS = 20;
const MAX_EXPRESSION = 500;
export const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

/** Thrown for text that is not valid. The message is shown to the author. */
export class TemplateError extends Error {}

function parseExpression(source) {
  if (source.length > MAX_EXPRESSION) throw new TemplateError('An expression is too long');
  const operator = source.indexOf('??');
  const path = (operator === -1 ? source : source.slice(0, operator)).trim().split('.');
  if (path.length < 2 || path.length > MAX_SEGMENTS || !path.every((part) => SEGMENT.test(part))) {
    throw new TemplateError(`"{{${source}}}" is not a valid reference`);
  }
  if (path.some((part) => FORBIDDEN_KEYS.has(part))) {
    throw new TemplateError(`"{{${source}}}" uses a name that is not allowed`);
  }
  if (operator === -1) return { path };
  let fallback;
  try {
    fallback = JSON.parse(source.slice(operator + 2));
  } catch {
    fallback = undefined;
  }
  if (fallback === undefined || (typeof fallback === 'object' && fallback !== null)) {
    throw new TemplateError(`"{{${source}}}": after ?? use a "text", a number, true, false or null`);
  }
  return { path, fallback };
}

/** Splits text into plain strings and references. There is no other syntax. */
export function parseTemplate(text) {
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(EXPRESSION)) {
    if (match.index > end) parts.push(text.slice(end, match.index));
    parts.push(parseExpression(match[1]));
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push(text.slice(end));
  if (parts.some((part) => typeof part === 'string' && part.includes('{{'))) {
    throw new TemplateError('"{{" must be followed by a reference and "}}"');
  }
  return parts;
}

/** All references in a JSON value. Also rejects property names that are not allowed. */
export function findReferences(value) {
  if (typeof value === 'string') {
    if (value.includes('\0')) throw new TemplateError('Text must not contain NUL characters');
    return parseTemplate(value).filter((part) => typeof part === 'object');
  }
  if (value === null || typeof value !== 'object') return [];
  if (!Array.isArray(value)) {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key) || key.includes('\0')) {
        throw new TemplateError(`The property name "${key}" is not allowed`);
      }
    }
  }
  return Object.values(value).flatMap(findReferences);
}

/**
 * Follows a path through plain data. Only an object's own properties and array
 * positions are reachable, never anything inherited or computed.
 */
function lookup(data, path) {
  let current = data;
  for (const part of path) {
    if (current === null || typeof current !== 'object') return undefined;
    const isAllowed = Array.isArray(current) ? /^\d{1,9}$/.test(part) : !FORBIDDEN_KEYS.has(part);
    if (!isAllowed || !Object.hasOwn(current, part)) return undefined;
    current = current[part];
  }
  return current;
}

/**
 * Creates a function that replaces references in a JSON value with data.
 *
 * Text that is exactly one reference takes over the value with its type.
 * Otherwise the value becomes part of the text. A missing value without a
 * fallback fails the step, unless `allowMissing` is set: then the whole text
 * becomes undefined. `encode` is applied to values placed inside text.
 */
export function createResolver(data) {
  let budget = LIMITS.outputBytes;

  function read({ path, fallback }) {
    let value = lookup(data, path);
    // null counts as missing, so that a fallback also covers it.
    if ((value === undefined || value === null) && fallback !== undefined) value = fallback;
    if (value !== undefined) {
      budget -= jsonBytes(value);
      if (budget < 0) {
        throw new JobFailure('DATA_TOO_LARGE', 'The references of this step resolve to too much data');
      }
    }
    return value;
  }

  function resolveText(text, options) {
    const parts = parseTemplate(text);
    const values = parts.map((part) => {
      if (typeof part === 'string') return part;
      const value = read(part);
      if (value === undefined && !options.allowMissing) {
        const name = part.path.join('.');
        throw new JobFailure('MISSING_VALUE', `"${name}" has no value, and there is no fallback`);
      }
      return value;
    });
    if (values.includes(undefined)) return undefined;
    const isWhole = parts.length === 1 && typeof parts[0] === 'object';
    if (isWhole && !options.encode) return values[0];
    return values
      .map((value, index) => {
        if (typeof parts[index] === 'string') return value;
        const inText = typeof value === 'string' ? value : JSON.stringify(value);
        return options.encode ? options.encode(inText) : inText;
      })
      .join('');
  }

  return function resolve(value, options = {}) {
    if (typeof value === 'string') return resolveText(value, options);
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((item) => resolve(item, options));
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, resolve(item, options)]),
    );
  };
}
