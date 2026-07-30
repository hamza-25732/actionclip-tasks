import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as db from '../db/queries';
import { ApiError, uploadAudio } from '../lib/api';
import { deleteRecording } from '../lib/audioFiles';
import { useAuth } from '../state/AuthProvider';
import { queryKeys } from '../state/queryKeys';

/**
 * Drains queued recordings whenever the app is foregrounded or connectivity returns.
 *
 * There is no background scheduler in v1 (see ARCHITECTURE.md §10): recordings survive on
 * disk indefinitely, so a delayed drain costs latency, never data.
 */

const MAX_AUTO_RETRIES = 3;

export interface UploadQueue {
  isDraining: boolean;
  pendingCount: number;
  drain: () => Promise<void>;
}

export function useUploadQueue(): UploadQueue {
  const client = useQueryClient();
  const { session } = useAuth();
  const [isDraining, setIsDraining] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  // Guards against a connectivity event and a foreground event racing into two drains.
  const drainingRef = useRef(false);

  const refreshCount = useCallback(async () => {
    setPendingCount(await db.countPending());
  }, []);

  const drain = useCallback(async () => {
    if (drainingRef.current) return;

    // Every upload needs a bearer token. Draining while signed out would burn each
    // recording's retry budget on guaranteed 401s and mark them terminally errored —
    // so recordings simply wait until there is a session.
    if (!session) {
      await refreshCount();
      return;
    }

    const net = await NetInfo.fetch();
    if (!net.isConnected) {
      await refreshCount();
      return;
    }

    drainingRef.current = true;
    setIsDraining(true);

    try {
      const pending = await db.listPendingSessions(MAX_AUTO_RETRIES);

      for (const session of pending) {
        if (!session.audioUri) {
          // Nothing to upload and nothing to recover — terminal.
          await db.setSessionStatus(session.id, 'error', 'The recording file is missing.');
          continue;
        }

        try {
          await db.setSessionStatus(session.id, 'uploading');
          const result = await uploadAudio({
            clientId: session.id,
            audioUri: session.audioUri,
            durationMs: session.durationMs,
          });

          await db.applyParsedSession(session.id, result);
          // The transcript is now the durable artifact; the audio is dead weight.
          await deleteRecording(session.audioUri);
        } catch (err) {
          if (err instanceof ApiError && !err.retryable) {
            // A 4xx will fail identically forever. Stop retrying and surface it.
            await db.setSessionStatus(session.id, 'error', err.message);
          } else {
            const message = err instanceof Error ? err.message : 'Upload failed.';
            await db.markSessionFailed(session.id, message);
          }
        }
      }
    } finally {
      drainingRef.current = false;
      setIsDraining(false);
      await refreshCount();
      void client.invalidateQueries({ queryKey: queryKeys.sessions });
      void client.invalidateQueries({ queryKey: queryKeys.actionItems });
      void client.invalidateQueries({ queryKey: queryKeys.metrics });
    }
  }, [client, refreshCount, session]);

  useEffect(() => {
    void drain();

    const netSub = NetInfo.addEventListener((state) => {
      if (state.isConnected) void drain();
    });

    const appSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void drain();
    });

    return () => {
      netSub();
      appSub.remove();
    };
  }, [drain]);

  return { isDraining, pendingCount, drain };
}
