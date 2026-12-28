import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import * as Haptics from 'expo-haptics';

import AppText from '../ui/AppText';
import Text from '../ui/Text';
import { markAngle } from '../challenge/dialGeometry';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { loadLockSounds, WIND_SECONDS, type LockSounds } from '../../services/lockSounds';
import type { Tier } from '../../mmr/types';
import { colors, radius, tierColors } from '../../theme';
import { typography } from '../../theme/typography';
import { NEW_YEAR } from '../../viewmodels/newYear';
import { Big, buzz, MARK_OFF } from './parts';

const HOLD_MS = WIND_SECONDS * 1000; // the sound has one tick per mark over this time, then the bell
const N = NEW_YEAR.days;
const ANGLES = Array.from({ length: N }, (_, i) => markAngle(i, N));
// The ticks firm up a step each week.
const WEEKS = [Haptics.ImpactFeedbackStyle.Soft, Haptics.ImpactFeedbackStyle.Light, Haptics.ImpactFeedbackStyle.Medium, Haptics.ImpactFeedbackStyle.Rigid];

const Marks = React.memo(function Marks({ lit, size, tint }: { lit: number; size: number; tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 300 300">
      {ANGLES.map((a, i) => (
        <Rect key={i} x={146} y={8} width={8} height={30} rx={2.5} fill={i < lit ? tint : MARK_OFF} transform={`rotate(${a.toFixed(2)} 150 150)`} />
      ))}
    </Svg>
  );
});

/**
 * 28 marks that light one by one while `p` winds from 0 to 1, with a padlock that closes
 * at the end. The marks light in the member's rank color; the padlock takes it once shut.
 */
export function LockDial({ p, shut, lit, size, tier, locked, label = NEW_YEAR.weeksLabel }: { p: SharedValue<number>; shut: SharedValue<number>; lit: number; size: number; tier?: Tier | null; locked: boolean; /** Under the 4: which weeks. */ label?: string }) {
  const tint = tier ? tierColors[tier].start : colors.primary;
  const metal = locked ? tint : colors.primary;
  const reduce = useReduceMotion();
  const ring = useAnimatedStyle(() => ({ transform: [{ rotate: `${reduce ? 0 : -250 * p.value * p.value * (3 - 2 * p.value)}deg` }] }));
  const number = useAnimatedStyle(() => { const v = Math.min(1, p.value * 12); return { opacity: 1 - v, transform: [{ scale: 1 - 0.15 * v }] }; });
  const lock = useAnimatedStyle(() => { const v = Math.min(1, p.value * 12); return { opacity: v, transform: [{ scale: 0.8 + 0.2 * v }] }; });
  const w = size * 0.28;
  const shackle = useAnimatedStyle(() => ({ transform: [{ translateY: (shut.value - 1) * w * 0.12 }] }));
  const thud = useAnimatedStyle(() => ({ transform: [{ scale: shut.value > 1 ? 1 - (shut.value - 1) * 0.35 : 1 }] }));
  return (
    <Animated.View style={[{ width: size, height: size, alignSelf: 'center' }, thud]}>
      <Animated.View style={ring}><Marks lit={lit} size={size} tint={tint} /></Animated.View>
      <Animated.View style={[styles.mid, number]}>
        <Big size={size * 0.32}>{NEW_YEAR.weeks}</Big>
        <AppText variant="body" color="secondary" style={{ textAlign: 'center' }}>{size < 250 ? label.replace(', ', '\n') : label}</AppText>
      </Animated.View>
      <Animated.View style={[styles.mid, lock]} pointerEvents="none">
        <Animated.View style={shackle}>
          <Svg width={w} height={w * 0.62} viewBox="0 0 76 47"><Path d="M18 47V28a20 20 0 0 1 40 0v19" fill="none" stroke={metal} strokeWidth={9} /></Svg>
        </Animated.View>
        <View style={{ marginTop: -w * 0.06 }}>
          <Svg width={w} height={w * 0.66} viewBox="0 0 76 50">
            <Rect x={6} width={64} height={48} rx={9} fill={metal} />
            <Rect x={34} y={16} width={8} height={17} rx={4} fill={colors.onPrimary} />
          </Svg>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

/** Winding state shared by the dial and the button. */
export function useLockHold(onLocked: () => void) {
  const p = useSharedValue(0);
  const shut = useSharedValue(0);
  const [lit, setLit] = useState(0);
  const [locked, setLocked] = useState(false);
  const done = useRef(false);
  const down = useRef(false);
  const sounds = useRef<LockSounds | null>(null);
  useEffect(() => {
    sounds.current = loadLockSounds();
    return () => sounds.current?.release();
  }, []);

  const mark = useCallback((n: number) => {
    setLit(n);
    if (down.current && n > 0 && n < N) buzz.impact(WEEKS[Math.min(3, Math.floor(n / 7))]!);
  }, []);
  useAnimatedReaction(() => Math.floor(p.value * N + 0.001), (n, was) => { if (n !== was) runOnJS(mark)(n); });

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    setLocked(true);
    buzz.heavy();
    setTimeout(buzz.done, 90);
    // Past 1 is the thud: the dial gives a little, then settles.
    shut.value = withSequence(withTiming(1, { duration: 150, easing: Easing.in(Easing.quad) }), withTiming(1.1, { duration: 70 }), withTiming(1, { duration: 160 }));
    onLocked();
  }, [onLocked, shut]);

  const press = useCallback(() => {
    if (done.current) return;
    down.current = true;
    buzz.tap();
    sounds.current?.play(p.value);
    p.value = withTiming(1, { duration: Math.max(1, (1 - p.value) * HOLD_MS), easing: Easing.linear }, (ok) => { if (ok) runOnJS(finish)(); });
  }, [finish, p]);
  const release = useCallback(() => {
    down.current = false;
    if (done.current) return;
    sounds.current?.hush();
    cancelAnimation(p);
    p.value = withTiming(0, { duration: p.value * 350 });
  }, [p]);
  /** For screen readers, where holding is not a thing. */
  const lockNow = useCallback(() => { sounds.current?.play(1); p.value = 1; finish(); }, [finish, p]);
  /** The save failed: open up again. */
  const reopen = useCallback(() => {
    done.current = false;
    setLocked(false);
    shut.value = 0;
    p.value = withTiming(0, { duration: 350 });
  }, [p, shut]);

  return { p, shut, lit, locked, press, release, lockNow, reopen };
}

export function HoldButton({ hold, width, name = 'Lock in January' }: { hold: ReturnType<typeof useLockHold>; width: number; name?: string }) {
  const fill = useAnimatedStyle(() => ({ width: hold.p.value * width }));
  const label = hold.locked ? 'Locked in' : 'Hold to lock in';
  return (
    <Pressable
      onPressIn={hold.press}
      onPressOut={hold.release}
      pressRetentionOffset={200}
      accessibilityRole="button"
      accessibilityLabel={hold.locked ? 'Locked in' : name}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={hold.lockNow}
      style={[styles.hold, { width }]}
    >
      <Text style={[styles.holdText, { width }]}>{label}</Text>
      {/* The same label in the other color, uncovered as it fills. */}
      <Animated.View style={[styles.holdFill, fill]}>
        <Text style={[styles.holdText, { width, color: colors.onPrimary }]}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mid: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  hold: { height: 54, borderRadius: radius.button, backgroundColor: colors.surface2, overflow: 'hidden', justifyContent: 'center' },
  holdFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.primary, overflow: 'hidden', justifyContent: 'center' },
  holdText: { ...typography.button, color: colors.textPrimary, textAlign: 'center' },
});
