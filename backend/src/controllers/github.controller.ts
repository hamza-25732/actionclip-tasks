import type { Request, Response } from 'express';
import * as itemRepo from '../db/repositories/actionItem.repository';
import { logger } from '../lib/logger';
import * as github from '../services/github.service';
import type { PushResultDTO } from '../types/api';
import type { ItemCategory, ItemPriority } from '../types/domain';

interface PushBody {
  action_item_id: string;
  title: string;
  description: string;
  category: ItemCategory;
  priority: ItemPriority;
  idempotency_key: string;
}

export async function push(req: Request, res: Response): Promise<void> {
  const body = req.body as PushBody;

  // Checked before dispatch: a retried tap must not open a second issue.
  const already = await itemRepo.findPushByIdempotencyKey(req.userId, body.idempotency_key);
  if (already) {
    logger.info('github push already recorded', { item: body.action_item_id });
    const dto: PushResultDTO = {
      external_id: already.externalId,
      external_url: already.externalUrl,
      already_pushed: true,
    };
    res.status(200).json(dto);
    return;
  }

  // Validate the item exists BEFORE calling GitHub. Creating the issue first and
  // discovering the row is missing afterwards leaves an orphan issue with no receipt
  // recorded, so the client's retry opens a second one.
  await itemRepo.findById(req.userId, body.action_item_id);

  const result = await github.createIssue({
    title: body.title,
    description: body.description,
    category: body.category,
    priority: body.priority,
  });

  await itemRepo.recordPush(req.userId, body.action_item_id, {
    target: 'github',
    externalId: result.externalId,
    externalUrl: result.externalUrl,
    idempotencyKey: body.idempotency_key,
  });

  const dto: PushResultDTO = {
    external_id: result.externalId,
    external_url: result.externalUrl,
    already_pushed: false,
  };
  res.status(201).json(dto);
}
