import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TouchableWithoutFeedback, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { AuthContext } from '../store/AuthContext';
import { goalChangeTiming, saveWeightGoalPlan, subscribeMyMmrGoals } from '../services/mmrGoals';
import { subscribeMyProfile } from '../services/profile';
import { useMyUnits } from '../hooks/useMyUnits';
import { formatWeightForUnits } from '../utils/formatters';
import { DEFAULT_TZ, yyyyMmDdInTz } from '../mmr/time';
import { goalProgress, isGoalOutOfTime, type PlanResult } from '../mmr/weightGoalPlan';
import WeightGoalForm from '../components/goals/WeightGoalForm';
import AppText from '../components/ui/AppText';
import PrimaryButton from '../components/ui/PrimaryButton';
import { colors, radius, spacing } from '../theme';

function shortDate(ymd: string) {
  const d = new Date(`${ymd}T12:00:00`);
  return Number.isNaN(d.valueOf()) ? ymd : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Set or re-plan a weight goal: three answers, one save. Open any day of the
 * week (the weight goal never feeds the daily streak, and a change counts
 * from next week like every other goal change).
 */
export default function WeightGoalScreen() {
  const { user } = useContext(AuthContext);
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const units = useMyUnits();

  const [goals, setGoals] = useState<Record<string, any> | null>(null);
  const [currentLb, setCurrentLb] = useState<number | null>(null);
  const [firstWeekId, setFirstWeekId] = useState<string | null>(null);
  const [weighDays, setWeighDays] = useState<number | null>(null);
  const [profileReady, setProfileReady] = useState(false);
  const [result, setResult] = useState<PlanResult>({ plan: null, startError: null, goalError: null });
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => (user?.uid ? subscribeMyMmrGoals(user.uid, setGoals) : undefined), [user?.uid]);
  useEffect(() => {
    if (!user?.uid) return;
    return subscribeMyProfile(
      user.uid,
      (p) => {
        const w = Number(p?.weightCurrent);
        setCurrentLb(Number.isFinite(w) && w > 0 ? Math.round(w * 10) / 10 : null);
        const fw = (p as any)?.firstWeekId;
        setFirstWeekId(typeof fw === 'string' ? fw : null);
        setWeighDays(typeof p?.logWeightDaysPerWeek === 'number' ? p.logWeightDaysPerWeek : null);
        setProfileReady(true);
      },
      () => setProfileReady(true),
    );
  }, [user?.uid]);

  const today = useMemo(() => yyyyMmDdInTz(new Date(), DEFAULT_TZ), []);
  // The goal on file: its goal weight is the best first guess for the next one.
  const last = useMemo(() => {
    if (!goals) return null;
    const all = [goals.weightLoss, goals.weightGain].filter((g) => g && Number(g.goalWeight) > 0);
    return all.find((g) => g.status === 'active') ?? all.find((g) => g.status === 'ended') ?? null;
  }, [goals]);
  const lastLine = useMemo(() => {
    if (!last) return null;
    const bare = (lb: number) => formatWeightForUnits(lb, units).replace(/ (lb|kg)$/, '');
    const range = `${bare(Number(last.startWeight))} → ${formatWeightForUnits(Number(last.goalWeight), units)}`;
    const due = last.targetEndDate ? shortDate(String(last.targetEndDate)) : null;
    if (isGoalOutOfTime(last, today)) {
      const p = goalProgress(last, currentLb);
      const got = p && p.doneLb > 0 ? ` You ${p.isGain ? 'gained' : 'lost'} ${bare(p.doneLb)} of ${formatWeightForUnits(p.totalLb, units)}.` : '';
      return `Your last goal: ${range}${due ? `, due ${due}` : ''}.${got}`;
    }
    return `Your goal now: ${range}${due ? ` by ${due}` : ''}. A new goal replaces it.`;
  }, [last, currentLb, units, today]);

  const timing = goalChangeTiming(firstWeekId);
  const plan = result.plan;

  const save = async () => {
    if (!user?.uid || saving) return;
    setTried(true);
    setError(null);
    if (!plan) return;
    setSaving(true);
    try {
      await saveWeightGoalPlan({
        uid: user.uid,
        plan,
        prevGoals: goals ?? {},
        effectiveWeekId: timing.weekId,
        // Weigh-ins were off: a weight goal turns them on.
        ...(weighDays == null || weighDays <= 0 ? { weighDays: 5 } : {}),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      nav.goBack();
    } catch (e) {
      console.error('[WeightGoal] save failed:', e);
      setError('That did not save. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!user) return <View style={styles.container} />;

  return (
    <View style={styles.container}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'on-drag' : 'none'}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.content, { paddingBottom: spacing.xxl + insets.bottom }]}
          >
            {lastLine ? (
              <View style={styles.lastCard}>
                <AppText variant="rowSubtitle" color="secondary" style={{ lineHeight: 19 }}>{lastLine}</AppText>
              </View>
            ) : null}

            {profileReady && goals ? (
              <WeightGoalForm
                units={units}
                currentLb={currentLb}
                initialGoalLb={last ? Number(last.goalWeight) : null}
                today={today}
                disabled={saving}
                showAllErrors={tried}
                onPlan={setResult}
              />
            ) : null}

            {error ? <AppText variant="rowSubtitle" color="danger" style={styles.message}>{error}</AppText> : null}
            <PrimaryButton onPress={save} disabled={saving || !profileReady} loading={saving} style={styles.saveButton}>
              Start this goal
            </PrimaryButton>
            <AppText variant="rowSubtitle" color="muted" style={styles.caption}>
              {timing.rightAway ? 'It counts right away this first week.' : 'It counts from next week, so this week stays fair.'}
            </AppText>
          </ScrollView>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  lastCard: {
    backgroundColor: colors.surface2,
    borderRadius: radius.tile,
    padding: spacing.base,
    marginTop: spacing.sm,
  },
  message: { marginTop: spacing.base, textAlign: 'center' },
  saveButton: { marginTop: spacing.xl },
  caption: { marginTop: spacing.md, textAlign: 'center' },
});
