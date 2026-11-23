import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import AppText from '../ui/AppText';
import { colors, radius, spacing } from '../../theme';
import { inter } from '../../theme/fonts';
import { kgToLb, lbToKg, type Units } from '../../utils/formatters';
import { isAggressivePace, type PaceId } from '../../mmr/goalPace';
import { MAX_WEEKS, MIN_WEEKS, planWeightGoal, type PlanChoice, type PlanResult } from '../../mmr/weightGoalPlan';

/**
 * The weight goal form: where you are, where you want to be, how fast.
 *
 * No dates to type and no loss/gain switch. The start is the last weigh-in,
 * the direction comes from the two numbers, and the end date comes from the
 * speed. Used by the Weight goal screen and by onboarding, so both teach the
 * same thing. The parent gets the checked plan through onPlan and saves it.
 */
type Props = {
  units: Units;
  /** Latest weigh-in in lb. Null = not known, so the form asks. */
  currentLb: number | null;
  /** Goal weight to start from (the member's last goal), in lb. */
  initialGoalLb?: number | null;
  /** YYYY-MM-DD the plan starts on. */
  today: string;
  disabled?: boolean;
  /** Show errors on untouched fields too (after a save was tried). */
  showAllErrors?: boolean;
  onPlan: (result: PlanResult) => void;
};

type ChoiceId = PaceId | 'custom';
const PACES: Array<{ id: PaceId; label: string }> = [
  { id: 'steady', label: 'Steady' },
  { id: 'standard', label: 'Standard' },
  { id: 'aggressive', label: 'Aggressive' },
];

