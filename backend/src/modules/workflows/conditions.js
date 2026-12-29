import { isDeepStrictEqual } from 'node:util';
import { JobFailure } from '../jobs/job-failure.js';

const isMissing = (value) => value === undefined || value === null;

function compareNumbers(left, right, compare) {
  if (isMissing(left)) return false;
  // Text is not converted: "10" < "9" and "" == 0 are the usual surprises.
  if (typeof left !== 'number' || typeof right !== 'number') {
    throw new JobFailure('INVALID_COMPARISON', 'greater_than and less_than need two numbers');
  }
  return compare(left, right);
}

function contains(left, right) {
  if (isMissing(left)) return false;
  if (Array.isArray(left)) return left.some((item) => isDeepStrictEqual(item, right));
  if (typeof left === 'string' && typeof right === 'string') return left.includes(right);
  throw new JobFailure('INVALID_COMPARISON', 'contains needs a list, or two texts');
}

function isEmpty(value) {
  if (isMissing(value) || value === '') return true;
  return typeof value === 'object' && Object.keys(value).length === 0;
}

const equals = (left, right) => isDeepStrictEqual(left ?? null, right ?? null);

/** Operators that compare with `right`. */
export const BINARY_OPERATORS = {
  equals,
  not_equals: (left, right) => !equals(left, right),
  greater_than: (left, right) => compareNumbers(left, right, (a, b) => a > b),
  less_than: (left, right) => compareNumbers(left, right, (a, b) => a < b),
  contains,
};
/** Operators that look at `left` only. */
export const UNARY_OPERATORS = {
  exists: (value) => !isMissing(value),
  is_empty: isEmpty,
};
const OPERATORS = { ...BINARY_OPERATORS, ...UNARY_OPERATORS };

/** `rules` is a list of `{ left, operator, right }`; `match` is "all" or "any". */
export function evaluateConditions({ match, rules }, resolve) {
  // Every rule is evaluated, so that a broken one is found regardless of order.
  const results = rules.map(({ left, operator, right }) =>
    OPERATORS[operator](
      resolve(left, { allowMissing: true }),
      resolve(right, { allowMissing: true }),
    ),
  );
  return match === 'all' ? results.every(Boolean) : results.some(Boolean);
}
