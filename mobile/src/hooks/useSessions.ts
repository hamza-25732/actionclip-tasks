import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as db from '../db/queries';
import { deleteRecording } from '../lib/audioFiles';
import { queryKeys } from '../state/queryKeys';
import type { LocalSession } from '../types/domain';

/** SQLite is the source of truth for capture, so every read here is local. */

export function useSessions(limit = 50) {
  return useQuery({
    queryKey: queryKeys.sessions,
    queryFn: () => db.listSessions(limit),
  });
}

export function useSession(id: string) {
  return useQuery({
    queryKey: queryKeys.session(id),
    queryFn: () => db.getSession(id),
    enabled: id.length > 0,
  });
}

export function useSessionItems(sessionId: string) {
  return useQuery({
    queryKey: queryKeys.sessionItems(sessionId),
    queryFn: () => db.listItemsForSession(sessionId),
    enabled: sessionId.length > 0,
  });
}

export function useMetrics() {
  return useQuery({
    queryKey: queryKeys.metrics,
    queryFn: () => db.getMetrics(),
  });
}

export function useDeleteSession() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async (session: LocalSession) => {
      // Delete the audio first: a row without a file is recoverable, a file without a row
      // is an orphan that reconcileOrphans would re-queue on next launch.
      await deleteRecording(session.audioUri);
      await db.deleteSession(session.id);
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.sessions });
      void client.invalidateQueries({ queryKey: queryKeys.actionItems });
      void client.invalidateQueries({ queryKey: queryKeys.metrics });
    },
  });
}
