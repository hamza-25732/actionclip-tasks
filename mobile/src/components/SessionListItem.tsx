import { Pressable, Text, View } from 'react-native';
import { formatDuration, formatRelative, STATUS_LABEL, STATUS_STYLE } from '../lib/format';
import type { LocalSession } from '../types/domain';

type Props = {
  session: LocalSession;
  onPress: (session: LocalSession) => void;
};

export default function SessionListItem({ session, onPress }: Props) {
  const title =
    session.summary && session.summary.length > 0
      ? session.summary
      : STATUS_LABEL[session.status];

  return (
    <Pressable
      onPress={() => onPress(session)}
      accessibilityRole="button"
      accessibilityLabel={`Session from ${formatRelative(session.createdAt)}: ${title}`}
      className="mb-2 min-h-11 flex-row items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 active:opacity-70"
    >
      <View className="flex-1">
        <Text className="text-[14px] font-medium leading-5 text-ink" numberOfLines={2}>
          {title}
        </Text>
        <View className="mt-1 flex-row items-center gap-2">
          <Text className="text-[11px] text-muted">{formatRelative(session.createdAt)}</Text>
          {session.durationMs > 0 ? (
            <Text className="text-[11px] text-muted">· {formatDuration(session.durationMs)}</Text>
          ) : null}
          {session.status !== 'parsed' ? (
            <Text className={`text-[11px] font-semibold ${STATUS_STYLE[session.status]}`}>
              · {STATUS_LABEL[session.status]}
            </Text>
          ) : null}
        </View>
      </View>
      <Text className="text-lg text-line">›</Text>
    </Pressable>
  );
}
