import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as db from '../db/queries';
import * as api from '../lib/api';
import { queryKeys } from '../state/queryKeys';
import type { LocalActionItem, PushTarget } from '../types/domain';

export function useActionItems(includeCompleted = true) {
  return useQuery({
    queryKey: queryKeys.actionItems,
    queryFn: () => db.listActionItems(includeCompleted),
  });
}

export function useToggleCompleted() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async ({ item }: { item: LocalActionItem }) => {
      const next = !item.completed;
      // Local first so the tap feels instant and survives a dropped connection.
      await db.setItemCompleted(item.id, next);
      if (item.remoteId) {
        await api.setItemCompleted(item.remoteId, next).catch(() => undefined);
      }
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.actionItems });
      void client.invalidateQueries({ queryKey: queryKeys.metrics });
    },
  });
}

/** Server-side integration availability, so a button can be disabled rather than fail. */
export function useIntegrationStatus() {
  return useQuery({
    queryKey: queryKeys.integrationStatus,
    queryFn: api.getIntegrationStatus,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function usePushItem() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async ({ item, target }: { item: LocalActionItem; target: PushTarget }) => {
      const payload = {
        // Stable across retries, so a re-tap cannot open a second issue or page.
        idempotencyKey: `${item.sessionId}:${item.id}:${target}`,
        actionItemId: item.remoteId ?? item.id,
        title: item.title,
        description: item.description,
        category: item.category,
        priority: item.priority,
      };

      // Both 201 (created) and 200 (already pushed) resolve here; `api.request` only
      // rejects on a non-2xx, so either way the item is now on the remote board.
      const result =
        target === 'github' ? await api.pushToGitHub(payload) : await api.pushToNotion(payload);

      await db.recordItemPush(item.id, target, result.external_id, result.external_url);
      return result;
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.actionItems });
      void client.invalidateQueries({ queryKey: queryKeys.sessions });
    },
  });
}
