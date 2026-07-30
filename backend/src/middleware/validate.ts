import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { AppError } from '../lib/AppError';

type Source = 'body' | 'query' | 'params';

/**
 * Validates and *replaces* the source with the parsed value, so controllers may treat
 * `req.body` as the schema's output type without re-checking anything.
 */
export function validate(schema: ZodSchema, source: Source = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(
        new AppError(
          'VALIDATION_ERROR',
          'Request validation failed.',
          400,
          result.error.issues.map((i) => ({
            field: i.path.join('.') || '(root)',
            message: i.message,
          })),
        ),
      );
      return;
    }
    // `req.query` is a getter on Express 5; assigning through `Object.assign` keeps this
    // working on both major versions.
    if (source === 'query') Object.assign(req.query, result.data);
    else req[source] = result.data;
    next();
  };
}
