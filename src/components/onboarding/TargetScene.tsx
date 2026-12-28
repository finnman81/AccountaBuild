import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Title } from '../newyear/QuestionScenes';
import { Big, Choice, Pop, Rise, useCompact } from '../newyear/parts';
import AppText from '../ui/AppText';
import { isAggressivePace, type PaceId } from '../../mmr/goalPace';
import { planWeightGoal, type WeightGoalPlan } from '../../mmr/weightGoalPlan';
import { colors, spacing } from '../../theme';
import { display } from '../../theme/fonts';
import { kgToLb, lbToKg, type Units } from '../../utils/formatters';

const PACES = [['steady', 'Steady'], ['standard', 'Standard'], ['aggressive', 'Fast']] as const;
const UNITS = [['imperial', 'Pounds'], ['metric', 'Kilograms']] as const;
const one = (n: number) => String(Math.round(n * 10) / 10);

function Weight({ label, value, onChange, size, hint, bad }: { label: string; value: string; onChange: (t: string) => void; size: number; hint: string; bad: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <AppText variant="rowTitle" color="secondary">{label}</AppText>
      <TextInput
        value={value}
        onChangeText={(t) => onChange(t.replace(',', '.').replace(/[^0-9.]/g, ''))}
        keyboardType="decimal-pad"
        maxLength={5}
        placeholder={hint}
        placeholderTextColor={colors.faint}
        selectionColor={colors.primary}
        accessibilityLabel={label}
        style={[styles.input, { fontSize: size, height: Math.round(size * 1.2), borderBottomColor: bad ? colors.danger : value ? colors.primary : colors.textMuted }]}
      />
    </View>
  );
}

/**
 * Where they are, where they want to be, how fast. The same plan as the Weight
 * goal page (mmr/weightGoalPlan); that page also takes a custom number of weeks.
 */
export default function TargetScene({ units, onUnits, currentLb, plan, today, onPlan }: {
  units: Units;
  onUnits: (u: Units) => void;
  currentLb: number | null;
  /** What they set last time they were on this step. */
  plan: WeightGoalPlan | null;
  today: string;
  onPlan: (p: WeightGoalPlan | null) => void;
}) {
  const compact = useCompact();
  const unit = units === 'metric' ? 'kg' : 'lb';
  const show = (lb: number) => one(units === 'metric' ? lbToKg(lb) : lb);
  const startLbs = plan?.startWeight ?? currentLb;
  const [now, setNow] = useState(startLbs != null ? show(startLbs) : '');
  const [goal, setGoal] = useState(plan ? show(plan.goalWeight) : '');
  const [pace, setPace] = useState<PaceId>('standard');
  const lb = (t: string) => { const n = Number(t); return t && Number.isFinite(n) ? (units === 'metric' ? kgToLb(n) : n) : null; };
  const result = planWeightGoal({ startLb: lb(now), goalLb: lb(goal), choice: { kind: 'pace', id: pace }, today });
  const made = result.plan;

  const key = made ? `${made.startWeight}:${made.goalWeight}:${made.targetEndDate}` : '';
  const send = useRef(onPlan);
  send.current = onPlan;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { send.current(made); }, [key]);

  // Swap units: carry the typed numbers over.
  const swap = (u: Units) => {
    const to = (t: string) => { const v = lb(t); return v == null ? t : one(u === 'metric' ? lbToKg(v) : v); };
    setNow(to(now));
    setGoal(to(goal));
    onUnits(u);
  };

  // Two digits in "175" is still typing, not a mistake.
  const enough = (t: string) => t.replace(/\..*/, '').length >= (units === 'metric' ? 2 : 3);
  const error = enough(now) && result.startError ? result.startError : enough(now) && enough(goal) ? result.goalError : null;
  const size = compact ? 56 : 72;
  const by = made ? new Date(`${made.targetEndDate}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  return (
    <>
      <Title sub="Weigh-ins earn FP once you have a goal weight.">Where are you headed?</Title>
      <Rise i={1}><Choice options={UNITS} value={units} onPick={swap} height={48} /></Rise>
      <Rise i={2} style={styles.pair}>
        <Weight label="Today" value={now} onChange={setNow} size={size} hint={units === 'metric' ? '85' : '190'} bad={!!error && !!result.startError} />
        <Weight label="Goal" value={goal} onChange={setGoal} size={size} hint={units === 'metric' ? '80' : '175'} bad={!!error && !result.startError} />
      </Rise>
      {error ? <AppText variant="body" color="danger" style={{ marginTop: spacing.md }}>{error}</AppText> : null}
      {made ? (
        <Rise i={0}>
          <Choice options={PACES} value={pace} onPick={setPace} height={48} />
          <View style={styles.by}>
            <Pop k={key}><Big size={compact ? 40 : 54}>{`By ${by}`}</Big></Pop>
          </View>
          <AppText variant="body" color="secondary" style={{ marginTop: 4 }}>
            {isAggressivePace(made.lbPerWeek, made.type === 'weightGain')
              ? `${show(made.lbPerWeek)} ${unit} a week. That's a hard pace to hold.`
              : `${made.type === 'weightGain' ? 'Gain' : 'Lose'} ${show(made.lbPerWeek)} ${unit} a week for ${made.weeks} weeks.`}
          </AppText>
        </Rise>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 20, marginTop: spacing.xl },
  input: { color: colors.textPrimary, fontFamily: display.extrabold, includeFontPadding: false, paddingVertical: 0, borderBottomWidth: 2 },
  by: { marginTop: spacing.lg },
});
