import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import * as Haptics from 'expo-haptics';

import Text from '../ui/Text';
import { markAngle } from './dialGeometry';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { colors } from '../../theme/colors';
import { display } from '../../theme/fonts';

export type DialMark = 'off' | 'on' | 'today';
export type ChallengeDialHandle = { lock: () => Promise<void> };

type Props = {
  size: number;
  /** One per day, in order. Weeks are set apart by a wider gap. */
  marks: DialMark[];
  big: string;
  caption?: string;
};

const MARK: Record<DialMark, string> = { off: '#343B4B', on: colors.primary, today: colors.rankGold };

const run = (a: Animated.CompositeAnimation) => new Promise<void>((resolve) => a.start(() => resolve()));

/**
 * A vault dial with one mark per day of the challenge. `lock()` spins it and
 * closes a padlock in the middle: the moment a group commits.
 *
 * The ring turns as one view on the native driver, so the marks themselves
 * never re-render during the spin.
 */
const ChallengeDial = forwardRef<ChallengeDialHandle, Props>(function ChallengeDial({ size, marks, big, caption }, ref) {
  const reduce = useReduceMotion();
  const spin = useRef(new Animated.Value(0)).current;
  const lockIn = useRef(new Animated.Value(0)).current;
  const shackle = useRef(new Animated.Value(0)).current;
  const thud = useRef(new Animated.Value(1)).current;
  const lit = useRef(new Animated.Value(0)).current; // the whole ring, lit as the lock closes

  useImperativeHandle(ref, () => ({
    lock: async () => {
      if (reduce) {
        lockIn.setValue(1);
        shackle.setValue(1);
        await new Promise((r) => setTimeout(r, 700));
        lockIn.setValue(0);
        return;
      }
      spin.setValue(0);
      shackle.setValue(0);
      Animated.timing(lockIn, { toValue: 1, duration: 220, useNativeDriver: true }).start();
      await run(
        Animated.sequence([
          Animated.timing(spin, { toValue: -228, duration: 620, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }),
          Animated.timing(spin, { toValue: 12, duration: 500, easing: Easing.bezier(0.3, 0, 0.2, 1), useNativeDriver: true }),
          Animated.timing(spin, { toValue: 0, duration: 120, useNativeDriver: true }),
        ]),
      );
      await run(Animated.timing(shackle, { toValue: 1, duration: 160, easing: Easing.in(Easing.quad), useNativeDriver: true }));
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      Animated.timing(lit, { toValue: 1, duration: 120, useNativeDriver: true }).start();
      await run(
        Animated.sequence([
          Animated.timing(thud, { toValue: 0.975, duration: 70, useNativeDriver: true }),
          Animated.timing(thud, { toValue: 1, duration: 150, useNativeDriver: true }),
        ]),
      );
      await new Promise((r) => setTimeout(r, 650));
      Animated.timing(lit, { toValue: 0, duration: 420, useNativeDriver: true }).start();
      await run(Animated.timing(lockIn, { toValue: 0, duration: 220, useNativeDriver: true }));
    },
  }), [reduce, spin, lockIn, shackle, thud, lit]);

  const small = size < 120;
  const len = small ? 34 : 30;
  const lockW = size * 0.26;
  const ring = (ms: DialMark[]) => (
    <Svg width={size} height={size} viewBox="0 0 300 300">
      {ms.map((m, i) => (
        <Rect
          key={i}
          x={small ? 144 : 146}
          y={8}
          width={small ? 12 : 8}
          height={len}
          rx={small ? 4 : 2.5}
          fill={MARK[m]}
          transform={`rotate(${markAngle(i, ms.length).toFixed(2)} 150 150)`}
        />
      ))}
    </Svg>
  );
  return (
    <Animated.View style={{ width: size, height: size, transform: [{ scale: thud }] }}>
      <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] }) }] }}>
        {ring(marks)}
        {small ? null : <Animated.View style={[StyleSheet.absoluteFill, { opacity: lit }]}>{ring(marks.map(() => 'on'))}</Animated.View>}
      </Animated.View>
      <Animated.View style={[styles.mid, { opacity: lockIn.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
        <Text style={[styles.big, { fontSize: size * 0.32, lineHeight: size * 0.34 }]}>{big}</Text>
        {caption && !small ? <Text style={styles.caption}>{caption}</Text> : null}
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.mid, { opacity: lockIn, transform: [{ scale: lockIn.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }]}>
        <Animated.View style={{ transform: [{ translateY: shackle.interpolate({ inputRange: [0, 1], outputRange: [-lockW * 0.12, 0] }) }] }}>
          <Svg width={lockW} height={lockW * 0.62} viewBox="0 0 76 47">
            <Path d="M18 47V28a20 20 0 0 1 40 0v19" fill="none" stroke={colors.primary} strokeWidth={9} />
          </Svg>
        </Animated.View>
        <View style={{ marginTop: -lockW * 0.06 }}>
          <Svg width={lockW} height={lockW * 0.66} viewBox="0 0 76 50">
            <Rect x={6} y={0} width={64} height={48} rx={9} fill={colors.primary} />
            <Rect x={34} y={16} width={8} height={17} rx={4} fill={colors.onPrimary} />
          </Svg>
        </View>
      </Animated.View>
    </Animated.View>
  );
});

export default ChallengeDial;

const styles = StyleSheet.create({
  mid: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  big: { color: colors.textPrimary, fontFamily: display.extrabold, fontVariant: ['tabular-nums'], includeFontPadding: false },
  caption: { color: colors.textSecondary, fontSize: 14, marginTop: 2 },
});
