import type { Request, Response } from 'express';
import * as itemRepo from '../db/repositories/actionItem.repository';
import * as sessionRepo from '../db/repositories/session.repository';
import { toActionItemDTO, toSessionDTO, toSessionWithItemsDTO } from '../types/api';

export async function list(req: Request, res: Response): Promise<void> {
  const { limit, cursor } = req.query as unknown as { limit: number; cursor?: string };
  const page = await sessionRepo.list(req.userId, limit, cursor);

  res.json({ items: page.items.map(toSessionDTO), next_cursor: page.next_cursor });
}

export async function get(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };
  const { session, action_items } = await sessionRepo.findById(req.userId, id);
  res.json(toSessionWithItemsDTO(session, action_items));
}

export async function remove(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };
  await sessionRepo.remove(req.userId, id);
  res.status(204).end();
}

export async function patchItem(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string };
  const { completed } = req.body as { completed: boolean };

  const item = await itemRepo.setCompleted(req.userId, id, completed);
  res.json(toActionItemDTO(item));
}
