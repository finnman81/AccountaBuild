import React, { useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';

import { AuthContext } from '../../store/AuthContext';
import { goalChangeTiming, saveWeightGoalPlan, subscribeMyMmrGoals } from '../../services/mmrGoals';
import { subscribeMyProfile } from '../../services/profile';
import { useMyUnits } from '../../hooks/useMyUnits';
import { formatWeightForUnits } from '../../utils/formatters';
import AppText from '../ui/AppText';
import { colors, radius, spacing } from '../../theme';
import { DEFAULT_TZ, yyyyMmDdInTz } from '../../mmr/time';
import { continuePlan, goalProgress, isGoalOutOfTime } from '../../mmr/weightGoalPlan';

/**
 * "Your goal ran out of time. You lost 17 of 31 lb. Keep going?"
 *
 * A weight goal's date used to set its pace and nothing else: when the date
 * went by, the goal stayed active and kept asking for the original pounds a
 * week (prod 2026-11-22: 5 of 15 goals past their date, one since May). Now
 * the server closes it as 'ended' and it stops scoring. This card says what
 * got done and offers the way on in one tap: same goal weight, from today's
 * weight, at the standard pace. "Change it" opens the full flow.
 *
 * It also covers a goal that is past its date but not closed yet (the server
 * closes goals once a day).
 */
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

function prettyDate(ymd: string, withDay = false) {
  const d = new Date(`${ymd}T12:00:00`);
  return Number.isNaN(d.valueOf())
    ? ymd
    : d.toLocaleDateString('en-US', { ...(withDay ? { weekday: 'short' as const } : {}), month: 'short', day: 'numeric' });
}

export default function GoalDeadlineCard() {
  const { user } = useContext(AuthContext);
  const nav = useNavigation<any>();
  const units = useMyUnits();
  const [goals, setGoals] = useState<Record<string, any>>({});
  const [currentLb, setCurrentLb] = useState<number | null>(null);
  const [firstWeekId, setFirstWeekId] = useState<string | null>(null);
  const [snoozed, setSnoozed] = useState(true); // assume hidden until proven otherwise
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => (user?.uid ? subscribeMyMmrGoals(user.uid, setGoals) : undefined), [user?.uid]);
  useEffect(() => {
    if (!user?.uid) return;
    return subscribeMyProfile(
      user.uid,
      (p) => {
        const w = Number(p?.weightCurrent);
        setCurrentLb(Number.isFinite(w) && w > 0 ? Math.round(w * 10) / 10 : null);
        const fw = p?.firstWeekId;
        setFirstWeekId(typeof fw === 'string' ? fw : null);
      },
      undefined,
    );
  }, [user?.uid]);

  const today = yyyyMmDdInTz(new Date(), DEFAULT_TZ);
  const goal = useMemo(() => {
    const all = [goals.weightLoss, goals.weightGain].filter(Boolean);
    // A goal in play wins: an old ended one beside it is history.
    if (all.some((g) => g.status === 'active' && !isGoalOutOfTime(g, today))) return null;
    return all.find((g) => isGoalOutOfTime(g, today)) ?? null;
  }, [goals, today]);

  const key = goal ? `goalDeadline:${user?.uid}:${goal.type}:${goal.targetEndDate}` : null;
  useEffect(() => {
    if (!key) return;
    let alive = true;
    AsyncStorage.getItem(key)
      .then((v) => alive && setSnoozed(!!v && Date.now() - Number(v) < SNOOZE_MS))
      .catch(() => alive && setSnoozed(false));
    return () => { alive = false; };
  }, [key]);

  if (!user?.uid || !goal || !key || snoozed) return null;

  const snooze = () => {
    setSnoozed(true);
    void AsyncStorage.setItem(key, String(Date.now())).catch(() => {});
  };

  const bare = (lb: number) => formatWeightForUnits(lb, units).replace(/ (lb|kg)$/, '');
  const progress = goalProgress(goal, currentLb);
  const next = continuePlan(goal, currentLb, today);
  const did =
    progress && progress.doneLb > 0
      ? `You ${progress.isGain ? 'gained' : 'lost'} ${bare(progress.doneLb)} of ${formatWeightForUnits(progress.totalLb, units)}. That counts.`
      : `${bare(Number(goal.startWeight))} → ${formatWeightForUnits(Number(goal.goalWeight), units)} was due ${prettyDate(String(goal.targetEndDate))}.`;
  const offer = next
    ? `Keep going: ${bare(next.startWeight)} → ${formatWeightForUnits(next.goalWeight, units)} by ${prettyDate(next.targetEndDate, true)}, at ${bare(next.lbPerWeek)} ${units === 'metric' ? 'kg' : 'lb'} a week.`
    : 'Set your next goal. It takes three taps.';

  const keepGoing = async () => {
    if (!next || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await saveWeightGoalPlan({ uid: user.uid, plan: next, prevGoals: goals, effectiveWeekId: goalChangeTiming(firstWeekId).weekId });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      console.error('[GoalDeadlineCard] keep going failed:', e);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const openFlow = () => nav.navigate('WeightGoal');

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <AppText variant="pageTitle" style={styles.emoji}>📅</AppText>
        <View style={{ flex: 1 }}>
          <AppText variant="rowTitle" color="primary">Your goal ran out of time</AppText>
          <AppText variant="rowSubtitle" color="secondary" style={{ marginTop: 2 }}>{did}</AppText>
          <AppText variant="rowSubtitle" color="secondary" style={{ marginTop: spacing.xs }}>{offer}</AppText>
          {failed ? <AppText variant="rowSubtitle" color="danger" style={{ marginTop: spacing.xs }}>That did not save. Try again.</AppText> : null}
        </View>
      </View>
      <View style={styles.actions}>
        <TouchableOpacity style={styles.primary} activeOpacity={0.85} onPress={next ? keepGoing : openFlow} disabled={saving} accessibilityRole="button">
          {saving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <AppText variant="rowTitle" style={{ color: colors.onPrimary }}>{next ? 'Keep going' : 'Set a new goal'}</AppText>
          )}
        </TouchableOpacity>
        {next ? (
          <TouchableOpacity style={styles.secondary} activeOpacity={0.85} onPress={openFlow} disabled={saving} accessibilityRole="button">
            <AppText variant="rowSubtitle" style={{ color: colors.primary }}>Change it</AppText>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={styles.secondary} activeOpacity={0.85} onPress={snooze} disabled={saving} accessibilityRole="button">
          <AppText variant="rowSubtitle" color="muted">Not now</AppText>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.tile,
    borderWidth: 1,
    borderColor: colors.primary,
    padding: spacing.base,
    marginTop: spacing.md,
    marginBottom: spacing.base,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  emoji: { fontSize: 28, lineHeight: 34 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.md },
  primary: {
    flex: 1,
    height: 44,
    borderRadius: radius.button,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { paddingHorizontal: spacing.md, height: 44, alignItems: 'center', justifyContent: 'center' },
});
