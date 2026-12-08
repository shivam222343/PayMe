import { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { theme } from '../constants/theme';

export function VoiceWaveform({ active }: { active: boolean }) {
  const bars = useRef([
    new Animated.Value(0.35),
    new Animated.Value(0.6),
    new Animated.Value(0.9),
    new Animated.Value(0.5),
    new Animated.Value(0.35),
  ]).current;

  useEffect(() => {
    if (!active) {
      bars.forEach((b) => b.setValue(0.35));
      return;
    }

    const useNative = Platform.OS !== 'web';
    const animations = bars.map((bar, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(bar, {
            toValue: 1,
            duration: 280 + idx * 65,
            useNativeDriver: useNative,
          }),
          Animated.timing(bar, {
            toValue: 0.25,
            duration: 280 + idx * 65,
            useNativeDriver: useNative,
          }),
        ]),
      ),
    );

    animations.forEach((a) => a.start());
    return () => animations.forEach((a) => a.stop());
  }, [active, bars]);

  return (
    <View style={styles.row}>
      {bars.map((bar, index) => (
        <Animated.View
          key={index}
          style={[
            styles.bar,
            index % 2 === 1 && styles.barOrange,
            {
              transform: [{ scaleY: bar }],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
  },
  bar: {
    width: 6,
    height: 32,
    borderRadius: 3,
    backgroundColor: theme.colors.accent,
  },
  barOrange: {
    backgroundColor: theme.colors.orange,
  },
});
