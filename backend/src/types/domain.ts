/**
 * Domain contract shared with the mobile app.
 *
 * MIRRORED FILE — this entire file must stay byte-identical to the portion of
 * `mobile/src/types/domain.ts` above its "Device-local shapes" divider. See CLAUDE.md
 * ("Domain types are mirrored, not shared"). Change one, change the other, in the
 * same commit.
 */

export type SessionType = 'coding' | 'gaming' | 'design' | 'general';
export type ItemCategory = 'bug' | 'feature' | 'task' | 'note';
export type ItemPriority = 'high' | 'medium' | 'low';
export type ItemTarget = 'github' | 'notion' | 'local';
export type PushTarget = 'github' | 'notion';

export type SessionStatus =
  | 'queued'
  | 'uploading'
  | 'processing'
  | 'parsed'
  | 'failed'
  | 'error';

export const SESSION_TYPES: readonly SessionType[] = ['coding', 'gaming', 'design', 'general'];
export const ITEM_CATEGORIES: readonly ItemCategory[] = ['bug', 'feature', 'task', 'note'];
export const ITEM_PRIORITIES: readonly ItemPriority[] = ['high', 'medium', 'low'];
export const ITEM_TARGETS: readonly ItemTarget[] = ['github', 'notion', 'local'];

/** Hard product constraints. Referenced by both the recorder and the upload validator. */
export const MAX_RECORDING_MS = 60_000;
/** Whisper's documented payload ceiling. Do not raise. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** Beyond this the board stops being scannable; the parser clamps to it. */
export const MAX_ACTION_ITEMS = 12;
export const MAX_TITLE_CHARS = 80;
export const MAX_SUMMARY_CHARS = 160;

/** The exact shape the extraction model is asked to emit. */
export interface ParsedActionItem {
  title: string;
  description: string;
  category: ItemCategory;
  priority: ItemPriority;
  suggested_target: ItemTarget;
}

export interface ParsedSession {
  session_type: SessionType;
  summary: string;
  action_items: ParsedActionItem[];
}

/** A persisted action item, as returned by the API and stored on device. */
export interface ActionItem extends ParsedActionItem {
  id: string;
  session_id: string;
  completed: boolean;
  pushed_target: PushTarget | null;
  external_id: string | null;
  external_url: string | null;
  pushed_at: string | null;
  created_at: string;
}

export interface Session {
  id: string;
  client_id: string;
  created_at: string;
  duration_ms: number;
  transcript: string | null;
  summary: string | null;
  session_type: SessionType;
}

export interface SessionWithItems {
  session: Session;
  action_items: ActionItem[];
}
