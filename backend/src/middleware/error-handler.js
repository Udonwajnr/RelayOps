import { isDatabaseUnavailable } from '../database/client.js';
import { AppError } from '../utils/app-error.js';

const REQUEST_ERRORS = {
  'entity.parse.failed': ['INVALID_JSON', 'Request body is not valid JSON'],
  'entity.too.large': ['PAYLOAD_TOO_LARGE', 'Request body is too large'],
};

function toAppError(err) {
  if (err instanceof AppError) return err;

  // Malformed requests rejected by Express itself: body-parser marks its errors
  // with `expose`, and the router throws URIError for bad percent-encoding.
  // A bare `status` is not trusted, because HTTP client errors carry one too.
  const status = err?.status;
  const isRequestError = err?.expose === true || err instanceof URIError;
  if (isRequestError && status >= 400 && status < 500) {
    const [code, message] = REQUEST_ERRORS[err.type] ?? [
      'BAD_REQUEST',
      'The request could not be processed',
    ];
    return new AppError(status, code, message, { cause: err });
  }

  // Tells clients and webhook senders that trying again can help.
  if (isDatabaseUnavailable(err)) {
    const message = 'The service is temporarily unavailable, please try again';
    return new AppError(503, 'SERVICE_UNAVAILABLE', message, { cause: err });
  }

  return new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred', { cause: err });
}

// Express identifies error handlers by their four-argument signature.
export function errorHandler(err, req, res, next) {
  const appError = toAppError(err);
  // Read by the metrics middleware. Codes are constants, never request data.
  res.locals.errorCode = appError.code;

  // The request logger picks up res.err, giving one log line per failed request.
  if (appError.statusCode >= 500) {
    res.err = appError.cause instanceof Error ? appError.cause : appError;
  }

  // Part of the response is already sent; Express can only drop the connection.
  if (res.headersSent) return next(err);

  res.status(appError.statusCode).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details && { details: appError.details }),
      requestId: req.id,
    },
  });
}
