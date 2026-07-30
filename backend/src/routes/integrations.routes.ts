import { Router } from 'express';
import { z } from 'zod';
import * as githubController from '../controllers/github.controller';
import * as notionController from '../controllers/notion.controller';
import { asyncHandler } from '../middleware/errorHandler';
import { validate } from '../middleware/validate';
import * as github from '../services/github.service';
import * as notion from '../services/notion.service';
import { ITEM_CATEGORIES, ITEM_PRIORITIES, MAX_TITLE_CHARS } from '../types/domain';

/**
 * Credentials are server-side environment configuration, so no request carries a token,
 * repository, or database id. The client sends only what describes the task.
 */
const PushSchema = z.object({
  action_item_id: z.string().uuid(),
  title: z.string().min(1).max(MAX_TITLE_CHARS * 2),
  description: z.string().max(60_000).default(''),
  category: z.enum(ITEM_CATEGORIES as unknown as [string, ...string[]]),
  priority: z.enum(ITEM_PRIORITIES as unknown as [string, ...string[]]),
  idempotency_key: z.string().min(1).max(200),
});

export const integrationsRouter = Router();

integrationsRouter.post('/github/push', validate(PushSchema), asyncHandler(githubController.push));
integrationsRouter.post('/notion/push', validate(PushSchema), asyncHandler(notionController.push));

/**
 * Lets the app disable a button instead of offering a push that will fail with a 503.
 * Reports only whether credentials are present — never the credentials themselves.
 */
integrationsRouter.get('/status', (_req, res) => {
  res.json({
    github: { configured: github.isConfigured(), repo: github.targetRepo() },
    notion: { configured: notion.isConfigured() },
  });
});
