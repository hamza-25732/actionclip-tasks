import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { CATEGORY_STYLE, PRIORITY_STYLE } from '../lib/format';
import type { LocalActionItem, PushTarget } from '../types/domain';
import Badge from './ui/Badge';

type Props = {
  item: LocalActionItem;
  busy: boolean;
  /** Which target, if any, is mid-flight for this card. */
  pushing?: PushTarget | null;
  /** Targets the server has credentials for. Undefined until status loads. */
  available?: { github: boolean; notion: boolean };
  onToggleCompleted: (item: LocalActionItem) => void;
  onPush: (item: LocalActionItem, target: PushTarget) => void;
};

type ActionProps = {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
  emphasis?: boolean;
  /** Terminal success state: filled, checkmarked, and no longer actionable. */
  done?: boolean;
  busy?: boolean;
};

function CardAction({
  label,
  accessibilityLabel,
  onPress,
  disabled,
  emphasis,
  done,
  busy,
}: ActionProps) {
  const tone = done
    ? 'border-accent bg-accent/20'
    : emphasis
      ? 'border-accent/40 bg-accent/10'
      : 'border-line bg-surface-raised';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || done || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: Boolean(disabled || done || busy), checked: done }}
      // min-h-11 keeps the 44dp target even though the visual chip is smaller.
      className={`min-h-11 flex-1 flex-row items-center justify-center gap-1 rounded-lg border px-3 active:opacity-70 ${tone} ${
        disabled && !done ? 'opacity-40' : ''
      }`}
    >
      {busy ? (
        <ActivityIndicator size="small" color="#4ADE80" />
      ) : (
        <Text
          className={`text-xs font-semibold ${done || emphasis ? 'text-accent' : 'text-ink'}`}
        >
          {done ? `✓ ${label}` : label}
        </Text>
      )}
    </Pressable>
  );
}

export default function TaskCard({
  item,
  busy,
  pushing = null,
  available,
  onToggleCompleted,
  onPush,
}: Props) {
  const pushedTo = item.pushedTarget;
  const pushed = pushedTo !== null;

  return (
    <View
      className={`mb-3 rounded-2xl border border-line bg-surface p-4 ${
        item.completed ? 'opacity-50' : ''
      }`}
    >
      <View className="mb-2 flex-row items-center gap-2">
        <Badge label={item.category} className={CATEGORY_STYLE[item.category]} />
        <Badge label={item.priority} className={PRIORITY_STYLE[item.priority]} />
        {pushed ? <Badge label={`on ${item.pushedTarget}`} className="bg-info/15 text-info border-info/30" /> : null}
      </View>

      <Text
        className={`text-[15px] font-semibold leading-5 text-ink ${
          item.completed ? 'line-through' : ''
        }`}
      >
        {item.title}
      </Text>

      {item.description.length > 0 ? (
        <Text className="mt-1 text-[13px] leading-5 text-muted">{item.description}</Text>
      ) : null}

      <View className="mt-3 flex-row gap-2">
        <CardAction
          label={item.completed ? 'Reopen' : 'Done'}
          accessibilityLabel={
            item.completed ? `Reopen ${item.title}` : `Mark ${item.title} complete`
          }
          onPress={() => onToggleCompleted(item)}
          disabled={busy}
        />
        <CardAction
          label={pushedTo === 'github' ? 'Pushed' : 'GitHub'}
          accessibilityLabel={
            pushedTo === 'github'
              ? `${item.title} is already on GitHub`
              : `Create a GitHub issue for ${item.title}`
          }
          onPress={() => onPush(item, 'github')}
          done={pushedTo === 'github'}
          busy={pushing === 'github'}
          disabled={busy || pushed || available?.github === false}
          emphasis={item.suggestedTarget === 'github' && !pushed}
        />
        <CardAction
          label={pushedTo === 'notion' ? 'Pushed' : 'Notion'}
          accessibilityLabel={
            pushedTo === 'notion'
              ? `${item.title} is already in Notion`
              : `Add ${item.title} to Notion`
          }
          onPress={() => onPush(item, 'notion')}
          done={pushedTo === 'notion'}
          busy={pushing === 'notion'}
          disabled={busy || pushed || available?.notion === false}
          emphasis={item.suggestedTarget === 'notion' && !pushed}
        />
      </View>

      {item.externalUrl ? (
        <Pressable
          onPress={() => void Linking.openURL(item.externalUrl as string)}
          accessibilityRole="link"
          accessibilityLabel={`Open ${item.title} on ${item.pushedTarget}`}
          className="mt-3 min-h-11 justify-center"
        >
          <Text className="text-xs font-medium text-info">Open ↗</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
