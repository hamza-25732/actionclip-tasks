import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { formatDuration } from '../lib/format';
import { MAX_RECORDING_MS } from '../types/domain';
import type { RecorderState } from '../hooks/useAudioRecorder';

type Props = {
  state: RecorderState;
  elapsedMs: number;
  onPress: () => void;
};

const LABEL: Record<RecorderState, string> = {
  idle: 'Record',
  requesting: 'Allow mic…',
  recording: 'Stop',
  saving: 'Saving…',
  denied: 'Mic blocked',
};

export default function RecordButton({ state, elapsedMs, onPress }: Props) {
  const busy = state === 'requesting' || state === 'saving';
  const recording = state === 'recording';
  const remaining = Math.max(0, MAX_RECORDING_MS - elapsedMs);

  return (
    <View className="items-center">
      <Pressable
        onPress={onPress}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={recording ? 'Stop recording' : 'Start a 60 second voice note'}
        accessibilityState={{ busy, disabled: busy }}
        // 44x44 is the floor; this is deliberately far above it — the whole point is a
        // one-tap, no-aim control.
        className={`h-24 w-24 items-center justify-center rounded-full border-2 active:opacity-80 ${
          recording ? 'border-danger bg-danger' : 'border-accent bg-accent'
        } ${busy ? 'opacity-60' : ''}`}
      >
        {busy ? (
          <ActivityIndicator color="#062A14" />
        ) : (
          <Text className="text-base font-bold text-accent-ink">{LABEL[state]}</Text>
        )}
      </Pressable>

      <Text className="mt-3 text-xs font-medium text-muted">
        {recording
          ? `${formatDuration(elapsedMs)} · ${formatDuration(remaining)} left`
          : 'Up to 60 seconds'}
      </Text>
    </View>
  );
}
