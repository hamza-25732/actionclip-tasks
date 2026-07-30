import { AppError } from '../../lib/AppError';
import type { ActionItem, ParsedSession, Session, SessionWithItems } from '../../types/domain';
import * as devStore from '../devStore';
import { getSupabase } from '../supabase';
import { toActionItem } from './actionItem.repository';

/** DB rows are snake_case; this layer is the only place that conversion happens. */
interface SessionRow {
  id: string;
  user_id: string;
  client_id: string;
  created_at: string;
  duration_ms: number;
  transcript: string | null;
  summary: string | null;
  session_type: Session['session_type'];
}

function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    client_id: row.client_id,
    created_at: row.created_at,
    duration_ms: row.duration_ms,
    transcript: row.transcript,
    summary: row.summary,
    session_type: row.session_type,
  };
}

/* ------------------------------------------------------------------ *
 * Query plumbing
 * ------------------------------------------------------------------ */

interface QueryOutcome<T> {
  data: T | null;
  error: string | null;
}

/**
 * Supabase reports a bad query as an `error` field but an unreachable host as a thrown
 * `TypeError: fetch failed`. Both are "the database did not answer", so they are funnelled
 * into one shape here rather than handled twice at every call site.
 */
async function query<T>(
  run: () => PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>,
): Promise<QueryOutcome<T> & { code?: string }> {
  // Once dev mode has established the host is unreachable, skip the attempt entirely —
  // otherwise every request pays the connect timeout again. Routed through the normal
  // error path so `degrade` stays the single place that decides what to do about it.
  if (devStore.shouldSkipDatabase()) {
    return { data: null, error: 'database unreachable (dev fallback latched)' };
  }

  try {
    const { data, error } = await run();
    if (error) return { data: null, error: error.message, ...(error.code ? { code: error.code } : {}) };
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Turns a failed query into either a development fallback or a real error.
 *
 * In production — and in development against a healthy database — nothing changes: the
 * caller gets the same `AppError` it always did. The fallback only engages once a query
 * has actually failed *and* `DEV_BYPASS_AUTH` is on outside production.
 */
function degrade<T>(operation: string, reason: string, fallback: () => T, message: string): T {
  if (!devStore.isDevFallbackEnabled()) {
    throw new AppError('INTERNAL_ERROR', message, 500, reason);
  }
  devStore.warnDegraded(operation, reason);
  return fallback();
}

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

/**
 * Idempotency probe: returns the stored result for a `client_id` already processed, or
 * `null` for a first-time upload.
 *
 * A degraded lookup must report `null`, never a synthetic session — `processAudio` treats
 * any non-null result as "already done" and returns it without calling Groq. Reporting a
 * cache miss is both the honest answer and the one that lets the pipeline run.
 */
export async function findByClientId(
  userId: string,
  clientId: string,
): Promise<SessionWithItems | null> {
  const { data, error } = await query<SessionRow & { action_items: unknown[] }>(() =>
    getSupabase()
      .from('sessions')
      .select('*, action_items(*)')
      .eq('user_id', userId)
      .eq('client_id', clientId)
      .maybeSingle(),
  );

  if (error) {
    return degrade(
      'session lookup',
      error,
      () => devStore.getByClientId(userId, clientId),
      'Failed to read session.',
    );
  }

  if (!data) return null;

  const { action_items: items, ...session } = data;
  return { session: toSession(session), action_items: items.map(toActionItem) };
}

export async function findById(userId: string, id: string): Promise<SessionWithItems> {
  const { data, error } = await query<SessionRow & { action_items: unknown[] }>(() =>
    getSupabase()
      .from('sessions')
      .select('*, action_items(*)')
      .eq('user_id', userId)
      .eq('id', id)
      .maybeSingle(),
  );

  if (error) {
    const fallback = degrade(
      'session lookup',
      error,
      () => devStore.getById(userId, id),
      'Failed to read session.',
    );
    if (!fallback) throw new AppError('NOT_FOUND', 'Session not found.');
    return fallback;
  }

  if (!data) throw new AppError('NOT_FOUND', 'Session not found.');

  const { action_items: items, ...session } = data;
  return { session: toSession(session), action_items: items.map(toActionItem) };
}

export interface ListPage {
  items: Session[];
  next_cursor: string | null;
}

export async function list(userId: string, limit: number, cursor?: string): Promise<ListPage> {
  const { data, error } = await query<SessionRow[]>(() => {
    let builder = getSupabase()
      .from('sessions')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      // One extra row tells us whether another page exists without a second count query.
      .limit(limit + 1);

    if (cursor) builder = builder.lt('created_at', cursor);
    return builder;
  });

  const rows =
    error === null
      ? (data ?? [])
      : degrade(
          'session list',
          error,
          () => devStore.list(userId, limit + 1) as unknown as SessionRow[],
          'Failed to list sessions.',
        );

  // The dev store returns domain objects already; `toSession` on a Session is a no-op
  // field copy, so a single mapping path is safe for both sources.
  const page = rows.slice(0, limit).map((row) => toSession(row));
  const hasMore = rows.length > limit;

  return {
    items: page,
    next_cursor: hasMore ? (page[page.length - 1]?.created_at ?? null) : null,
  };
}

/* ------------------------------------------------------------------ *
 * Writes
 * ------------------------------------------------------------------ */

export interface CreateSessionInput {
  userId: string;
  clientId: string;
  durationMs: number;
  transcript: string;
  plan: ParsedSession;
}

/**
 * Persists the session and its items. `sessions` carries a `unique (user_id, client_id)`
 * constraint, which is what makes a replayed upload idempotent rather than duplicating.
 */
export async function createWithItems(input: CreateSessionInput): Promise<SessionWithItems> {
  const supabase = getSupabase();

  const inserted = await query<SessionRow>(() =>
    supabase
      .from('sessions')
      .insert({
        user_id: input.userId,
        client_id: input.clientId,
        duration_ms: input.durationMs,
        transcript: input.transcript,
        summary: input.plan.summary,
        session_type: input.plan.session_type,
      })
      .select('*')
      .single(),
  );

  if (inserted.error || !inserted.data) {
    // 23505 = unique_violation: a concurrent upload of the same client_id won the race.
    if (inserted.code === '23505') {
      const existing = await findByClientId(input.userId, input.clientId);
      if (existing) return existing;
    }
    return degrade(
      'session write',
      inserted.error ?? 'insert returned no row',
      () => devStore.save(input),
      'Failed to save session.',
    );
  }

  const session = toSession(inserted.data);
  if (input.plan.action_items.length === 0) return { session, action_items: [] };

  const items = await query<unknown[]>(() =>
    supabase
      .from('action_items')
      .insert(
        input.plan.action_items.map((item) => ({
          session_id: session.id,
          user_id: input.userId,
          title: item.title,
          description: item.description,
          category: item.category,
          priority: item.priority,
          suggested_target: item.suggested_target,
        })),
      )
      .select('*'),
  );

  if (items.error) {
    // Leaving a session with no items would look like a successful empty parse, which is
    // a meaningfully different outcome. Roll the session back instead.
    await query(() => supabase.from('sessions').delete().eq('id', session.id));
    return degrade(
      'session write',
      items.error,
      () => devStore.save(input),
      'Failed to save action items.',
    );
  }

  const action_items: ActionItem[] = (items.data ?? []).map(toActionItem);
  return { session, action_items };
}

export async function remove(userId: string, id: string): Promise<void> {
  const { error } = await query(() =>
    getSupabase().from('sessions').delete().eq('user_id', userId).eq('id', id),
  );

  if (error) {
    degrade(
      'session delete',
      error,
      () => devStore.remove(userId, id),
      'Failed to delete session.',
    );
  }
}
