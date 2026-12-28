import React, { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View, type AccessibilityActionEvent, type GestureResponderEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import AppText from '../ui/AppText';
import PressableScale from '../ui/PressableScale';
import Text from '../ui/Text';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { colors, radius, spacing } from '../../theme';
import { display } from '../../theme/fonts';
import { typography } from '../../theme/typography';

export const EASE = Easing.bezier(0.2, 0, 0, 1);
export const MARK_OFF = colors.markOff;

export const buzz = {
  tap: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  pick: () => void Haptics.selectionAsync().catch(() => {}),
  medium: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  heavy: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {}),
  done: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  impact: (s: Haptics.ImpactFeedbackStyle) => void Haptics.impactAsync(s).catch(() => {}),
};

/** iPhone SE and the like: smaller titles, tighter gaps, so each question still fits. */
export const useCompact = () => useWindowDimensions().height < 740;

/** Lines of a scene arrive one after another. */
export function Rise({ i = 0, children, style }: { i?: number; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = reduce ? 1 : withDelay(i * 70, withTiming(1, { duration: 500, easing: EASE }));
  }, [v, i, reduce]);
  const anim = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ translateY: (1 - v.value) * 16 }] }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

/** A display-face numeral at any size. */
export function Big({ size, style, children, ...rest }: { size: number; style?: StyleProp<TextStyle>; children: React.ReactNode } & Pick<React.ComponentProps<typeof Text>, 'accessibilityLabel' | 'numberOfLines' | 'adjustsFontSizeToFit'>) {
  return <Text {...rest} style={[styles.big, { fontSize: size, lineHeight: Math.round(size * 1.02), letterSpacing: -size * 0.015 }, style]}>{children}</Text>;
}

/** Its content hops when `k` changes. */
export function Pop({ k, children }: { k: string | number; children: React.ReactNode }) {
  const y = useSharedValue(0);
  const first = useSharedValue(true);
  useEffect(() => {
    if (first.value) { first.value = false; return; }
    y.value = 14;
    y.value = withTiming(0, { duration: 260, easing: EASE });
  }, [k, y, first]);
  const anim = useAnimatedStyle(() => ({ opacity: 1 - y.value / 20, transform: [{ translateY: y.value }] }));
  return <Animated.View style={anim}>{children}</Animated.View>;
}

