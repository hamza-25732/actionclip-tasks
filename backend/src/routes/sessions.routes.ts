import { Router } from 'express';
import { z } from 'zod';
import * as controller from '../controllers/sessions.controller';
import { asyncHandler } from '../middleware/errorHandler';
import { validate } from '../middleware/validate';

const ListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().datetime().optional(),
});

const IdParamSchema = z.object({ id: z.string().uuid() });
const PatchItemSchema = z.object({ completed: z.boolean() });

export const sessionsRouter = Router();

sessionsRouter.get('/', validate(ListQuerySchema, 'query'), asyncHandler(controller.list));

sessionsRouter.get(
  '/:id',
  validate(IdParamSchema, 'params'),
  asyncHandler(controller.get),
);

sessionsRouter.delete(
  '/:id',
  validate(IdParamSchema, 'params'),
  asyncHandler(controller.remove),
);

/** Mounted separately at /action-items — items are addressed independently of sessions. */
export const actionItemsRouter = Router();

actionItemsRouter.patch(
  '/:id',
  validate(IdParamSchema, 'params'),
  validate(PatchItemSchema),
  asyncHandler(controller.patchItem),
);
