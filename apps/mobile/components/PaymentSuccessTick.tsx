import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { theme } from '../constants/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * 36;
const CHECK_LENGTH = 60;

export function PaymentSuccessTick({ size = 104 }: { size?: number }) {
  const scale = useRef(new Animated.Value(0.6)).current;
  const circleOffset = useRef(new Animated.Value(CIRCLE_CIRCUMFERENCE)).current;
  const checkOffset = useRef(new Animated.Value(CHECK_LENGTH)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.spring(scale, {
          toValue: 1,
          friction: 6,
          tension: 70,
          useNativeDriver: false,
        }),
        Animated.timing(circleOffset, {
          toValue: 0,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ]),
      Animated.timing(checkOffset, {
        toValue: 0,
        duration: 280,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
    ]).start();
  }, [scale, circleOffset, checkOffset]);

  return (
    <Animated.View style={[styles.wrap, { width: size, height: size, transform: [{ scale }] }]}>
      <Svg width={size} height={size} viewBox="0 0 88 88">
        <Circle cx={44} cy={44} r={40} fill={theme.colors.successSoft} />
        <AnimatedCircle
          cx={44}
          cy={44}
          r={36}
          stroke={theme.colors.accent}
          strokeWidth={5}
          fill="none"
          strokeDasharray={`${CIRCLE_CIRCUMFERENCE} ${CIRCLE_CIRCUMFERENCE}`}
          strokeDashoffset={circleOffset}
          strokeLinecap="round"
        />
        <AnimatedPath
          d="M28 45 L39 56 L61 33"
          stroke={theme.colors.primary}
          strokeWidth={6}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={`${CHECK_LENGTH} ${CHECK_LENGTH}`}
          strokeDashoffset={checkOffset}
        />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