export function Choice<T extends string | boolean>({ options, value, onPick, height = 58, style }: {
  options: ReadonlyArray<readonly [T, string]>;
  value: T | null;
  onPick: (v: T) => void;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const compact = useCompact();
  return (
    <View style={[styles.choice, compact && { marginTop: spacing.md }, style]} accessibilityRole="radiogroup">
      {options.map(([v, label]) => {
        const on = v === value;
        return (
          <PressableScale
            key={String(v)}
            onPress={() => { if (!on) { buzz.pick(); onPick(v); } }}
            style={[styles.option, { height: compact ? 48 : height }, on && styles.optionOn]}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.optionText, on && { color: colors.onPrimary }]}>{label}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

function Bar({ on, tint, delay, low, high, fill }: { on: boolean; tint: string; delay: number; low: number; high: number; fill: boolean }) {
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => { v.value = withDelay(delay, withTiming(on ? 1 : 0, { duration: 180 })); }, [on, delay, v]);
  const anim = useAnimatedStyle(() => ({
    height: low + (high - low) * v.value,
    backgroundColor: interpolateColor(v.value, [0, 1], [tint, colors.primary]),
  }));
  return <Animated.View style={[styles.bar, anim]} />;
}

/** A row of bars you tap or drag across. Reads as one slider to a screen reader. */
function BarRow({ count, index, onIndex, height, gap, label, valueText, low = height, fill, hint, stagger = 0 }: {
  count: number;
  index: number;
  onIndex: (i: number) => void;
  height: number;
  gap: number;
  label: string;
  valueText: string;
  low?: number;
  /** Light every bar up to the pick, not just the pick. */
  fill: boolean;
  /** One bar to mark quietly (their usual hour). */
  hint?: number | null;
  stagger?: number;
}) {
  const width = React.useRef(1);
  const last = React.useRef(index);
  last.current = index;
  const to = (i: number) => {
    const n = Math.max(0, Math.min(count - 1, i));
    if (n === last.current) return;
    last.current = n;
    buzz.pick();
    onIndex(n);
  };
  const at = (e: GestureResponderEvent) => to(Math.floor((e.nativeEvent.locationX / width.current) * count));
  return (
    <View
      style={[styles.bars, { height, gap }]}
      onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={at}
      onResponderMove={at}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: valueText }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e: AccessibilityActionEvent) => to(last.current + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
    >
      {Array.from({ length: count }, (_, i) => (
        <View key={i} pointerEvents="none" style={styles.slot}>
          <Bar on={fill ? i <= index : i === index} tint={i === hint ? colors.textMuted : MARK_OFF} delay={i * stagger} low={low} high={height} fill={fill} />
        </View>
      ))}
    </View>
  );
}

/** Seven tall marks, one per day of the week. */
export function DayMarks({ value, onChange, height, label }: { value: number; onChange: (n: number) => void; height: number; label: string }) {
  return <BarRow count={7} index={value - 1} onIndex={(i) => onChange(i + 1)} height={height} gap={6} label={label} valueText={String(value)} fill stagger={14} />;
}

export const FIRST_HOUR = 6;
const HOURS = 16; // 6 AM to 9 PM

export function HourBars({ hour, usual, onChange, valueText }: { hour: number; usual: number | null; onChange: (h: number) => void; valueText: string }) {
  return (
    <View>
      <BarRow
        count={HOURS}
        index={hour - FIRST_HOUR}
        onIndex={(i) => onChange(i + FIRST_HOUR)}
        height={74}
        low={44}
        gap={4}
        label="Reminder time"
        valueText={valueText}
        fill={false}
        hint={usual == null ? null : usual - FIRST_HOUR}
      />
      <View style={styles.axis}>
        {['6 AM', 'Noon', '9 PM'].map((t) => <AppText key={t} variant="cardLabel" color="secondary">{t}</AppText>)}
      </View>
    </View>
  );
}

/** One push, the way the lock screen shows it. */
export function PushRow({ text, time, i, dark }: { text: string; time?: string; i?: number; dark?: boolean }) {
  const reduce = useReduceMotion();
  const v = useSharedValue(i == null ? 1 : 0);
  useEffect(() => {
    if (i == null) return;
    v.value = reduce ? 1 : withDelay(i * 55, withTiming(1, { duration: 420, easing: EASE }));
  }, [i, reduce, v]);
  const anim = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ translateY: (v.value - 1) * 14 }, { scale: 0.97 + 0.03 * v.value }] }));
  return (
    <Animated.View style={[styles.push, dark && { backgroundColor: colors.background }, anim]}>
      <View style={styles.icon}><View style={styles.gem} /></View>
      <AppText variant="cardLabel" color="primary" style={styles.pushText}>{text}</AppText>
      {time ? <AppText variant="rowSubtitle" color="secondary">{time}</AppText> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  big: { color: colors.textPrimary, fontFamily: display.extrabold, fontVariant: ['tabular-nums'], includeFontPadding: false, textTransform: 'uppercase' },
  choice: { flexDirection: 'row', gap: 10, marginTop: spacing.lg },
  option: { flex: 1, borderRadius: radius.button, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderCard, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  optionOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  optionText: { ...typography.button, color: colors.textSecondary },
  bars: { flexDirection: 'row', alignItems: 'flex-end' },
  slot: { flex: 1, justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 3 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm },
  push: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surfaceHero, borderRadius: radius.tile, paddingHorizontal: 13, paddingVertical: 10 },
  pushText: { flex: 1, lineHeight: 18 },
  icon: { width: 28, height: 28, borderRadius: radius.chip, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  gem: { width: 11, height: 11, borderRadius: 2, backgroundColor: colors.background, transform: [{ rotate: '45deg' }] },
});
