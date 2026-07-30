import { Text, View } from 'react-native';

type Props = {
  value: number;
  label: string;
  /** Tailwind text colour token, e.g. `text-danger`. */
  tone?: string;
};

export default function MetricTile({ value, label, tone = 'text-ink' }: Props) {
  return (
    <View className="flex-1 rounded-xl border border-line bg-surface px-3 py-3">
      <Text className={`text-2xl font-bold ${tone}`}>{value}</Text>
      <Text className="mt-0.5 text-[11px] leading-4 text-muted">{label}</Text>
    </View>
  );
}
