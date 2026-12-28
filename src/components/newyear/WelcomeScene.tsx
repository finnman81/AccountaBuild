import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import AppText from '../ui/AppText';
import { yearMarks } from '../ui/yearMarks';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { colors, spacing } from '../../theme';
import { NEW_YEAR } from '../../viewmodels/newYear';
import { Big, buzz, EASE, MARK_OFF, Rise } from './parts';

const HOLD_MS = 2100; // long enough to read the number before the year clears
const ROW_MS = 70;
const WIPE_MS = 420;
const last = NEW_YEAR.year - 1;

/** One month of marks. The lit ones are wiped off left to right. */
function MonthRow({ month, grid, width, gone }: { month: number; grid: boolean[] | null; width: number; gone: SharedValue<number> }) {
  const m = yearMarks(last, width);
  // The window slides right while its content slides left: a wipe, on the UI thread.
  const win = useAnimatedStyle(() => ({ transform: [{ translateX: gone.value * width }] }));
  const back = useAnimatedStyle(() => ({ transform: [{ translateX: -gone.value * width }] }));
  return (
    <View style={{ height: m.rowH, width }}>
      <Svg width={width} height={m.h} style={StyleSheet.absoluteFill}><Path d={m.row(month, () => true)} fill={MARK_OFF} /></Svg>
      {grid ? (
        <Animated.View style={[{ width, height: m.h, overflow: 'hidden' }, win]}>
          <Animated.View style={back}>
            <Svg width={width} height={m.h}><Path d={m.row(month, (d) => !!grid[d])} fill={colors.primary} /></Svg>
          </Animated.View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const useRows = () => [
  useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0),
  useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0),
];

/**
 * 2026 as marks, wiped clean; the 6 rolls over to 7; today lights up.
 * `year` is undefined while it loads and null when there is no recap to show
 * (a recent member, nothing logged, or it didn't load): then it says less.
 */
export default function WelcomeScene({ year, today, width, scale }: {
  year: { days: number; grid: boolean[] } | null | undefined;
  today: string;
  width: number;
  scale: number;
}) {
  const reduce = useReduceMotion();
  const rows = useRows();
  const roll = useSharedValue(0);
  const now = useSharedValue(0);
  const [flipped, setFlipped] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (year === undefined || ran.current) return;
    ran.current = true;
    const timers = [
      setTimeout(() => {
        setFlipped(true);
        if (reduce) {
          rows.forEach((r) => { r.value = 1; });
          roll.value = 1;
          now.value = 1;
          return;
        }
        rows.forEach((r, i) => { r.value = withDelay(i * ROW_MS, withTiming(1, { duration: WIPE_MS, easing: Easing.inOut(Easing.quad) })); });
        roll.value = withTiming(1, { duration: 700, easing: EASE });
        now.value = withDelay(1500, withSpring(1, { damping: 9, stiffness: 170 }));
        // A light ripple as the year clears, then one firm tap for today.
        for (let i = 0; i < 6; i++) timers.push(setTimeout(buzz.pick, i * ROW_MS * 2));
        timers.push(setTimeout(buzz.heavy, 1600));
      }, reduce ? 1200 : year ? HOLD_MS : 900),
    ];
    return () => { timers.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  const size = Math.round(168 * scale);
  const line = Math.round(size * 1.02);
  const six = useAnimatedStyle(() => ({ transform: [{ translateY: -roll.value * line }] }));
  const seven = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - roll.value) * line }] }));
  const before = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, roll.value * 2), transform: [{ translateY: -roll.value * 12 }] }));
  const after = useAnimatedStyle(() => ({ opacity: Math.max(0, roll.value * 2 - 1), transform: [{ translateY: (1 - roll.value) * 12 }] }));
  const mark = useAnimatedStyle(() => ({ opacity: Math.min(1, now.value * 2), transform: [{ scale: 0.6 + 0.8 * now.value }] }));

  const m = yearMarks(NEW_YEAR.year, width);
  const month = Number(today.slice(5, 7)) - 1;
  const date = Number(today.slice(8, 10));
  const firstDay = today <= NEW_YEAR.fromYmd;

  return (
    <View>
      <Rise>
        <View style={styles.year} accessible accessibilityLabel={String(flipped ? NEW_YEAR.year : last)}>
          <Big size={size}>{String(last).slice(0, 3)}</Big>
          <View style={{ height: line, overflow: 'hidden' }}>
            <Animated.View style={six}><Big size={size}>{String(last).slice(3)}</Big></Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, seven]}><Big size={size}>{String(NEW_YEAR.year).slice(3)}</Big></Animated.View>
          </View>
        </View>
      </Rise>
      <View style={styles.words}>
        <Animated.View style={before} aria-hidden={flipped}>
          {year === undefined ? null : (
            <>
              <AppText variant="displayTitle" color="primary">{year ? `${year.days} ${year.days === 1 ? 'day' : 'days'} logged` : 'Happy New Year'}</AppText>
              <AppText variant="body" color="secondary" style={styles.sub}>{year ? 'Your year, one mark at a time.' : 'Time to turn the page.'}</AppText>
            </>
          )}
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, after]} aria-hidden={!flipped}>
          <AppText variant="displayTitle" color="primary">Welcome back</AppText>
          <AppText variant="body" color="secondary" style={styles.sub}>{firstDay ? 'A clean year. Day one is today.' : 'A clean year. The season is on.'}</AppText>
        </Animated.View>
      </View>
      <Rise i={1} style={{ marginTop: scale < 0.88 ? 10 : 26 * scale }}>
        {rows.map((r, i) => <MonthRow key={i} month={i} grid={year?.grid ?? null} width={width} gone={r} />)}
        <Animated.View
          style={[{ position: 'absolute', left: (date - 1) * m.cell, top: month * m.rowH, width: m.w, height: m.h, borderRadius: 1, backgroundColor: colors.rankGold }, mark]}
        />
      </Rise>
    </View>
  );
}

const styles = StyleSheet.create({
  year: { flexDirection: 'row', marginLeft: -5 },
  words: { marginTop: spacing.sm, minHeight: 78 },
  sub: { marginTop: 6 },
});
