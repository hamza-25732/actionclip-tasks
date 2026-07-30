import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type Props = {
  children: ReactNode;
  /** Extra bottom padding so a floating control does not cover the last row. */
  floatingFooter?: boolean;
};

export default function Screen({ children, floatingFooter = false }: Props) {
  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-canvas">
      <View className={`flex-1 ${floatingFooter ? 'pb-32' : ''}`}>{children}</View>
    </SafeAreaView>
  );
}
