import { AppError } from '../../lib/AppError';
import { logger } from '../../lib/logger';
import type { ActionItem, PushTarget } from '../../types/domain';
import * as devStore from '../devStore';
import { getSupabase } from '../supabase';

interface ActionItemRow {
  id: string;
  session_id: string;
  title: string;
  description: string;
  category: ActionItem['category'];
  priority: ActionItem['priority'];
  suggested_target: ActionItem['suggested_target'];
  completed: boolean;
  pushed_target: PushTarget | null;
  external_id: string | null;
  external_url: string | null;
  pushed_at: string | null;
  created_at: string;
}

export function toActionItem(row: unknown): ActionItem {
  const r = row as ActionItemRow;
  return {
    id: r.id,
    session_id: r.session_id,
    title: r.title,
    description: r.description,
    category: r.category,
    priority: r.priority,
    suggested_target: r.suggested_target,
    completed: r.completed,
    pushed_target: r.pushed_target,
    external_id: r.external_id,
    external_url: r.external_url,
    pushed_at: r.pushed_at,
    created_at: r.created_at,
  };
}

/**
 * Same failure funnel as `session.repository`: Supabase reports a bad query as an `error`
 * field but an unreachable host as a thrown `TypeError`.
 */
async function query<T>(
  run: () => PromiseLike<{ data: T | null; error: { message: string } | null }>,
): Promise<{ data: T | null; error: string | null }> {
  if (devStore.shouldSkipDatabase()) {
    return { data: null, error: 'database unreachable (dev fallback latched)' };
  }
  try {
    const { data, error } = await run();
    return error ? { data: null, error: error.message } : { data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : String(err) };
  }
}

function degrade<T>(operation: string, reason: string, fallback: () => T, message: string): T {
  if (!devStore.isDevFallbackEnabled()) {
    throw new AppError('INTERNAL_ERROR', message, 500, reason);
  }
  devStore.warnDegraded(operation, reason);
  return fallback();
}

export async function findById(userId: string, id: string): Promise<ActionItem> {
  const { data, error } = await query<ActionItemRow>(() =>
    getSupabase().from('action_items').select('*').eq('user_id', userId).eq('id', id).maybeSingle(),
  );

  if (error) {
    const fallback = degrade(
      'action item lookup',
      error,
      () => devStore.getItem(userId, id),
      'Failed to read item.',
    );
    if (!fallback) throw new AppError('NOT_FOUND', 'Action item not found.');
    return fallback;
  }

  if (!data) throw new AppError('NOT_FOUND', 'Action item not found.');
  return toActionItem(data);
}

export async function setCompleted(
  userId: string,
  id: string,
  completed: boolean,
): Promise<ActionItem> {
  const { data, error } = await query<ActionItemRow>(() =>
    getSupabase()
      .from('action_items')
      .update({ completed })
      .eq('user_id', userId)
      .eq('id', id)
      .select('*')
      .maybeSingle(),
  );

  if (error) {
    const fallback = degrade(
      'action item update',
      error,
      () => devStore.setItemCompleted(userId, id, completed),
      'Failed to update item.',
    );
    if (!fallback) throw new AppError('NOT_FOUND', 'Action item not found.');
    return fallback;
  }

  if (!data) throw new AppError('NOT_FOUND', 'Action item not found.');
  return toActionItem(data);
}

export interface PushRecord {
  target: PushTarget;
  externalId: string;
  externalUrl: string;
  idempotencyKey: string;
}

export interface PushReceipt {
  externalId: string;
  externalUrl: string;
}

/**
 * The receipt for an already-completed push, if this idempotency key has been used.
 * Checked before every dispatch so a retried tap cannot open a second GitHub issue.
 *
 * Returns a receipt rather than the action item: the caller only needs the external id
 * and URL, and tying duplicate protection to a locally-known item is what let a replay
 * slip through and create a duplicate issue.
 */
export async function findPushByIdempotencyKey(
  userId: string,
  key: string,
): Promise<PushReceipt | null> {
  const { data, error } = await query<Pick<ActionItemRow, 'external_id' | 'external_url'>>(() =>
    getSupabase()
      .from('action_items')
      .select('external_id, external_url')
      .eq('user_id', userId)
      .eq('idempotency_key', key)
      .maybeSingle(),
  );

  if (error) {
    const receipt = degrade(
      'push receipt lookup',
      error,
      () => devStore.getPushByIdempotencyKey(userId, key),
      'Failed to read item.',
    );
    return receipt ? { externalId: receipt.externalId, externalUrl: receipt.externalUrl } : null;
  }

  if (!data?.external_id || !data.external_url) return null;
  return { externalId: data.external_id, externalUrl: data.external_url };
}

/**
 * Records a completed push. Returns nothing: by the time this runs the issue or page
 * already exists remotely, so a local bookkeeping failure must not fail the request — the
 * caller responds from the provider's own result.
 */
export async function recordPush(
  userId: string,
  id: string,
  push: PushRecord,
): Promise<void> {
  const { data, error } = await query<ActionItemRow>(() =>
    getSupabase()
      .from('action_items')
      .update({
        pushed_target: push.target,
        external_id: push.externalId,
        external_url: push.externalUrl,
        pushed_at: new Date().toISOString(),
        idempotency_key: push.idempotencyKey,
      })
      .eq('user_id', userId)
      .eq('id', id)
      .select('*')
      .maybeSingle(),
  );

  if (error) {
    degrade(
      'action item push record',
      error,
      () =>
        devStore.recordItemPush({
          userId,
          id,
          target: push.target,
          externalId: push.externalId,
          externalUrl: push.externalUrl,
          idempotencyKey: push.idempotencyKey,
        }),
      'Failed to record push.',
    );
    return;
  }

  if (!data) {
    // The item vanished between the pre-dispatch existence check and this write. The
    // issue or page already exists remotely, so failing here would make the client retry
    // and create a duplicate. Record the loss and let the caller respond successfully.
    logger.warn('push succeeded but no local row to record it against', {
      item: id,
      target: push.target,
      external_id: push.externalId,
    });
  }
}
