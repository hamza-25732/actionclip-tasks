import type { ActionItem, Session } from './domain';

/** Response DTOs. Repository rows never reach the client directly. */

export interface SessionDTO {
  id: string;
  client_id: string;
  created_at: string;
  duration_ms: number;
  transcript: string | null;
  summary: string | null;
  session_type: Session['session_type'];
}

export interface ActionItemDTO {
  id: string;
  session_id: string;
  title: string;
  description: string;
  category: ActionItem['category'];
  priority: ActionItem['priority'];
  suggested_target: ActionItem['suggested_target'];
  completed: boolean;
  pushed_target: ActionItem['pushed_target'];
  external_id: string | null;
  external_url: string | null;
  pushed_at: string | null;
  created_at: string;
}

export interface SessionWithItemsDTO {
  session: SessionDTO;
  action_items: ActionItemDTO[];
}

export interface SessionPageDTO {
  items: SessionDTO[];
  next_cursor: string | null;
}

export interface PushResultDTO {
  external_id: string;
  external_url: string;
  already_pushed: boolean;
}

export const toSessionDTO = (session: Session): SessionDTO => ({ ...session });
export const toActionItemDTO = (item: ActionItem): ActionItemDTO => ({ ...item });

export const toSessionWithItemsDTO = (
  session: Session,
  items: ActionItem[],
): SessionWithItemsDTO => ({
  session: toSessionDTO(session),
  action_items: items.map(toActionItemDTO),
});
