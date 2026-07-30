export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'INTEGRATION_AUTH'
  | 'NOT_FOUND'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'TRANSCRIPTION_FAILED'
  | 'PARSE_FAILED'
  | 'INTEGRATION_FAILED'
  /** The server has no credentials for this integration — a config gap, not a user error. */
  | 'INTEGRATION_NOT_CONFIGURED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'INTERNAL_ERROR';

const DEFAULT_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  INTEGRATION_AUTH: 401,
  NOT_FOUND: 404,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  TRANSCRIPTION_FAILED: 502,
  PARSE_FAILED: 502,
  INTEGRATION_FAILED: 502,
  INTEGRATION_NOT_CONFIGURED: 503,
  UPSTREAM_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};

/**
 * The only error type controllers and services should throw. `errorHandler` is the single
 * place that turns one of these into a response body.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  /** Safe-to-expose context. Never put a token or an upstream raw body in here. */
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, status?: number, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status ?? DEFAULT_STATUS[code];
    if (details !== undefined) this.details = details;
    Error.captureStackTrace?.(this, AppError);
  }

  static isAppError(err: unknown): err is AppError {
    return err instanceof AppError;
  }
}
