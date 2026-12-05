import { AppError } from '../lib/errors.js';

// Errors indicating that MySQL cannot be reached or accessed.
const DB_CONNECTION_ERRORS = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'PROTOCOL_SEQUENCE_TIMEOUT',
  'ER_CON_COUNT_ERROR',
  'ER_ACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR'
]);

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let error = err;

  // Invalid JSON.
  if (err.type === 'entity.parse.failed') {
    error = new AppError('VALIDATION_ERROR', {
      message: 'Request body must contain valid JSON.',
      details: [{
        field: 'body',
        message: 'Request body must contain valid JSON.'
      }],
      cause: err
    });
  }

  // Oversized request body.
  else if (err.type === 'entity.too.large') {
    error = new AppError('VALIDATION_ERROR', {
      message: 'Request body is too large.',
      details: [{
        field: 'body',
        message: 'Request body is too large.'
      }],
      cause: err
    });
  }

  // Database connection failures.
  else if (
    !(err instanceof AppError) &&
    DB_CONNECTION_ERRORS.has(err.code)
  ) {
    error = new AppError('DB_UNAVAILABLE', {
      cause: err
    });
  }

  // Unexpected errors.
  if (!(error instanceof AppError)) {
    error = new AppError('INTERNAL', {
      cause: error
    });
  }

  // Log server-side errors.
  if (error.status >= 500) {
    console.error(
      `[${req.method} ${req.originalUrl}]`,
      error
    );
  }

  const response = {
    error: {
      code: error.code,
      message: error.message
    }
  };

  if (error.details !== undefined) {
    response.error.details = error.details;
  }

  return res.status(error.status).json(response);
}