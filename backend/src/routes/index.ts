import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { audioRouter } from './audio.routes';
import { integrationsRouter } from './integrations.routes';
import { actionItemsRouter, sessionsRouter } from './sessions.routes';

const WINDOW_MS = 10 * 60 * 1000;

// Keyed by user so one device cannot exhaust another's budget behind shared NAT.
// `requireAuth` runs before every limiter, so `userId` is always set by this point; the
// fallbacks only matter if that ordering ever changes.
const keyByUser = (req: Request): string => req.userId ?? req.ip ?? 'anon';

const limiter = (max: number) =>
  rateLimit({
    windowMs: WINDOW_MS,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyByUser,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again shortly.' },
    },
  });

export const apiRouter = Router();

apiRouter.use(asyncHandler(requireAuth));

// Each audio call costs two vendor requests; it gets the tightest budget.
apiRouter.use('/audio', limiter(20), audioRouter);
apiRouter.use('/integrations', limiter(60), integrationsRouter);
apiRouter.use('/sessions', limiter(300), sessionsRouter);
apiRouter.use('/action-items', limiter(300), actionItemsRouter);
