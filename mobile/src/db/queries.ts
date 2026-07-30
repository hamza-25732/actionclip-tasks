import type {
  LocalActionItem,
  LocalSession,
  ParsedSession,
  PushTarget,
  SessionStatus,
  SessionWithItems,
} from '../types/domain';
import { getDb } from './client';

/**
 * All SQL lives here. Nothing else in the app may open the database or write a query —
 * see CLAUDE.md. Every statement is parameterized; values are never interpolated.
 */

/* ------------------------------------------------------------------ rows */

interface SessionRow {
  id: string;
  remote_id: string | null;
  created_at: number;
  duration_ms: number;
  audio_uri: string | null;
  transcript: string | null;
  summary: string | null;
  session_type: LocalSession['sessionType'];
  status: SessionStatus;
  retry_count: number;
  error_message: string | null;
}

interface ActionItemRow {
  id: string;
  session_id: string;
  remote_id: string | null;
  title: string;
  description: string;
  category: LocalActionItem['category'];
  priority: LocalActionItem['priority'];
  suggested_target: LocalActionItem['suggestedTarget'];
  completed: number;
  pushed_target: PushTarget | null;
  external_id: string | null;
  external_url: string | null;
  pushed_at: number | null;
  created_at: number;
}

/** snake_case → camelCase happens exactly once, here. */
const toSession = (r: SessionRow): LocalSession => ({
  id: r.id,
  remoteId: r.remote_id,
  createdAt: r.created_at,
  durationMs: r.duration_ms,
  audioUri: r.audio_uri,
  transcript: r.transcript,
  summary: r.summary,
  sessionType: r.session_type,
  status: r.status,
  retryCount: r.retry_count,
  errorMessage: r.error_message,
});

const toItem = (r: ActionItemRow): LocalActionItem => ({
  id: r.id,
  sessionId: r.session_id,
  remoteId: r.remote_id,
  title: r.title,
  description: r.description,
  category: r.category,
  priority: r.priority,
  suggestedTarget: r.suggested_target,
  completed: r.completed === 1,
  pushedTarget: r.pushed_target,
  externalId: r.external_id,
  externalUrl: r.external_url,
  pushedAt: r.pushed_at,
  createdAt: r.created_at,
});

/* ------------------------------------------------------------------ sessions */

export interface InsertSessionInput {
  id: string;
  durationMs: number;
  audioUri: string;
}

export async function insertQueuedSession(input: InsertSessionInput): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sessions (id, created_at, duration_ms, audio_uri, status)
     VALUES (?, ?, ?, ?, 'queued')`,
    input.id,
    Date.now(),
    input.durationMs,
    input.audioUri,
  );
}

export async function listSessions(limit = 50): Promise<LocalSession[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<SessionRow>(
    'SELECT * FROM sessions ORDER BY created_at DESC LIMIT ?',
    limit,
  );
  return rows.map(toSession);
}

export async function getSession(id: string): Promise<LocalSession | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<SessionRow>('SELECT * FROM sessions WHERE id = ?', id);
  return row ? toSession(row) : null;
}

/** Rows the upload queue should attempt, oldest first so ordering matches recording order. */
export async function listPendingSessions(maxRetries: number): Promise<LocalSession[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<SessionRow>(
    `SELECT * FROM sessions
     WHERE status = 'queued' OR (status = 'failed' AND retry_count < ?)
     ORDER BY created_at ASC`,
    maxRetries,
  );
  return rows.map(toSession);
}

export async function countPending(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM sessions WHERE status IN ('queued','uploading','processing','failed')`,
  );
  return row?.n ?? 0;
}

export async function setSessionStatus(
  id: string,
  status: SessionStatus,
  errorMessage?: string,
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE sessions SET status = ?, error_message = ? WHERE id = ?',
    status,
    errorMessage ?? null,
    id,
  );
}

