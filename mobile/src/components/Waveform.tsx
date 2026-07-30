import { View } from 'react-native';

type Props = {
  /** Normalized 0–1 amplitudes, oldest first. */
  levels: number[];
  active: boolean;
};

const MIN_HEIGHT = 3;
const MAX_HEIGHT = 44;

export default function Waveform({ levels, active }: Props) {
  return (
    <View
      className="h-12 flex-row items-center justify-center gap-[2px]"
      accessibilityRole="image"
      accessibilityLabel={active ? 'Audio level meter, recording' : 'Audio level meter, idle'}
    >
      {levels.map((level, index) => (
        <View
          key={index}
          className={`w-[3px] rounded-full ${active ? 'bg-accent' : 'bg-line'}`}
          // Height is genuinely dynamic per frame — the one sanctioned inline style.
          style={{ height: MIN_HEIGHT + level * (MAX_HEIGHT - MIN_HEIGHT) }}
        />
      ))}
    </View>
  );
}
