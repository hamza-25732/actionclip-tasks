import { Text, View } from 'react-native';

type Props = {
  label: string;
  /** Tailwind classes from `lib/format`. No raw hex in components. */
  className?: string;
};

export default function Badge({ label, className = 'bg-muted/15 text-muted border-line' }: Props) {
  return (
    <View className={`rounded-full border px-2 py-0.5 ${className}`}>
      <Text className={`text-[11px] font-semibold uppercase tracking-wide ${className}`}>
        {label}
      </Text>
    </View>
  );
}
