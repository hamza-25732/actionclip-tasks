import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Alert, FlatList, Linking, Text, View } from 'react-native';
import MetricTile from '../../components/MetricTile';
import RecordButton from '../../components/RecordButton';
import SessionListItem from '../../components/SessionListItem';
import Waveform from '../../components/Waveform';
import EmptyState from '../../components/ui/EmptyState';
import Screen from '../../components/ui/Screen';
import { useAudioRecorder } from '../../hooks/useAudioRecorder';
import { useMetrics, useSessions } from '../../hooks/useSessions';
import { useUploadQueue } from '../../hooks/useUploadQueue';
import type { LocalSession } from '../../types/domain';

export default function DashboardScreen() {
  const router = useRouter();
  const recorder = useAudioRecorder();
  const queue = useUploadQueue();
  const { data: sessions = [], isLoading, refetch } = useSessions(20);
  const { data: metrics, refetch: refetchMetrics } = useMetrics();

  const handleRecordPress = useCallback(async () => {
    if (recorder.state === 'denied') {
      Alert.alert(
        'Microphone blocked',
        'ActionClip needs the microphone to capture voice notes. Enable it in system settings.',
        [{ text: 'Not now' }, { text: 'Open settings', onPress: () => void Linking.openSettings() }],
      );
      return;
    }

    if (recorder.isRecording) {
      await recorder.stop();
      await refetch();
      await refetchMetrics();
      // Upload immediately rather than waiting for the next connectivity event.
      void queue.drain();
      return;
    }

    await recorder.start();
  }, [queue, recorder, refetch, refetchMetrics]);

  const openSession = useCallback(
    (session: LocalSession) => router.push(`/session/${session.id}`),
    [router],
  );

  return (
    <Screen>
      <FlatList
        data={sessions}
        keyExtractor={(session) => session.id}
        renderItem={({ item }) => <SessionListItem session={item} onPress={openSession} />}
        contentContainerClassName="px-4 pb-8"
        refreshing={isLoading}
        onRefresh={() => {
          void refetch();
          void refetchMetrics();
          void queue.drain();
        }}
        ListHeaderComponent={
          <View>
            <View className="pb-2 pt-4">
              <Text className="text-2xl font-bold text-ink">ActionClip</Text>
              <Text className="mt-0.5 text-sm text-muted">
                Talk for a minute. Get a task list.
              </Text>
            </View>

            <View className="my-4 items-center rounded-2xl border border-line bg-surface px-4 py-6">
              <Waveform levels={recorder.levels} active={recorder.isRecording} />
              <View className="mt-4">
                <RecordButton
                  state={recorder.state}
                  elapsedMs={recorder.elapsedMs}
                  onPress={() => void handleRecordPress()}
                />
              </View>
              {recorder.error ? (
                <Text className="mt-3 text-center text-xs text-danger">{recorder.error}</Text>
              ) : null}
            </View>

            <View className="mb-4 flex-row gap-2">
              <MetricTile value={metrics?.sessionsThisWeek ?? 0} label="Sessions this week" />
              <MetricTile value={metrics?.openItems ?? 0} label="Open tasks" />
              <MetricTile
                value={metrics?.highPriorityOpen ?? 0}
                label="High priority"
                tone={metrics && metrics.highPriorityOpen > 0 ? 'text-danger' : 'text-ink'}
              />
            </View>

            {queue.pendingCount > 0 ? (
              <View className="mb-4 rounded-xl border border-warn/30 bg-warn/10 px-4 py-2.5">
                <Text className="text-xs font-medium text-warn">
                  {queue.isDraining
                    ? `Uploading ${queue.pendingCount} recording${queue.pendingCount === 1 ? '' : 's'}…`
                    : `${queue.pendingCount} recording${queue.pendingCount === 1 ? '' : 's'} waiting to upload`}
                </Text>
              </View>
            ) : null}

            <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
              Recent logs
            </Text>
          </View>
        }
        ListEmptyComponent={
          isLoading ? undefined : (
            <EmptyState
              title="No voice logs yet"
              body="Hit record after your next session and say what happened. ActionClip turns it into tasks."
              glyph="◉"
            />
          )
        }
      />
    </Screen>
  );
}
