// custom error class with name, http code and status message
export class AppError extends Error {
  constructor(code, status, message, options = {}) {
    super(message, options);

    this.name = 'AppError';
    this.code = code;
    this.status = status;

    Error.captureStackTrace?.(this, AppError);
  }
}