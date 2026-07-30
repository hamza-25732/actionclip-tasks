import { randomUUID } from 'node:crypto';
import { env, isProduction } from '../config/env';
import { logger } from '../lib/logger';
import type { ActionItem, ParsedSession, Session, SessionWithItems } from '../types/domain';

/**
 * In-memory stand-in for the sessions tables, used **only** when the real database is
 * unreachable while running in development bypass mode.
 *
 * Why this exists: `DEV_BYPASS_AUTH=true` already means "no real user", and a developer
 * running the app against a placeholder `SUPABASE_URL` should still be able to exercise
 * the whole audio → transcript → plan path. Without this, every upload 500s at the first
 * repository call and the Groq pipeline is unreachable.
 *
 * It is deliberately NOT a general offline mode:
 *   - It is impossible to reach in production (see `isDevFallbackEnabled`).
 *   - It never activates on a healthy database — only after a real query has failed.
 *   - State is per-process and vanishes on restart.
 */

/**
 * The single gate. Both conditions are required, and the production check is independent
 * of the flag so that a `DEV_BYPASS_AUTH=true` leaking into a production env file cannot
 * turn the database into a no-op. `env.ts` already refuses to boot in that combination;
 * this is the second lock on the same door.
 */
export function isDevFallbackEnabled(): boolean {
  return env.DEV_BYPASS_AUTH && !isProduction;
}

interface StoredSession {
  session: Session;
  items: ActionItem[];
}

/** Keyed by `${userId}:${clientId}` so idempotent replay still behaves correctly. */
const byClientId = new Map<string, StoredSession>();
const byId = new Map<string, StoredSession>();
/** `${userId}:${itemId}` → the same ActionItem object held in a session's `items`. */
const itemsById = new Map<string, ActionItem>();
/**
 * `${userId}:${idempotencyKey}` → the receipt for a completed push.
 *
 * Deliberately keyed independently of the action item. An earlier version hung this off
 * the item and silently lost duplicate protection whenever the item was not in the dev
 * store — which created a second GitHub issue on replay. The receipt is what guards the
 * remote write, so it must not depend on local bookkeeping existing.
 */
const pushesByIdempotencyKey = new Map<string, PushReceipt>();

export interface PushReceipt {
  target: 'github' | 'notion';
  externalId: string;
  externalUrl: string;
}

const warned = new Set<string>();

/**
 * Latched once the database has proved unreachable in dev.
 *
 * Without this every request re-attempts the dead host and eats its DNS/connect timeout
 * before degrading — measured at ~7s per call against a placeholder `SUPABASE_URL`, which
 * makes the pipeline feel broken even though it works. Cleared on restart, so pointing at
 * a real database only costs one process bounce.
 */
let databaseUnreachable = false;

/** True when dev mode has already given up on the database for this process. */
export function shouldSkipDatabase(): boolean {
  return databaseUnreachable && isDevFallbackEnabled();
}

/**
 * Logs the degradation once per operation rather than per request. A developer needs to
 * see this — silently serving fake data is exactly how someone spends an afternoon
 * wondering why their rows never appear in Supabase.
 */
export function warnDegraded(operation: string, reason: string): void {
  // A connection-level failure means the host is down, not that one query was malformed —
  // stop paying its timeout on every subsequent request.
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ETIMEDOUT/i.test(reason)) {
    databaseUnreachable = true;
  }

  if (warned.has(operation)) return;
  warned.add(operation);
  logger.warn(
    `database unavailable — serving ${operation} from the in-memory dev store. ` +
      'Data will not persist. Set a real SUPABASE_URL to disable this.',
    { operation, reason },
  );
}

export function getByClientId(userId: string, clientId: string): SessionWithItems | null {
  const stored = byClientId.get(`${userId}:${clientId}`);
  return stored ? { session: stored.session, action_items: stored.items } : null;
}

export function getById(userId: string, id: string): SessionWithItems | null {
  const stored = byId.get(`${userId}:${id}`);
  return stored ? { session: stored.session, action_items: stored.items } : null;
}

export function list(userId: string, limit: number, cursor?: string): Session[] {
  const prefix = `${userId}:`;
  return [...byId.entries()]
    .filter(([key]) => key.startsWith(prefix))
    .map(([, stored]) => stored.session)
    .filter((session) => (cursor ? session.created_at < cursor : true))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, limit);
}

export interface SaveInput {
  userId: string;
  clientId: string;
  durationMs: number;
  transcript: string;
  plan: ParsedSession;
}

export function save(input: SaveInput): SessionWithItems {
  const existing = getByClientId(input.userId, input.clientId);
  if (existing) return existing;

  const now = new Date().toISOString();
  const sessionId = randomUUID();

  const session: Session = {
    id: sessionId,
    client_id: input.clientId,
    created_at: now,
    duration_ms: input.durationMs,
    transcript: input.transcript,
    summary: input.plan.summary,
    session_type: input.plan.session_type,
  };

  const items: ActionItem[] = input.plan.action_items.map((item) => ({
    ...item,
    id: randomUUID(),
    session_id: sessionId,
    completed: false,
    pushed_target: null,
    external_id: null,
    external_url: null,
    pushed_at: null,
    created_at: now,
  }));

  const stored: StoredSession = { session, items };
  byClientId.set(`${input.userId}:${input.clientId}`, stored);
  byId.set(`${input.userId}:${sessionId}`, stored);
  for (const item of items) itemsById.set(`${input.userId}:${item.id}`, item);

  return { session, action_items: items };
}

/* ---------------------------------------------------------------- action items */

export function getItem(userId: string, id: string): ActionItem | null {
  return itemsById.get(`${userId}:${id}`) ?? null;
}

export function getPushByIdempotencyKey(userId: string, key: string): PushReceipt | null {
  return pushesByIdempotencyKey.get(`${userId}:${key}`) ?? null;
}

export function setItemCompleted(userId: string, id: string, completed: boolean): ActionItem | null {
  const item = getItem(userId, id);
  if (!item) return null;
  item.completed = completed;
  return item;
}

export interface RecordPushInput {
  userId: string;
  id: string;
  target: 'github' | 'notion';
  externalId: string;
  externalUrl: string;
  idempotencyKey: string;
}

/**
 * Records the receipt unconditionally, then updates the item if we happen to hold it.
 * The receipt is what prevents a duplicate remote write, so it is never conditional on
 * the item being known locally.
 */
export function recordItemPush(input: RecordPushInput): void {
  pushesByIdempotencyKey.set(`${input.userId}:${input.idempotencyKey}`, {
    target: input.target,
    externalId: input.externalId,
    externalUrl: input.externalUrl,
  });

  const item = getItem(input.userId, input.id);
  if (!item) return;

  // Mutating in place keeps the session's `items` array and this index pointing at one
  // object, so a later session read reflects the push.
  item.pushed_target = input.target;
  item.external_id = input.externalId;
  item.external_url = input.externalUrl;
  item.pushed_at = new Date().toISOString();
}

export function remove(userId: string, id: string): void {
  const stored = byId.get(`${userId}:${id}`);
  if (!stored) return;
  byId.delete(`${userId}:${id}`);
  byClientId.delete(`${userId}:${stored.session.client_id}`);
  for (const item of stored.items) itemsById.delete(`${userId}:${item.id}`);
}

/** Test helper — keeps state from leaking between cases. */
export function resetDevStore(): void {
  byClientId.clear();
  byId.clear();
  itemsById.clear();
  pushesByIdempotencyKey.clear();
  warned.clear();
  databaseUnreachable = false;
}
