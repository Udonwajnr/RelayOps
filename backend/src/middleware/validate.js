import { AppError } from '../utils/app-error.js';

/**
 * Checks the given request parts against Zod schemas and puts the parsed values
 * on req.validated. Handlers read from there, never from the raw request.
 */
export function validate(schemas) {
  return (req, res, next) => {
    const details = [];
    const validated = { ...req.validated };

    for (const [part, schema] of Object.entries(schemas)) {
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          details.push({ in: part, field: issue.path.join('.'), message: issue.message });
        }
      }
    }

    if (details.length > 0) {
      return next(new AppError(400, 'VALIDATION_ERROR', 'The request is invalid', { details }));
    }
    req.validated = validated;
    next();
  };
}