function num(text: string): number | null {
  const s = text.trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const trim1 = (n: number) => String(Math.round(n * 10) / 10);

function prettyDate(ymd: string, today: string) {
  const d = new Date(`${ymd}T12:00:00`);
  if (Number.isNaN(d.valueOf())) return ymd;
  const sameYear = ymd.slice(0, 4) === today.slice(0, 4);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

export default function WeightGoalForm({ units, currentLb, initialGoalLb, today, disabled, showAllErrors, onPlan }: Props) {
  const metric = units === 'metric';
  const unit = metric ? 'kg' : 'lb';
  const show = (lb: number) => trim1(metric ? lbToKg(lb) : lb);
  const toLb = (v: number | null) => (v == null ? null : metric ? kgToLb(v) : v);
  const step = metric ? 0.5 : 1;

  const [startText, setStartText] = useState('');
  const [editStart, setEditStart] = useState(false);
  const [goalText, setGoalText] = useState('');
  const [choice, setChoice] = useState<ChoiceId>('standard');
  const [customWeeks, setCustomWeeks] = useState(12);

  // Fill from the profile once it loads. Never overwrite what the member typed.
  const startTouched = useRef(false);
  const goalTouched = useRef(false);
  useEffect(() => {
    if (currentLb != null && !startTouched.current) setStartText(show(currentLb));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLb, metric]);
  useEffect(() => {
    if (initialGoalLb != null && !goalTouched.current) setGoalText(show(initialGoalLb));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGoalLb, metric]);

  const startLb = toLb(num(startText));
  const goalLb = toLb(num(goalText));

  const planFor = (c: PlanChoice) => planWeightGoal({ startLb, goalLb, choice: c, today });
  const paceCards = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ id: PaceId; label: string; endDate: string; weeks: number; lbPerWeek: number }> = [];
    for (const p of PACES) {
      const plan = planFor({ kind: 'pace', id: p.id }).plan;
      // Small goals hit the 4-week floor at every pace: show one card, not three alike.
      if (!plan || seen.has(plan.targetEndDate)) continue;
      seen.add(plan.targetEndDate);
      out.push({ id: p.id, label: p.label, endDate: plan.targetEndDate, weeks: plan.weeks, lbPerWeek: plan.lbPerWeek });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startLb, goalLb, today]);

  // A pace card can vanish when the numbers change. Fall back to the closest one left.
  const activeChoice: ChoiceId =
    choice === 'custom' || paceCards.some((c) => c.id === choice) ? choice : paceCards.length ? paceCards[paceCards.length - 1]!.id : choice;
  const result = planFor(activeChoice === 'custom' ? { kind: 'weeks', weeks: customWeeks } : { kind: 'pace', id: activeChoice });
  const plan = result.plan;

  const resultKey = plan ? `${plan.type}:${plan.startWeight}:${plan.goalWeight}:${plan.targetEndDate}` : `x:${result.startError}:${result.goalError}`;
  const onPlanRef = useRef(onPlan);
  onPlanRef.current = onPlan;
  useEffect(() => {
    onPlanRef.current(result);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey]);

  const tap = () => void Haptics.selectionAsync().catch(() => {});
  const bumpGoal = (dir: 1 | -1) => {
    tap();
    goalTouched.current = true;
    const base = num(goalText) ?? num(startText);
    if (base == null) return;
    setGoalText(trim1(Math.max(0, Math.round((base + dir * step) / step) * step)));
  };
  const openCustom = () => {
    tap();
    if (choice !== 'custom' && plan) setCustomWeeks(Math.max(MIN_WEEKS, Math.min(MAX_WEEKS, plan.weeks)));
    setChoice('custom');
  };
  const bumpWeeks = (dir: 1 | -1) => {
    tap();
    setCustomWeeks((w) => Math.max(MIN_WEEKS, Math.min(MAX_WEEKS, w + dir)));
  };

  const askStart = currentLb == null || editStart;
  const startError = result.startError && (showAllErrors || startText.trim() !== '') ? result.startError : null;
  const goalError = result.goalError && (showAllErrors || goalText.trim() !== '') ? result.goalError : null;
  const paceText = (lbPerWeek: number) => `${show(lbPerWeek)} ${unit} a week`;
  const hard = plan ? isAggressivePace(plan.lbPerWeek, plan.type === 'weightGain') : false;

  return (
    <View>
      {/* 1. Where you are */}
      <AppText variant="eyebrow" color="muted" style={styles.label}>Where you are</AppText>
      <View style={styles.card}>
        {askStart ? (
          <View style={styles.inputRow}>
            <TextInput
              style={styles.bigInput}
              value={startText}
              onChangeText={(t) => {
                startTouched.current = true;
                setStartText(t);
              }}
              placeholder={metric ? '85' : '190'}
              placeholderTextColor={colors.faint}
              keyboardType="decimal-pad"
              editable={!disabled}
              maxLength={6}
              accessibilityLabel="Your weight today"
            />
            <AppText variant="rowTitle" color="muted">{unit}</AppText>
          </View>
        ) : (
          <View style={styles.inputRow}>
            <AppText style={styles.bigValue}>{show(currentLb!)}</AppText>
            <AppText variant="rowTitle" color="muted">{unit}</AppText>
            <View style={{ flex: 1 }} />
            <TouchableOpacity onPress={() => setEditStart(true)} disabled={disabled} hitSlop={12} accessibilityRole="button">
              <AppText variant="rowSubtitle" style={{ color: colors.primary }}>Change</AppText>
            </TouchableOpacity>
          </View>
        )}
        <AppText variant="rowSubtitle" style={[styles.help, startError ? { color: colors.danger } : null]}>
          {startError ?? (askStart ? 'Your weight today. The goal starts here.' : 'Your last weigh-in. The goal starts here, today.')}
        </AppText>
      </View>

      {/* 2. Where you want to be */}
      <AppText variant="eyebrow" color="muted" style={styles.label}>Where you want to be</AppText>
      <View style={styles.card}>
        <View style={styles.inputRow}>
          <TouchableOpacity style={styles.stepBtn} onPress={() => bumpGoal(-1)} disabled={disabled} accessibilityRole="button" accessibilityLabel="Lower goal weight">
            <AppText style={styles.stepGlyph}>−</AppText>
          </TouchableOpacity>
          <View style={styles.goalCenter}>
            <TextInput
              style={[styles.bigInput, { textAlign: 'center', minWidth: 96 }]}
              value={goalText}
              onChangeText={(t) => {
                goalTouched.current = true;
                setGoalText(t);
              }}
              placeholder={metric ? '80' : '175'}
              placeholderTextColor={colors.faint}
              keyboardType="decimal-pad"
              editable={!disabled}
              maxLength={6}
              accessibilityLabel="Goal weight"
            />
            <AppText variant="rowTitle" color="muted">{unit}</AppText>
          </View>
          <TouchableOpacity style={styles.stepBtn} onPress={() => bumpGoal(1)} disabled={disabled} accessibilityRole="button" accessibilityLabel="Raise goal weight">
            <AppText style={styles.stepGlyph}>+</AppText>
          </TouchableOpacity>
        </View>
        <AppText variant="rowSubtitle" style={[styles.help, { textAlign: 'center' }, goalError ? { color: colors.danger } : null]}>
          {goalError ?? (plan ? `${plan.type === 'weightGain' ? 'Gain' : 'Lose'} ${show(plan.lbs)} ${unit}` : 'Your goal weight.')}
        </AppText>
      </View>

      {/* 3. How fast */}
      <AppText variant="eyebrow" color="muted" style={styles.label}>How fast</AppText>
      {!plan ? (
        <View style={styles.card}>
          <AppText variant="rowSubtitle" color="muted" style={styles.help}>Enter your goal weight to see your options.</AppText>
        </View>
      ) : (
        <View style={{ gap: spacing.sm }}>
          {paceCards.map((c) => {
            const active = activeChoice === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[styles.option, active && styles.optionActive]}
                activeOpacity={0.85}
                disabled={disabled}
                onPress={() => {
                  tap();
                  setChoice(c.id);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <View style={{ flex: 1 }}>
                  <AppText variant="rowTitle" color="primary">{c.label}</AppText>
                  <AppText variant="rowSubtitle" color="muted">{paceText(c.lbPerWeek)}</AppText>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <AppText variant="rowTitle" color="primary">{prettyDate(c.endDate, today)}</AppText>
                  <AppText variant="rowSubtitle" color="muted">{c.weeks} weeks</AppText>
                </View>
              </TouchableOpacity>
            );
          })}
          {activeChoice === 'custom' ? (
            <View style={[styles.option, styles.optionActive]}>
              <View style={{ flex: 1 }}>
                <AppText variant="rowTitle" color="primary">Your own pace</AppText>
                <AppText variant="rowSubtitle" color="muted">
                  {paceText(plan.lbPerWeek)} · {prettyDate(plan.targetEndDate, today)}
                </AppText>
              </View>
              <View style={styles.weeksStepper}>
                <TouchableOpacity style={styles.stepBtnSm} onPress={() => bumpWeeks(-1)} disabled={disabled || customWeeks <= MIN_WEEKS} accessibilityRole="button" accessibilityLabel="Fewer weeks">
                  <AppText style={styles.stepGlyphSm}>−</AppText>
                </TouchableOpacity>
                <AppText variant="rowTitle" color="primary" style={styles.weeksValue}>{customWeeks} wk</AppText>
                <TouchableOpacity style={styles.stepBtnSm} onPress={() => bumpWeeks(1)} disabled={disabled || customWeeks >= MAX_WEEKS} accessibilityRole="button" accessibilityLabel="More weeks">
                  <AppText style={styles.stepGlyphSm}>+</AppText>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity style={styles.customLink} onPress={openCustom} disabled={disabled} hitSlop={8} accessibilityRole="button">
              <AppText variant="rowSubtitle" style={{ color: colors.primary }}>Pick the number of weeks</AppText>
            </TouchableOpacity>
          )}
          {hard ? (
            <AppText variant="rowSubtitle" style={[styles.help, { color: colors.warning }]}>
              That is a hard pace to hold. Most goals this fast run out of time.
            </AppText>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: spacing.xs },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.listGroup,
    borderWidth: 1,
    borderColor: colors.borderCard,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
  },
  inputRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  goalCenter: { flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: spacing.sm },
  bigInput: { color: colors.textPrimary, fontSize: 32, fontFamily: inter.bold, paddingVertical: 0, minWidth: 110 },
  bigValue: { color: colors.textPrimary, fontSize: 32, lineHeight: 40, fontFamily: inter.bold },
  help: { marginTop: spacing.xs, color: colors.textMuted, lineHeight: 18 },
  stepBtn: {
    width: 48,
    height: 48,
    borderRadius: radius.button,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.borderCard,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  stepGlyph: { color: colors.textPrimary, fontSize: 24, lineHeight: 28, fontFamily: inter.semibold },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.listGroup,
    borderWidth: 1,
    borderColor: colors.borderCard,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    minHeight: 64,
  },
  optionActive: { backgroundColor: colors.primaryTint, borderColor: 'rgba(242,237,228,0.5)' },
  weeksStepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  weeksValue: { minWidth: 52, textAlign: 'center' },
  stepBtnSm: {
    width: 40,
    height: 40,
    borderRadius: radius.button,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.borderCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyphSm: { color: colors.textPrimary, fontSize: 20, lineHeight: 24, fontFamily: inter.semibold },
  customLink: { alignSelf: 'flex-start', paddingVertical: spacing.sm, paddingHorizontal: spacing.xs },
});
