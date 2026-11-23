import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import { impliedPace } from '../mmr/goalPace';
import { isGoalOutOfTime } from '../mmr/weightGoalPlan';
import { Alert, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, TouchableOpacity, TouchableWithoutFeedback, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';

import { AuthContext } from '../store/AuthContext';
import { db } from '../firebase/firebase';
import { goalChangeTiming, subscribeMyMmrGoals } from '../services/mmrGoals';
import { subscribeMyProfile, updateMyProfile } from '../services/profile';
import { DEFAULT_TZ, yyyyMmDdInTz } from '../mmr/time';
import { useMyUnits } from '../hooks/useMyUnits';
import { formatWeightForUnits } from '../utils/formatters';
import AppText from '../components/ui/AppText';
import EditRow from '../components/ui/EditRow';
import PrimaryButton from '../components/ui/PrimaryButton';
import { colors, radius, spacing } from '../theme';

function toNumberOrNull(t: string) {
  const s = t.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Defaults seeded from the user's training intent (users/{uid}.goalMode). */
const RESTART_DEFAULTS: Record<string, { dailyCalorieGoal: number; workoutsPerWeek: number }> = {
  cut: { dailyCalorieGoal: 1800, workoutsPerWeek: 4 },
  bulk: { dailyCalorieGoal: 2800, workoutsPerWeek: 5 },
  maintenance: { dailyCalorieGoal: 2200, workoutsPerWeek: 4 },
};

/** Section header with an on/off toggle for a whole scoring category. */
function CategoryHeader({ title, subtitle, value, onValueChange, disabled }: { title: string; subtitle?: string; value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={styles.catHeader}>
      <View style={{ flex: 1, paddingRight: spacing.sm }}>
        <AppText variant="rowTitle" color="primary">{title}</AppText>
        {subtitle ? <AppText variant="rowSubtitle" color="muted" style={{ marginTop: 2 }}>{subtitle}</AppText> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.ringNotLogged, true: colors.success }}
        thumbColor="#FFFFFF"
        ios_backgroundColor={colors.ringNotLogged}
      />
    </View>
  );
}

/**
 * The Goals page: weekly targets and the calorie goal are set here. The
 * weight goal shows as one summary row; its own flow (WeightGoalScreen) sets
 * it, any day of the week. Each of the three core categories (Workouts, Calories, Weight)
 * can be toggled on/off: opting a category out means you're never penalized for
 * it, but you level up slower (tracking all three is fastest — see breadthFactor
 * in mmr/scoring.ts). Changes stamp `goalsEffectiveWeekId` so this week's rank
 * stays fair.
 */
export default function MMRGoalsScreen() {
  const { user } = useContext(AuthContext);
  const insets = useSafeAreaInsets();
  const nav = useNavigation<any>();
  const units = useMyUnits();

  const [raw, setRaw] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // Category toggles.
  const [workoutsEnabled, setWorkoutsEnabled] = useState(true);
  const [caloriesEnabled, setCaloriesEnabled] = useState(true);
  const [weightEnabled, setWeightEnabled] = useState(false);

  // Weekly targets
  const [workoutsPerWeek, setWorkoutsPerWeek] = useState('3');
  const [calorieDaysPerWeek, setCalorieDaysPerWeek] = useState('5');
  const [dailyCalorieGoal, setDailyCalorieGoal] = useState('2500');
  const [firstWeekId, setFirstWeekId] = useState<string | null | undefined>(undefined);
  const [logWeightDaysPerWeek, setLogWeightDaysPerWeek] = useState('5');


  useEffect(() => {
    if (!user) return;
    return subscribeMyMmrGoals(user.uid, setRaw);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    return subscribeMyProfile(
      user.uid,
      (p) => {
        if (!p) return;
        if (typeof p.dailyCalorieGoal === 'number') setDailyCalorieGoal(String(p.dailyCalorieGoal));
        if (typeof p.logWeightDaysPerWeek === 'number' && p.logWeightDaysPerWeek > 0) setLogWeightDaysPerWeek(String(p.logWeightDaysPerWeek));
        const fw = (p as any).firstWeekId;
        setFirstWeekId(typeof fw === 'string' ? fw : null);
      },
      undefined,
    );
  }, [user]);

  useEffect(() => {
    // Hydrate values + toggles from Firestore if present.
    const w = raw.workouts;
    if (w?.targetWorkoutsPerWeek != null) setWorkoutsPerWeek(String(w.targetWorkoutsPerWeek));
    if (w?.status) setWorkoutsEnabled(w.status !== 'paused');

    const c = raw.calorieDays;
    if (c?.targetDaysPerWeek != null) setCalorieDaysPerWeek(String(c.targetDaysPerWeek));
    if (c?.status) setCaloriesEnabled(c.status !== 'paused');

    setWeightEnabled(raw.weightLoss?.status === 'active' || raw.weightGain?.status === 'active');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw.workouts, raw.calorieDays, raw.weightLoss, raw.weightGain]);

  // Goal changes are MONDAY-ONLY once you're set up. Mid-week target edits let
  // someone lower the bar after a bad week (and make week-over-week comparisons
  // meaningless). First-time setup is always allowed so onboarding isn't
  // blocked, and the scorer's goalsSnapshot already protects the in-flight
  // week's math either way.
  const hasExistingGoals = useMemo(
    () => Object.values(raw ?? {}).some((g: any) => g && g.status === 'active'),
    [raw],
  );
  const isMondayEt = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: DEFAULT_TZ, weekday: 'short' }).format(new Date()) === 'Mon';
    } catch {
      return new Date().getDay() === 1;
    }
  }, []);
  // ...except in your FIRST week: goals are still being dialed in, the week
  // can't cost FP (firstWeekGrace), and edits apply right away. A new member
  // couldn't flip calories off on day two.
  const timing = goalChangeTiming(firstWeekId ?? null);
  const inFirstWeek = firstWeekId !== undefined && timing.rightAway; // undefined = profile not loaded yet
  const goalsLocked = hasExistingGoals && !isMondayEt && !inFirstWeek;
  const canSave = useMemo(() => Boolean(user?.uid) && !saving && !goalsLocked, [saving, user?.uid, goalsLocked]);
  const trackedCount = (workoutsEnabled ? 1 : 0) + (caloriesEnabled ? 1 : 0) + (weightEnabled ? 1 : 0);

  // The weight goal as it stands. Its own flow changes it; this page shows it.
  const today = yyyyMmDdInTz(new Date(), DEFAULT_TZ);
  const hasNumbers = (g: any) => g && Number(g.startWeight) > 0 && Number(g.goalWeight) > 0;
  const weightDocs = [raw.weightLoss, raw.weightGain].filter(hasNumbers);
  const activeWeight = weightDocs.find((g) => g.status === 'active') ?? null;
  // Switched off with time still on the clock: the switch can bring it back.
  const resumableWeight = activeWeight ? null : weightDocs.find((g) => g.status === 'paused' && String(g.targetEndDate ?? '') > today) ?? null;
  const pastWeight = activeWeight ? null : weightDocs.find((g) => g.status === 'ended') ?? weightDocs.find((g) => g.status === 'completed') ?? null;
  const bare = (lb: number) => formatWeightForUnits(lb, units).replace(/ (lb|kg)$/, '');
  const dateLabel = (ymd: string, withDay = false) => {
    const d = new Date(`${ymd}T12:00:00`);
    return Number.isNaN(d.valueOf()) ? ymd : d.toLocaleDateString('en-US', { ...(withDay ? { weekday: 'short' as const } : {}), month: 'short', day: 'numeric' });
  };
  const weightSummary = (() => {
    const g = activeWeight ?? resumableWeight ?? pastWeight;
    if (!g) return { title: 'No weight goal', sub: 'Weigh-ins earn FP once you set one.', action: 'Set goal' };
    const range = `${bare(Number(g.startWeight))} → ${formatWeightForUnits(Number(g.goalWeight), units)}`;
    const end = String(g.targetEndDate ?? '');
    if (g.status === 'completed') return { title: `Reached ${formatWeightForUnits(Number(g.goalWeight), units)}`, sub: 'Set the next one to keep earning FP.', action: 'Set next' };
    if (isGoalOutOfTime(g, today)) return { title: range, sub: `Ran out of time ${dateLabel(end)}. Not scored until you set the next one.`, action: 'Set next' };
    const pace = impliedPace(String(g.startDate ?? ''), end, Math.abs(Number(g.startWeight) - Number(g.goalWeight)));
    const paceText = pace != null ? `${bare(pace)} ${units === 'metric' ? 'kg' : 'lb'} a week · ` : '';
    return { title: range, sub: `${paceText}by ${dateLabel(end, true)}${g.status === 'paused' ? ' · switched off' : ''}`, action: 'Change' };
  })();
  const openWeightGoal = () => nav.navigate('WeightGoal');
  const onWeightToggle = (v: boolean) => {
    if (!v) return setWeightEnabled(false);
    if (activeWeight || resumableWeight) return setWeightEnabled(true);
    openWeightGoal(); // nothing to switch back on: set one
  };

  const applyRestartDefaults = async () => {
    let mode = 'maintenance';
    try {
      if (user && db) {
        const snap = await getDoc(doc(db, 'users', user.uid));
        const gm = snap.exists() ? (snap.data() as any)?.goalMode : null;
        if (typeof gm === 'string' && RESTART_DEFAULTS[gm]) mode = gm;
      }
    } catch {
      // Fall back to maintenance defaults if the profile read fails.
    }
    const d = RESTART_DEFAULTS[mode]!;
    setWorkoutsEnabled(true);
    setCaloriesEnabled(true);
    setWeightEnabled(false);
    setWorkoutsPerWeek(String(d.workoutsPerWeek));
    setDailyCalorieGoal(String(d.dailyCalorieGoal));
    setCalorieDaysPerWeek('5');
    setLogWeightDaysPerWeek('5');
    setError(null);
    setSaved(null);
  };

  const confirmRestart = () => {
    Alert.alert(
      'Restart goals?',
      'This resets your targets to defaults based on your training intent and switches your weight goal off. Tap "Save goals" to apply.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restart', style: 'destructive', onPress: () => void applyRestartDefaults() },
      ],
    );
  };

  const save = async () => {
    if (!user) return;
    setError(null);
    setSaved(null);
    setSaving(true);
    try {
      if (!workoutsEnabled && !caloriesEnabled && !weightEnabled) {
        throw new Error('Enable at least one category to earn rank.');
      }

      const wNum = toNumberOrNull(workoutsPerWeek);
      const cNum = toNumberOrNull(calorieDaysPerWeek);
      const dcgNum = toNumberOrNull(dailyCalorieGoal);
      const wDaysNum = toNumberOrNull(logWeightDaysPerWeek);

      // Validate only the enabled categories.
      if (workoutsEnabled && (wNum == null || wNum <= 0 || wNum > 7)) throw new Error('Workouts/week must be 1–7.');
      if (caloriesEnabled) {
        if (cNum == null || cNum <= 0 || cNum > 7) throw new Error('Calorie days/week must be 1–7.');
        if (dcgNum == null || dcgNum < 0 || dcgNum > 20000) throw new Error('Daily calorie goal must be between 0 and 20000.');
      }

      if (weightEnabled && (wDaysNum == null || wDaysNum < 0 || wDaysNum > 7)) throw new Error('Weigh-in days/week must be 0–7.');
      if (!db) throw new Error("Couldn't save. Try again.");

      const wTarget = Math.round(wNum ?? raw.workouts?.targetWorkoutsPerWeek ?? 3);
      const cTarget = Math.round(cNum ?? raw.calorieDays?.targetDaysPerWeek ?? 5);

      // Everything is checked above. ONE batch from here: the goals and the
      // week they count from land together or not at all. (They used to be
      // written one by one, so a late error left half a page saved.)
      const batch = writeBatch(db);
      const goalRef = (id: string) => doc(db, 'users', user.uid, 'goals', id);
      const put = (id: string, patch: Record<string, unknown>) =>
        batch.set(goalRef(id), { type: id, ...patch, updatedAt: serverTimestamp() }, { merge: true });

      // Workouts category (minutes goal, if present, tracks the workouts toggle).
      put('workouts', { status: workoutsEnabled ? 'active' : 'paused', targetWorkoutsPerWeek: wTarget });
      if (raw.minutes) put('minutes', { status: workoutsEnabled ? 'active' : 'paused' });
      // Calories category.
      put('calorieDays', { status: caloriesEnabled ? 'active' : 'paused', targetDaysPerWeek: cTarget });
      // Weight category: this page only switches it on and off. The numbers
      // belong to the weight goal flow.
      if (weightEnabled) {
        if (!activeWeight && resumableWeight) put(String(resumableWeight.type), { status: 'active' });
      } else {
        for (const g of weightDocs) if (g.status === 'active') put(String(g.type), { status: 'paused' });
      }
      // Stamp when goal changes should count for MMR fairness (next ISO week).
      batch.set(doc(db, 'users', user.uid), { goalsEffectiveWeekId: timing.weekId, updatedAt: serverTimestamp() }, { merge: true });
      await batch.commit();

      // Mirror goal inputs into the profile (drives group compliance charts +
      // recommendations). Disabled categories write 0 so the group view matches.
      await updateMyProfile({
        uid: user.uid,
        dailyCalorieGoal: dcgNum != null ? Math.round(dcgNum) : undefined,
        workoutsPerWeek: workoutsEnabled ? wTarget : 0,
        logCaloriesDaysPerWeek: caloriesEnabled ? cTarget : 0,
        logWeightDaysPerWeek: weightEnabled && wDaysNum != null ? Math.round(wDaysNum) : 0,
      });

      setSaved(inFirstWeek ? 'Saved. It counts right away this first week.' : 'Saved. Changes apply from next week.');
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!user) {
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          <AppText variant="body" color="primary">You must be signed in.</AppText>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'on-drag' : 'none'}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.content, { paddingBottom: spacing.xxl + insets.bottom }]}
          >
            {goalsLocked ? (
              <View style={styles.lockCard}>
                <AppText variant="rowTitle" color="primary">🔒 Weekly targets change on Mondays</AppText>
                <AppText variant="rowSubtitle" color="secondary" style={{ marginTop: 4 }}>
                  Workout, calorie and weigh-in targets are locked for the rest of the week so a rough week can't be
                  edited away. Your weight goal can be changed any day.
                </AppText>
              </View>
            ) : null}
            <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>What you track</AppText>
            <AppText variant="rowSubtitle" color="muted" style={styles.intro}>
              Toggle a category off if you're not tracking it. You won't be penalized for it, but you'll level up
              slower. Tracking all three ranks up fastest. ({trackedCount}/3 on)
            </AppText>

            {/* Workouts */}
            <View style={styles.group}>
              <CategoryHeader
                title="Workouts"
                subtitle="Days per week you plan to train"
                value={workoutsEnabled}
                onValueChange={setWorkoutsEnabled}
                disabled={!canSave}
              />
              {workoutsEnabled ? (
                <>
                  <View style={styles.divider} />
                  <View style={styles.rowBlock}>
                    <AppText variant="rowTitle" color="primary">Workout days / week</AppText>
                    <AppText variant="rowSubtitle" color="muted" style={styles.subline}>Miss it and you lose MP</AppText>
                    <View style={styles.workoutChips}>
                      {[1, 2, 3, 4, 5, 6, 7].map((n) => {
                        const active = workoutsPerWeek.trim() === String(n);
                        return (
                          <TouchableOpacity
                            key={n}
                            onPress={() => setWorkoutsPerWeek(String(n))}
                            disabled={!canSave}
                            style={[styles.workoutChip, active && styles.chipActive]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                          >
                            <AppText variant="cardLabel" style={{ color: active ? colors.primaryOnDark : colors.textSecondary }}>{n}</AppText>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                </>
              ) : null}
            </View>

            {/* Calories */}
            <View style={[styles.group, styles.groupGap]}>
              <CategoryHeader
                title="Calories"
                subtitle="Daily intake target, scored on logged days"
                value={caloriesEnabled}
                onValueChange={setCaloriesEnabled}
                disabled={!canSave}
              />
              {caloriesEnabled ? (
                <>
                  <View style={styles.divider} />
                  <EditRow
                    label="Daily calories"
                    value={dailyCalorieGoal}
                    onChangeText={setDailyCalorieGoal}
                    subline="Your daily intake target"
                    placeholder="2200"
                    suffix="kcal"
                    keyboardType="number-pad"
                    editable={canSave}
                  />
                  <EditRow
                    label="Calorie days / week"
                    value={calorieDaysPerWeek}
                    onChangeText={setCalorieDaysPerWeek}
                    subline="Days you'll hit your calorie goal (1–7)"
                    placeholder="5"
                    keyboardType="number-pad"
                    editable={canSave}
                    showDivider={false}
                  />
                </>
              ) : null}
            </View>

            {/* Weight */}
            <View style={[styles.group, styles.groupGap]}>
              <CategoryHeader
                title="Weight"
                subtitle="A goal weight and the pace to reach it"
                value={weightEnabled}
                onValueChange={onWeightToggle}
                disabled={!canSave}
              />
              <View style={styles.divider} />
              <View style={styles.weightRow}>
                <View style={{ flex: 1 }}>
                  <AppText variant="rowTitle" color="primary">{weightSummary.title}</AppText>
                  <AppText variant="rowSubtitle" color="muted" style={styles.subline}>{weightSummary.sub}</AppText>
                </View>
                <TouchableOpacity style={styles.weightBtn} onPress={openWeightGoal} disabled={saving} activeOpacity={0.85} accessibilityRole="button">
                  <AppText variant="cardLabel" style={{ color: colors.primaryOnDark }}>{weightSummary.action}</AppText>
                </TouchableOpacity>
              </View>
              {weightEnabled ? (
                <>
                  <View style={styles.divider} />
                  <EditRow
                    label="Weigh-in days / week"
                    value={logWeightDaysPerWeek}
                    onChangeText={setLogWeightDaysPerWeek}
                    subline="Days you'll log your weight (0–7)"
                    placeholder="5"
                    keyboardType="number-pad"
                    editable={canSave}
                    showDivider={false}
                  />
                </>
              ) : null}
            </View>

            <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>Reset &amp; recalculate</AppText>
            <View style={[styles.group, styles.resetCard]}>
              <AppText variant="rowSubtitle" color="muted" style={styles.resetCopy}>
                Start fresh. Targets are recalculated from your training intent.
              </AppText>
              <PrimaryButton secondary onPress={confirmRestart} disabled={!canSave}>
                Restart goals
              </PrimaryButton>
              <AppText variant="rowSubtitle" color="muted" style={styles.fairnessCaption}>
                Goal changes apply from next week so this week's rank is fair
              </AppText>
            </View>

            {error ? <AppText variant="rowSubtitle" color="danger" style={styles.message}>{error}</AppText> : null}
            {saved ? <AppText variant="rowSubtitle" color="success" style={styles.message}>{saved}</AppText> : null}

            <PrimaryButton onPress={save} disabled={!canSave} loading={saving} style={styles.saveButton}>
              {goalsLocked ? 'Opens Monday' : 'Save goals'}
            </PrimaryButton>
          </ScrollView>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.lg },
  sectionLabel: { marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: spacing.xs },
  intro: { marginBottom: spacing.md, marginLeft: spacing.xs, lineHeight: 18 },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.listGroup,
    borderWidth: 1,
    borderColor: colors.borderCard,
    paddingHorizontal: spacing.base,
  },
  groupGap: { marginTop: spacing.md },
  catHeader: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, minHeight: 56 },
  rowBlock: { paddingVertical: spacing.md, gap: 2 },
  subline: { paddingRight: spacing.sm },
  divider: { height: 1, backgroundColor: colors.divider },
  workoutChips: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  workoutChip: {
    flex: 1,
    height: 36,
    borderRadius: radius.chip,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.borderCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.primaryTint, borderColor: 'rgba(242,237,228,0.5)' },
  weightRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  weightBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: radius.chip,
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: 'rgba(242,237,228,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetCard: { paddingVertical: spacing.base, gap: spacing.md },
  resetCopy: { lineHeight: 18 },
  fairnessCaption: { textAlign: 'center', lineHeight: 18 },
  message: { marginTop: spacing.base, textAlign: 'center' },
  lockCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.tile,
    borderWidth: 1,
    borderColor: 'rgba(233,181,66,0.4)',
    padding: spacing.base,
    marginBottom: spacing.base,
  },
  saveButton: { marginTop: spacing.base },
});
