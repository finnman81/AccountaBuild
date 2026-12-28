import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import AppText from '../ui/AppText';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { streakMultiplier } from '../../mmr/constants';
import { colors, spacing } from '../../theme';
import type { FourWeeks } from '../../viewmodels/onboarding';
import { promiseGoal, spreadDays, type NewYearAnswers } from '../../viewmodels/newYear';
import { buzz, MARK_OFF, Rise, useCompact } from './parts';
import { Title } from './QuestionScenes';

const WEEKS = ['Jan 4', 'Jan 11', 'Jan 18', 'Jan 25'];
const STREAK_BONUS = Math.round((streakMultiplier(WEEKS.length) - 1) * 100);
const START = 450;
const STEP = 45; // ms between days

function Day({ n, height }: { n: number; height: number }) {
  const reduce = useReduceMotion();
  const v = useSharedValue(reduce ? 1 : 0);
  useEffect(() => { v.value = reduce ? 1 : withDelay(START + n * STEP, withTiming(1, { duration: 220 })); }, [n, reduce, v]);
  const anim = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(v.value, [0, 1], [MARK_OFF, colors.primary]) }));
  return <Animated.View style={[styles.day, { height }, anim]} />;
}

/**
 * What "lock in January" means, just before they do it: their own weekly
 * goals, four times over. Only their goal days light up, spread through the
 * week, so nobody reads it as "log every day".
 */
export default function PromiseScene({ goals, hasGroup, fresh }: { goals: NewYearAnswers; hasGroup: boolean; /** A new member: their own four weeks. */ fresh?: FourWeeks }) {
  const weeks = fresh?.labels ?? WEEKS;
  const compact = useCompact();
  useEffect(() => {
    const ts = WEEKS.map((_, w) => setTimeout(buzz.pick, START + (w * 7 + 6) * STEP));
    return () => ts.forEach(clearTimeout);
  }, []);
  const main = promiseGoal(goals);
  const lit = spreadDays(main.days);
  const lines: Array<[string, string]> = fresh ? [
    ['What four weeks gets you', `${STREAK_BONUS}% more FP and a streak freeze.`],
    main.days < 7
      ? [`Any ${main.days} ${main.days === 1 ? 'day' : 'days'} you like`, 'Rest days are part of the plan.']
      : ['Every day', "That's the goal you picked. You can still change it."],
    fresh.warmUp
      ? [`Week one starts ${fresh.starts}`, "Until then, logs can only earn you FP."]
      : ['Missed one? Keep going', 'Locking in never costs you extra FP.'],
  ] : [
    // The yearly reset puts week streaks at 0, so week 4 is the same for everyone.
    ['What four weeks gets you', `${STREAK_BONUS}% more FP and a streak freeze. Week streaks start over Jan 4, so everyone begins at zero.`],
    main.days < 7
      ? [`Any ${main.days} ${main.days === 1 ? 'day' : 'days'} you like`, 'Rest days are part of the plan.']
      : ['Every day', "That's the goal you picked. You can still change it."],
    hasGroup
      ? ['Your group sees you locked in', 'A missed day never costs extra FP.']
      : ['Missed one? Keep going', 'Locking in never costs you extra FP.'],
  ];
  return (
    <>
      <Title sub="Locking in means keeping your own weekly goal for four weeks.">{`${main.label}. Four weeks.`}</Title>
      <Rise i={1} style={{ marginTop: compact ? 18 : 30, gap: compact ? 8 : 12 }}>
        {weeks.map((label, w) => (
          <View key={label} style={styles.week} accessible accessibilityLabel={`Week of ${label}: ${main.label}`}>
            <AppText variant="cardLabel" color="secondary" style={styles.label}>{label}</AppText>
            <View style={styles.days}>
              {lit.map((on, d) => (on
                ? <Day key={d} n={w * 7 + d} height={compact ? 26 : 36} />
                : <View key={d} style={[styles.day, { height: compact ? 26 : 36, backgroundColor: MARK_OFF }]} />))}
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
