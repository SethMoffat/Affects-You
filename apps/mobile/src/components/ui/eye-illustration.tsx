import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

export type EyeMood = 'neutral' | 'happy' | 'sleepy';

const PUPIL_COLOR = '#101418';

/**
 * The app's friendly mascot eye, built from nested animated Views
 * (react-native-svg is not a dependency): white sclera, brand-colored iris,
 * and a soft lid that blinks on a gentle loop.
 *
 * Moods: 'neutral' — wide open; 'happy' — iris floats up with a bigger
 * sparkle; 'sleepy' — the lid rests a third of the way down.
 *
 * Reduce-motion (polled once at mount) skips the blink loop entirely; the
 * eye then renders as a static illustration. Imperative-free: drop it in and
 * it animates itself.
 */
export function EyeIllustration({ size, mood = 'neutral' }: { size: number; mood?: EyeMood }) {
  const theme = useTheme();
  // 0 = lid at rest, 1 = lid fully closed (mid-blink).
  const [blink] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let cancelled = false;
    let loop: Animated.CompositeAnimation | undefined;
    // Poll once at mount; if the user prefers reduced motion, never blink.
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduceMotion) => {
        if (cancelled || reduceMotion) return;
        loop = Animated.loop(
          Animated.sequence([
            Animated.delay(3400),
            Animated.timing(blink, { toValue: 1, duration: 120, useNativeDriver: true }),
            Animated.timing(blink, { toValue: 0, duration: 180, useNativeDriver: true }),
          ]),
        );
        loop.start();
      })
      .catch(() => {
        // Can't determine the preference — stay still, which is always safe.
      });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [blink]);

  const eyeWidth = size;
  const eyeHeight = size * 0.62;
  const irisSize = size * 0.36;
  const pupilSize = size * 0.16;
  const highlightSize = size * (mood === 'happy' ? 0.11 : 0.08);

  // Where the lid sits between blinks: hidden above the eye, except sleepy.
  const lidHeight = eyeHeight * 1.05;
  const restY = mood === 'sleepy' ? -lidHeight * 0.65 : -lidHeight;
  const lidTranslateY = blink.interpolate({
    inputRange: [0, 1],
    outputRange: [restY, 0],
  });

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.eye,
        {
          width: eyeWidth,
          height: eyeHeight,
          borderRadius: eyeHeight / 2,
          borderColor: theme.border,
        },
      ]}
    >
      <View
        style={[
          styles.iris,
          {
            width: irisSize,
            height: irisSize,
            borderRadius: irisSize / 2,
            backgroundColor: theme.accent,
            marginTop: mood === 'happy' ? -eyeHeight * 0.08 : 0,
          },
        ]}
      >
        <View
          style={{
            width: pupilSize,
            height: pupilSize,
            borderRadius: pupilSize / 2,
            backgroundColor: PUPIL_COLOR,
          }}
        />
        <View
          style={[
            styles.highlight,
            {
              width: highlightSize,
              height: highlightSize,
              borderRadius: highlightSize / 2,
              top: irisSize * 0.16,
              left: irisSize * 0.18,
            },
          ]}
        />
      </View>
      <Animated.View
        style={[
          styles.lid,
          {
            height: lidHeight,
            backgroundColor: theme.accentSoft,
            borderBottomLeftRadius: eyeHeight * 0.5,
            borderBottomRightRadius: eyeHeight * 0.5,
            transform: [{ translateY: lidTranslateY }],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  eye: {
    // The sclera stays white in both themes — it's an eyeball.
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  iris: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  highlight: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    opacity: 0.9,
  },
  lid: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
