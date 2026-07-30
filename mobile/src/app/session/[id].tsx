import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import TaskCard from '../../components/TaskCard';
import EmptyState from '../../components/ui/EmptyState';
import Screen from '../../components/ui/Screen';
import { usePushItem, useToggleCompleted } from '../../hooks/useActionItems';
import { useDeleteSession, useSession, useSessionItems } from '../../hooks/useSessions';
import { formatDuration, formatRelative, STATUS_LABEL, STATUS_STYLE } from '../../lib/format';
import type { LocalActionItem, PushTarget } from '../../types/domain';

export default function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  const sessionId = id ?? '';
  const { data: session, isLoading } = useSession(sessionId);
  const { data: items = [] } = useSessionItems(sessionId);

  const toggle = useToggleCompleted();
  const push = usePushItem();
  const remove = useDeleteSession();

  const [inFlight, setInFlight] = useState<{ id: string; target: PushTarget } | null>(null);

  const handlePush = useCallback(
    (item: LocalActionItem, target: PushTarget) => {
      setInFlight({ id: item.id, target });
      push.mutate(
        { item, target },
        {
          onError: (error: unknown) => {
            Alert.alert(
              'Push failed',
              error instanceof Error ? error.message : 'The push failed.',
            );
          },
          onSettled: () => setInFlight(null),
        },
      );
    },
    [push],
  );

  const confirmDelete = useCallback(() => {
    if (!session) return;
    Alert.alert(
      'Delete this session?',
      'The recording, transcript, and its tasks are removed from this device. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => remove.mutate(session, { onSuccess: () => router.back() }),
        },
      ],
    );
  }, [remove, router, session]);

  if (!isLoading && !session) {
    return (
      <Screen>
        <EmptyState title="Session not found" body="It may have been deleted." glyph="◌" />
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerClassName="px-4 pb-12 pt-2">
        {session ? (
          <>
            <View className="mb-4 flex-row items-center gap-2">
              <Text className="text-xs text-muted">{formatRelative(session.createdAt)}</Text>
              {session.durationMs > 0 ? (
                <Text className="text-xs text-muted">· {formatDuration(session.durationMs)}</Text>
              ) : null}
              <Text className={`text-xs font-semibold ${STATUS_STYLE[session.status]}`}>
                · {STATUS_LABEL[session.status]}
              </Text>
            </View>

            {session.summary ? (
              <Text className="mb-4 text-base font-semibold leading-6 text-ink">
                {session.summary}
              </Text>
            ) : null}

            {session.errorMessage ? (
              <View className="mb-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3">
                <Text className="text-xs leading-4 text-danger">{session.errorMessage}</Text>
              </View>
            ) : null}

            {session.transcript ? (
              <View className="mb-6 rounded-xl border border-line bg-surface px-4 py-3">
                <Text className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Transcript
                </Text>
                <Text className="text-[13px] leading-5 text-muted">{session.transcript}</Text>
              </View>
            ) : null}

            <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
              Action items · {items.length}
            </Text>

            {items.length === 0 ? (
              <EmptyState
                title="No action items"
                body={
                  session.status === 'parsed'
                    ? 'Nothing actionable was said in this one — that is a valid result.'
                    : 'This session has not finished processing yet.'
                }
                glyph="○"
              />
            ) : (
              items.map((item) => (
                <TaskCard
                  key={item.id}
                  item={item}
                  busy={toggle.isPending}
                  pushing={inFlight?.id === item.id ? inFlight.target : null}
                  onToggleCompleted={(target) => toggle.mutate({ item: target })}
                  onPush={handlePush}
                />
              ))
            )}

            <Pressable
              onPress={confirmDelete}
              accessibilityRole="button"
              accessibilityLabel="Delete this session"
              className="mt-6 min-h-11 items-center justify-center rounded-lg border border-danger/30 bg-danger/10 active:opacity-70"
            >
              <Text className="text-xs font-semibold text-danger">Delete session</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
