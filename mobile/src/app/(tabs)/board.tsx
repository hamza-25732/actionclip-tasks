import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, SectionList, Text, View } from 'react-native';
import TaskCard from '../../components/TaskCard';
import EmptyState from '../../components/ui/EmptyState';
import Screen from '../../components/ui/Screen';
import { ApiError } from '../../lib/api';
import {
  useActionItems,
  useIntegrationStatus,
  usePushItem,
  useToggleCompleted,
} from '../../hooks/useActionItems';
import { ITEM_CATEGORIES, type ItemCategory, type LocalActionItem, type PushTarget } from '../../types/domain';

type Filter = 'open' | 'all';

export default function TaskBoardScreen() {
  const [filter, setFilter] = useState<Filter>('open');
  const { data: items = [], isLoading, refetch } = useActionItems(true);
  const { data: status } = useIntegrationStatus();
  const toggle = useToggleCompleted();
  const push = usePushItem();

  // Which card+target is in flight, so only that button shows a spinner.
  const [inFlight, setInFlight] = useState<{ id: string; target: PushTarget } | null>(null);

  const sections = useMemo(() => {
    const visible = filter === 'open' ? items.filter((i) => !i.completed) : items;

    return ITEM_CATEGORIES.map((category: ItemCategory) => ({
      title: category,
      data: visible.filter((item) => item.category === category),
    })).filter((section) => section.data.length > 0);
  }, [filter, items]);

  const handlePush = useCallback(
    (item: LocalActionItem, target: PushTarget) => {
      setInFlight({ id: item.id, target });
      push.mutate(
        { item, target },
        {
          onError: (error: unknown) => {
            const message = error instanceof Error ? error.message : 'The push failed.';
            // A 503 means the server has no credentials for that provider — a setup
            // problem the user cannot fix from the phone, so name it as such.
            const isConfig =
              error instanceof ApiError && error.code === 'INTEGRATION_NOT_CONFIGURED';
            Alert.alert(isConfig ? 'Integration not configured' : 'Push failed', message);
          },
          onSettled: () => setInFlight(null),
        },
      );
    },
    [push],
  );

  const busy = toggle.isPending;
  const available = status
    ? { github: status.github.configured, notion: status.notion.configured }
    : undefined;

  return (
    <Screen>
      <View className="px-4 pb-2 pt-4">
        <Text className="text-2xl font-bold text-ink">Tasks</Text>
        <View className="mt-3 flex-row gap-2">
          {(['open', 'all'] as const).map((value) => (
            <Pressable
              key={value}
              onPress={() => setFilter(value)}
              accessibilityRole="button"
              accessibilityLabel={value === 'open' ? 'Show open tasks' : 'Show all tasks'}
              accessibilityState={{ selected: filter === value }}
              className={`min-h-11 justify-center rounded-lg border px-4 active:opacity-70 ${
                filter === value ? 'border-accent/40 bg-accent/10' : 'border-line bg-surface'
              }`}
            >
              <Text
                className={`text-xs font-semibold ${filter === value ? 'text-accent' : 'text-muted'}`}
              >
                {value === 'open' ? 'Open' : 'All'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerClassName="px-4 pb-8"
        stickySectionHeadersEnabled={false}
        refreshing={isLoading}
        onRefresh={() => void refetch()}
        renderSectionHeader={({ section }) => (
          <Text className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-muted">
            {section.title} · {section.data.length}
          </Text>
        )}
        renderItem={({ item }) => (
          <TaskCard
            item={item}
            busy={busy}
            pushing={inFlight?.id === item.id ? inFlight.target : null}
            {...(available ? { available } : {})}
            onToggleCompleted={(target) => toggle.mutate({ item: target })}
            onPush={handlePush}
          />
        )}
        ListEmptyComponent={
          isLoading ? undefined : (
            <EmptyState
              title={filter === 'open' ? 'Nothing open' : 'No tasks yet'}
              body={
                filter === 'open'
                  ? 'Everything captured so far is done. Record another session to add more.'
                  : 'Record a voice note from the dashboard — parsed tasks land here.'
              }
              glyph="▤"
            />
          )
        }
      />
    </Screen>
  );
}
