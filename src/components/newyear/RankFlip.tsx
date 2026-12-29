import React, { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { MetalFace, Sheen } from '../rank/MetalRankCard';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { NEW_YEAR, type RankLite } from '../../viewmodels/newYear';
import { buzz } from './parts';

/** Last season's card turns over to where this season starts. Tap turns it back. */
export default function RankFlip({ finish, start, width, turned, onTurn }: {
  finish: RankLite;
  start: RankLite;
  width: number;
  turned: boolean;
  onTurn: (turned: boolean) => void;
}) {
  const reduce = useReduceMotion();
  const deg = useSharedValue(turned ? 180 : 0);
  const sheen = useSharedValue(-1);

  useEffect(() => {
    if (turned) return;
    const t = setTimeout(() => { onTurn(true); buzz.tap(); }, 1300);
    return () => clearTimeout(t);
    // Once, when the scene opens: after that the member turns it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    deg.value = reduce ? (turned ? 180 : 0) : withTiming(turned ? 180 : 0, { duration: 1100, easing: Easing.bezier(0.45, 0, 0.15, 1) });
    if (turned && !reduce) {
      sheen.value = -1;
      sheen.value = withDelay(750, withTiming(1, { duration: 1200, easing: Easing.out(Easing.cubic) }));
    }
  }, [turned, reduce, deg, sheen]);

  // Swapped at the edge by opacity: backfaceVisibility is unreliable over SVG on Android.
  const front = useAnimatedStyle(() => ({ opacity: deg.value < 90 ? 1 : 0, transform: [{ perspective: 1100 }, { rotateY: `${deg.value}deg` }] }));
  const back = useAnimatedStyle(() => ({ opacity: deg.value < 90 ? 0 : 1, transform: [{ perspective: 1100 }, { rotateY: `${deg.value - 180}deg` }] }));
  const name = (r: RankLite) => `${r.tier}${r.division ? ` ${r.division}` : ''}`;
  return (
    <Pressable
      onPress={() => { buzz.tap(); onTurn(!turned); }}
      accessibilityRole="button"
      accessibilityLabel={`You finished at ${name(finish)}. You start at ${name(start)}.`}
      style={{ width, alignSelf: 'center' }}
    >
      <Animated.View style={front}>
        <MetalFace {...finish} width={width} label={String(NEW_YEAR.year - 1)} left="Where you finished" />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, back]}>
        <MetalFace {...start} width={width} label={String(NEW_YEAR.year)} left="Where you start">
          <Sheen at={sheen} width={width} tier={start.tier} />
        </MetalFace>
      </Animated.View>

    </Pressable>
  );
}
