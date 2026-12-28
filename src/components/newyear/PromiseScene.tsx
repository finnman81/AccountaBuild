import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import AppText from '../ui/AppText';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { colors, spacing } from '../../theme';
import { buzz, MARK_OFF, Rise, useCompact } from './parts';
import { Title } from './QuestionScenes';

const WEEKS = ['Jan 4', 'Jan 11', 'Jan 18', 'Jan 25'];
const START = 450;
const STEP = 45; // ms between days

function Day({ n, height }: { n: number; height: number }) {
  const reduce = useReduceMotion();
  const v = useSharedValue(reduce ? 1 : 0);
  useEffect(() => { v.value = reduce ? 1 : withDelay(START + n * STEP, withTiming(1, { duration: 220 })); }, [n, reduce, v]);
  const anim = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(v.value, [0, 1], [MARK_OFF, colors.primary]) }));
  return <Animated.View style={[styles.day, { height }, anim]} />;
}

/** What "lock in January" means, just before they do it. The 28 marks here are the 28 on the dial. */
export default function PromiseScene({ hasGroup, inLockdown }: { hasGroup: boolean; inLockdown: boolean }) {
  const compact = useCompact();
  useEffect(() => {
    const ts = WEEKS.map((_, w) => setTimeout(buzz.pick, START + (w * 7 + 6) * STEP));
    return () => ts.forEach(clearTimeout);
  }, []);
  const lines = [
    ...(hasGroup ? [['Your group sees it', "Everyone who locks in shows up by name."]] : []),
    ...(inLockdown ? [['Every log counts', 'Each day you log lights a mark on your January Lockdown dial.']] : []),
    ['Missed a day? Keep going', 'Locking in never costs you extra FP.'],
  ] as Array<[string, string]>;
  return (
    <>
      <Title sub="Locking in is a promise: your goals, every week, Jan 4 to 31.">28 days. No quitting.</Title>
      <Rise i={1} style={{ marginTop: compact ? 18 : 30, gap: compact ? 8 : 12 }}>
        {WEEKS.map((label, w) => (
          <View key={label} style={styles.week} accessible accessibilityLabel={`Week ${w + 1} starts ${label}`}>
            <AppText variant="cardLabel" color="secondary" style={styles.label}>{label}</AppText>
            <View style={styles.days}>
              {Array.from({ length: 7 }, (_, d) => <Day key={d} n={w * 7 + d} height={compact ? 26 : 36} />)}
            </View>
          </View>
        ))}
      </Rise>
      <Rise i={2} style={{ marginTop: compact ? 14 : 26 }}>
        {lines.map(([head, body]) => (
          <View key={head} style={[styles.line, compact && { paddingVertical: 9 }]}>
            <AppText variant="rowTitle" color="primary">{head}</AppText>
            <AppText variant="body" color="secondary">{body}</AppText>
          </View>
        ))}
      </Rise>
    </>
  );
}

const styles = StyleSheet.create({
  week: { flexDirection: 'row', alignItems: 'center' },
  label: { width: 58 },
  days: { flex: 1, flexDirection: 'row', gap: 6 },
  day: { flex: 1, borderRadius: 3 },
  line: { borderTopWidth: 1, borderTopColor: colors.divider, paddingVertical: spacing.md, gap: 2 },
});
