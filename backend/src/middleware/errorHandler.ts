import type { NextFunction, Request, Response } from 'express';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import { isProduction } from '../config/env';
import { AppError } from '../lib/AppError';
import { logger } from '../lib/logger';

export type AsyncHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<unknown>;

/** Express 4 does not await handlers; without this a rejection becomes an open socket. */
export function asyncHandler(fn: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

export function notFound(req: Request, res: Response): void {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}`, request_id: req.requestId },
  });
}

function toAppError(err: unknown): AppError {
  if (AppError.isAppError(err)) return err;

  if (err instanceof ZodError) {
    return new AppError('VALIDATION_ERROR', 'Request validation failed.', 400, err.issues);
  }

  if (err instanceof MulterError) {
    return err.code === 'LIMIT_FILE_SIZE'
      ? new AppError('PAYLOAD_TOO_LARGE', 'The audio file is too large.')
      : new AppError('VALIDATION_ERROR', `Upload rejected: ${err.message}`);
  }

  return new AppError('INTERNAL_ERROR', 'Something went wrong.');
}

/** The only place an error becomes a response body. */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express needs arity 4.
  _next: NextFunction,
): void {
  const appError = toAppError(err);

  const log = appError.status >= 500 ? logger.error : logger.warn;
  log(appError.message, {
    code: appError.code,
    status: appError.status,
    request_id: req.requestId,
    path: req.path,
    ...(appError.status >= 500 && err instanceof Error ? { stack: err.stack } : {}),
  });

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      request_id: req.requestId,
      // Validation details help the client; internal details never leave the server.
      ...(appError.details !== undefined && !isProduction ? { details: appError.details } : {}),
      ...(appError.code === 'VALIDATION_ERROR' && appError.details !== undefined
        ? { details: appError.details }
        : {}),
    },
  });
}