export async function markSessionFailed(id: string, errorMessage: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE sessions SET status = 'failed', retry_count = retry_count + 1, error_message = ?
     WHERE id = ?`,
    errorMessage,
    id,
  );
}

/** Writes the parsed result and its items in one transaction. */
export async function applyParsedSession(
  localId: string,
  remote: SessionWithItems,
): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE sessions
         SET remote_id = ?, transcript = ?, summary = ?, session_type = ?,
             status = 'parsed', error_message = NULL, audio_uri = NULL
       WHERE id = ?`,
      remote.session.id,
      remote.session.transcript,
      remote.session.summary,
      remote.session.session_type,
      localId,
    );

    // Re-parsing the same session replaces its items rather than appending duplicates.
    await db.runAsync('DELETE FROM action_items WHERE session_id = ?', localId);

    for (const [index, item] of remote.action_items.entries()) {
      await db.runAsync(
        `INSERT INTO action_items
           (id, session_id, remote_id, title, description, category, priority,
            suggested_target, completed, pushed_target, external_id, external_url,
            pushed_at, created_at, sort_index)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        item.id,
        localId,
        item.id,
        item.title,
        item.description,
        item.category,
        item.priority,
        item.suggested_target,
        item.completed ? 1 : 0,
        item.pushed_target,
        item.external_id,
        item.external_url,
        item.pushed_at ? Date.parse(item.pushed_at) : null,
        Date.parse(item.created_at),
        index,
      );
    }
  });
}

export async function deleteSession(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM sessions WHERE id = ?', id);
}

/** Audio files still referenced by a row — anything else on disk is an orphan. */
export async function listReferencedAudioUris(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ audio_uri: string }>(
    'SELECT audio_uri FROM sessions WHERE audio_uri IS NOT NULL',
  );
  return rows.map((r) => r.audio_uri);
}

/* ------------------------------------------------------------------ items */

export async function listActionItems(includeCompleted = true): Promise<LocalActionItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ActionItemRow>(
    `SELECT * FROM action_items
     ${includeCompleted ? '' : 'WHERE completed = 0'}
     ORDER BY completed ASC,
              CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END ASC,
              created_at DESC`,
  );
  return rows.map(toItem);
}

export async function listItemsForSession(sessionId: string): Promise<LocalActionItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ActionItemRow>(
    'SELECT * FROM action_items WHERE session_id = ? ORDER BY sort_index ASC',
    sessionId,
  );
  return rows.map(toItem);
}

export async function setItemCompleted(id: string, completed: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE action_items SET completed = ? WHERE id = ?',
    completed ? 1 : 0,
    id,
  );
}

export async function recordItemPush(
  id: string,
  target: PushTarget,
  externalId: string,
  externalUrl: string,
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE action_items
       SET pushed_target = ?, external_id = ?, external_url = ?, pushed_at = ?
     WHERE id = ?`,
    target,
    externalId,
    externalUrl,
    Date.now(),
    id,
  );
}

/* ------------------------------------------------------------------ metrics */

export interface DashboardMetrics {
  sessionsThisWeek: number;
  openItems: number;
  highPriorityOpen: number;
  pendingUploads: number;
}

export async function getMetrics(): Promise<DashboardMetrics> {
  const db = await getDb();
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

  const [sessions, open, high, pending] = await Promise.all([
    db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM sessions WHERE created_at >= ?',
      weekAgo,
    ),
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM action_items WHERE completed = 0'),
    db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM action_items WHERE completed = 0 AND priority = 'high'`,
    ),
    countPending(),
  ]);

  return {
    sessionsThisWeek: sessions?.n ?? 0,
    openItems: open?.n ?? 0,
    highPriorityOpen: high?.n ?? 0,
    pendingUploads: pending,
  };
}

/** Local-only session used to seed the parsed result of a transcript re-parse. */
export async function replaceParsedPlan(
  sessionId: string,
  plan: ParsedSession,
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE sessions SET summary = ?, session_type = ? WHERE id = ?',
    plan.summary,
    plan.session_type,
    sessionId,
  );
}
