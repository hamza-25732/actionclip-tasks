import { Text, View } from 'react-native';

type Props = {
  title: string;
  body: string;
  glyph?: string;
};

export default function EmptyState({ title, body, glyph = '◎' }: Props) {
  return (
    <View className="items-center justify-center px-10 py-16">
      <Text className="mb-3 text-4xl text-line">{glyph}</Text>
      <Text className="mb-1 text-center text-base font-semibold text-ink">{title}</Text>
      <Text className="text-center text-sm leading-5 text-muted">{body}</Text>
    </View>
  );
}
