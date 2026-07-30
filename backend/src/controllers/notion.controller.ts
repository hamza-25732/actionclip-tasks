import type { Request, Response } from 'express';
import * as itemRepo from '../db/repositories/actionItem.repository';
import { logger } from '../lib/logger';
import * as notion from '../services/notion.service';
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

  const already = await itemRepo.findPushByIdempotencyKey(req.userId, body.idempotency_key);
  if (already) {
    logger.info('notion push already recorded', { item: body.action_item_id });
    const dto: PushResultDTO = {
      external_id: already.externalId,
      external_url: already.externalUrl,
      already_pushed: true,
    };
    res.status(200).json(dto);
    return;
  }

  // Validate the item exists before calling Notion — see github.controller.ts.
  await itemRepo.findById(req.userId, body.action_item_id);

  const result = await notion.createPage({
    title: body.title,
    description: body.description,
    category: body.category,
    priority: body.priority,
  });

  await itemRepo.recordPush(req.userId, body.action_item_id, {
    target: 'notion',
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
