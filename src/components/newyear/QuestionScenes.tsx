import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { Icon } from 'react-native-paper';

import AppText from '../ui/AppText';
import PressableScale from '../ui/PressableScale';
import Text from '../ui/Text';
import { NOTIF_LEVELS, type NotifLevel } from '../../services/appSettings';
import { reminderBodyFor, REMINDER_STYLES, type ReminderStyle } from '../../services/reminderStyle';
import type { NewYearData, NotifAnswers } from '../../services/newYear';
import { colors, radius, spacing } from '../../theme';
import { typography } from '../../theme/typography';
import { clockParts, clockShort, hoursLabel, suggestedDays, type NewYearAnswers } from '../../viewmodels/newYear';
import { Big, buzz, Choice, DayMarks, EASE, FIRST_HOUR, HourBars, MARK_OFF, Pop, PushRow, Rise, useCompact } from './parts';

const YES_NO = [[true, 'Yes'], [false, 'Not this year']] as const;
const YES_NOT_NOW = [[true, 'Yes'], [false, 'Not now']] as const;
const days = (n: number) => (n === 1 ? 'day' : 'days');

export function Title({ children, sub, onWash }: { children: string; sub?: string; onWash?: boolean }) {
  const compact = useCompact();
  const size = 44 * 0.82;
  return (
    <Rise>
      <AppText variant="displayTitle" color="primary" style={compact && { fontSize: size, lineHeight: size + 2 }} accessibilityRole="header">{children}</AppText>
      {sub ? <AppText variant="body" color="secondary" style={[styles.sub, onWash && { color: colors.onWash }]}>{sub}</AppText> : null}
    </Rise>
  );
}

function Fact({ children, action }: { children: React.ReactNode; action?: { label: string; onPress: () => void } | null }) {
  return (
    <View style={styles.fact}>
      <AppText variant="body" color="secondary" style={{ flex: 1 }}>{children}</AppText>
      {action ? (
        <PressableScale style={styles.try} onPress={() => { buzz.tap(); action.onPress(); }} accessibilityRole="button">
          <Text style={styles.tryText}>{action.label}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}
const B = ({ children }: { children: React.ReactNode }) => <AppText variant="rowTitle" color="primary">{children}</AppText>;

// ── The new rule ────────────────────────────────────────────────────────────

function Fill({ pct, delay, bonus }: { pct: number; delay: number; bonus?: boolean }) {
  const v = useSharedValue(0);
  useEffect(() => { v.value = withDelay(delay, withTiming(1, { duration: 700, easing: EASE })); }, [v, delay]);
  const anim = useAnimatedStyle(() => ({ width: `${pct * v.value}%` }));
  return <Animated.View style={[{ height: '100%', backgroundColor: bonus ? colors.primary : MARK_OFF, marginLeft: bonus ? 3 : 0 }, anim]} />;
}

function RuleBlock({ head, rows, from, i }: { head: string; rows: Array<[string, number]>; from: number; i: number }) {
  const compact = useCompact();
  return (
    <Rise i={i} style={{ marginTop: compact ? 14 : 28, gap: compact ? 10 : 18 }}>
      <AppText variant="rowTitle" color="secondary">{head}</AppText>
      {rows.map(([name, bonus], k) => (
        <View key={name} accessible accessibilityLabel={`${head}, ${name}: ${bonus}% more`}>
          <View style={[styles.ruleHead, compact && { marginBottom: 5 }]}>
            <Text style={styles.ruleName}>{name}</Text>
            <Text style={styles.ruleGain}>{`+${bonus}%`}</Text>
          </View>
          <View style={[styles.ruleTrack, compact && { height: 12 }]}>
            <Fill pct={70} delay={from + k * 160} />
            <Fill pct={bonus * 0.7} delay={from + 500 + k * 160} bonus />
          </View>
        </View>
      ))}
    </Rise>
  );
}

/** `days`: their workout goal, or null when they don't track workouts. */
export function RuleScene({ days: goal, sub = 'Shorter workouts still earn full FP.' }: { days: number | null; sub?: string }) {
  const n = goal ?? 4;
  return (
    <>
      <Title sub={sub}>More time earns more</Title>
      <RuleBlock i={1} from={250} head="In one workout" rows={[['45 min', 15], ['75 min', 30]]} />
      <RuleBlock i={2} from={650} head="Or across your week" rows={[[hoursLabel(n * 60), 15], [hoursLabel(n * 75), 30]]} />
      <Rise i={3} style={styles.fact}>
        <AppText variant="body" color="secondary" style={{ flex: 1 }}>
          {goal == null ? 'For a goal of 4 days' : <>For your goal of <B>{`${n} ${days(n)}`}</B></>}, an hour each. You get whichever pays more.
        </AppText>
      </Rise>
    </>
  );
}

// ── Goals ───────────────────────────────────────────────────────────────────

type GoalProps = {
  data: Pick<NewYearData, 'goals' | 'average' | 'loggedCalories' | 'weightGoal'>;
  a: NewYearAnswers;
  set: (p: Partial<NewYearAnswers>) => void;
  scale: number;
  /** Setting up for the first time, so there is no last year to talk about. */
  fresh?: boolean;
};

export function WorkoutsScene({ data, a, set, scale, fresh }: GoalProps) {
  const had = data.goals.workouts ? data.goals.days : null;
  const tip = suggestedDays(a.days, data.average);
  return (
    <>
      <Title>{fresh ? 'Track your workouts?' : 'Tracking workouts in 2027?'}</Title>
      <Rise i={1}><Choice options={fresh ? YES_NOT_NOW : YES_NO} value={a.workouts} onPick={(workouts) => set({ workouts })} /></Rise>
      {a.workouts ? (
        <Rise i={2} style={{ marginTop: spacing.lg }}>
          <View style={styles.num}>
            <Pop k={a.days}><Big size={Math.round(148 * scale)}>{a.days}</Big></Pop>
            <Text style={styles.unit}>{`${days(a.days)}\na week`}</Text>
          </View>
          <DayMarks value={a.days} onChange={(n) => set({ days: n })} height={84 * scale} label="Workout days a week" />
          {data.average != null ? (
            <Fact action={tip ? { label: `Try ${tip}`, onPress: () => set({ days: tip }) } : null}>
              {had ? <>Your goal was <B>{had}</B>. </> : null}You averaged <B>{data.average}</B>.
            </Fact>
          ) : null}
        </Rise>
      ) : null}
    </>
  );
}

/** − 2,200 + : hold to run. */
function Stepper({ value, onChange, scale }: { value: number; onChange: (n: number) => void; scale: number }) {
  const now = useRef(value);
  now.current = value;
  const run = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (run.current) clearInterval(run.current); run.current = null; };
  useEffect(() => stop, []);
  const step = (by: number) => {
    const n = Math.max(1200, Math.min(5000, now.current + by));
    if (n === now.current) return stop();
    now.current = n;
    buzz.pick();
    onChange(n);
  };
  const button = (by: number, icon: string, label: string) => (
    <PressableScale
      style={styles.step}
      onPress={() => step(by)}
      onLongPress={() => { stop(); run.current = setInterval(() => step(by), 90); }}
      onPressOut={stop}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon source={icon} size={26} color={colors.textPrimary} />
    </PressableScale>
  );
  return (
    <View style={styles.stepper}>
      {button(-50, 'minus', 'Fewer calories')}
      <Big size={Math.round(86 * scale)}>{value.toLocaleString('en-US')}</Big>
      {button(50, 'plus', 'More calories')}
    </View>
  );
}

export function CaloriesScene({ data, a, set, scale, fresh, children }: GoalProps & { children?: React.ReactNode }) {
  return (
    <>
      <Title>{fresh ? 'Track your calories?' : 'Tracking calories in 2027?'}</Title>
      <Rise i={1}><Choice options={fresh ? YES_NOT_NOW : YES_NO} value={a.calories} onPick={(calories) => set({ calories })} /></Rise>
      {a.calories ? (
        <Rise key="on" i={1} style={{ marginTop: spacing.lg }}>
          <Stepper value={a.kcal} onChange={(kcal) => set({ kcal })} scale={scale} />
          <AppText variant="body" color="secondary" style={{ textAlign: 'center' }}>calories a day</AppText>
          <View style={styles.label}>
            <AppText variant="rowTitle" color="primary">Days a week you'll hit it</AppText>
            <AppText variant="rowTitle" color="primary">{a.calorieDays}</AppText>
          </View>
          <DayMarks value={a.calorieDays} onChange={(calorieDays) => set({ calorieDays })} height={60 * scale} label="Calorie days a week" />
          {children}
        </Rise>
      ) : (
        <Rise key="off" i={1}>
          <AppText variant="body" color="secondary" style={styles.note}>
            {fresh ? 'Leaving it off never costs you FP. You can turn it on any day from Goals.' : data.goals.calories || data.loggedCalories
              ? 'You can turn it back on any time from Goals.'
              : "You didn't track calories in 2026. Leaving it off never costs you FP. Turning it on ranks you up faster."}
          </AppText>
        </Rise>
      )}
    </>
  );
}

export function WeightScene({ data, a, set, scale, fresh }: GoalProps) {
  const none = !a.workouts && !a.calories && !a.weight;
  return (
    <>
      <Title>Working toward a weight?</Title>
      <Rise i={1}><Choice options={fresh ? YES_NOT_NOW : YES_NO} value={a.weight} onPick={(weight) => set({ weight })} /></Rise>
      {a.weight ? (
        <Rise key="on" i={1} style={{ marginTop: spacing.lg }}>
          <View style={styles.num}>
            <Pop k={a.weighIns}><Big size={Math.round(148 * scale)}>{a.weighIns}</Big></Pop>
            <Text style={styles.unit}>{`${a.weighIns === 1 ? 'weigh-in' : 'weigh-ins'}\na week`}</Text>
          </View>
          <DayMarks value={a.weighIns} onChange={(weighIns) => set({ weighIns })} height={84 * scale} label="Weigh-ins a week" />
          <Fact>
            {data.weightGoal
              ? <>Your goal weight and date stay as they are.</>
              : fresh ? "You'll pick the goal weight next." : "You'll pick the goal weight and date once you're locked in."}
          </Fact>
        </Rise>
      ) : (
        <Rise key="off" i={1}>
          <AppText variant="body" color="secondary" style={styles.note}>
            {none ? 'Pick at least one thing to track. Go back and turn on workouts, or say yes here.' : 'You can add one any day from Goals.'}
          </AppText>
        </Rise>
      )}
    </>
  );
}

// ── Notifications ───────────────────────────────────────────────────────────

type NotifProps = { n: NotifAnswers; set: (n: NotifAnswers) => void; scale: number };
export const levelOf = (n: NotifAnswers): NotifLevel => n.settings.level ?? 'standard';
export const hourOf = (n: NotifAnswers) => Number(n.settings.reminderTime.split(':')[0]) || 0;

/** A day of pushes at this level, in the words the server sends. */
function sampleDay(n: NotifAnswers, names: string[]): Array<[string, string]> {
  const at = (time: string, k: number): [string, string] => [clockShort(time), reminderBodyFor(n.tone, Number(time.split(':')[0]), k)];
  const [a, b = a] = names;
  const cheer: [string, string] = ['12:40 PM', `${a ?? 'A teammate'} cheered your workout`];
  const level = levelOf(n);
  if (level === 'quiet') return [cheer];
  const morning: Array<[string, string]> = a ? [['8 AM', `${a} owned yesterday. Your move.`]] : [];
  if (level === 'allin') {
    return [
      ...morning, at('09:00', 0),
      ...(a ? [['11:15 AM', `${a} just trained`] as [string, string]] : []),
      at('12:00', 1),
      ...(b ? [['5:20 PM', `${b} just trained`] as [string, string]] : []),
      at('21:00', 0),
    ];
  }
  return [...morning, cheer, at(n.settings.reminderTime, 0)];
}

export function FrequencyScene({ n, set, names }: NotifProps & { names: string[] }) {
  const level = levelOf(n);
  const info = NOTIF_LEVELS.find((l) => l.value === level);
  return (
    <>
      <Title>Notification frequency</Title>
      <Rise i={1}>
        <Choice
          options={NOTIF_LEVELS.map((l) => [l.value as NotifLevel, l.label] as const)}
          value={info ? level : null}
          onPick={(v) => set({ ...n, settings: { ...n.settings, level: v } })}
        />
      </Rise>
      {info ? (
        <Rise i={2} style={{ marginTop: spacing.lg, gap: spacing.sm }}>
          <View style={styles.dayHead}>
            <Text style={styles.dayCount}>{info.count}</Text>
            <AppText variant="cardLabel" color="secondary">A day would look like this</AppText>
          </View>
          {sampleDay(n, names).map(([time, text], i) => <PushRow key={`${level}${i}`} i={i} time={time} text={text} />)}
        </Rise>
      ) : (
        <Rise i={2}>
          <AppText variant="body" color="secondary" style={styles.note}>You picked your own mix in Settings. Keep it, or choose one of these instead.</AppText>
        </Rise>
      )}
    </>
  );
}

export function WhenScene({ n, set, scale, usual }: NotifProps & { usual: number | null }) {
  const time = n.settings.reminderTime;
  const { time: clock, half } = clockParts(time);
  const pick = (h: number) => set({ ...n, settings: { ...n.settings, reminderTime: `${String(h).padStart(2, '0')}:00` } });
  const later = usual == null ? null : Math.min(21, Math.max(FIRST_HOUR, usual + 1));
  return (
    <>
      <Title sub="Only if you haven't logged that day.">When should we remind you?</Title>
      <Rise i={1} style={styles.clock}>
        <Big size={Math.round(118 * scale)}>{clock}</Big>
        <Big size={36} style={{ marginBottom: 14 * scale }}>{half}</Big>
      </Rise>
      <Rise i={2} style={{ marginTop: spacing.md }}>
        <HourBars hour={hourOf(n)} usual={usual} onChange={pick} valueText={clockShort(time)} />
      </Rise>
      {usual != null && later != null ? (
        <Rise i={3}>
          <Fact action={later !== hourOf(n) ? { label: clockShort(`${later}:00`), onPress: () => pick(later) } : null}>
            You usually log around <B>{clockShort(`${usual}:00`)}</B>. An hour later is a good backstop.
          </Fact>
        </Rise>
      ) : null}
    </>
  );
}

export function VoiceScene({ n, set, hasGroup }: NotifProps & { hasGroup: boolean }) {
  const quiet = levelOf(n) === 'quiet';
  const compact = useCompact();
  const nudges = <Choice options={[[true, 'Yes'], [false, 'No']] as const} value={n.nudges} onPick={(v) => set({ ...n, nudges: v })} height={52} />;
  if (quiet) {
    return (
      <>
        <Title sub="You'll get no reminders from us on Quiet. A nudge is a teammate asking where you are.">Can teammates nudge you?</Title>
        <Rise i={1}>{nudges}</Rise>
      </>
    );
  }
  const hour = levelOf(n) === 'allin' ? 9 : hourOf(n);
  const pick = (tone: ReminderStyle) => { if (tone !== n.tone) { buzz.pick(); set({ ...n, tone }); } };
  return (
    <>
      <Title>How should it sound?</Title>
      <Rise i={1} style={{ gap: compact ? spacing.sm : spacing.md, marginTop: compact ? spacing.md : spacing.lg }}>
        {REMINDER_STYLES.map((s) => {
          const on = s.value === n.tone;
          return (
            <PressableScale key={s.value} onPress={() => pick(s.value)} style={[styles.tone, compact && { padding: spacing.md }, on && styles.toneOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Text style={[styles.toneName, compact && { marginBottom: 6 }]}>{s.label}</Text>
              <PushRow dark text={s.value === 'friendly' ? reminderBodyFor('friendly', hour, 0) : s.sample} />
            </PressableScale>
          );
        })}
      </Rise>
      {hasGroup ? (
        <Rise i={2} style={[styles.second, compact && { marginTop: spacing.md, paddingTop: spacing.md }]}>
          <AppText variant="rowTitle" color="primary">Can teammates nudge you too?</AppText>
          {nudges}
        </Rise>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  sub: { marginTop: 10 },
  note: { marginTop: 20 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 18, paddingTop: 15, borderTopWidth: 1, borderTopColor: colors.divider },
  try: { height: 44, paddingHorizontal: 15, borderRadius: radius.button, borderWidth: 1, borderColor: colors.textMuted, justifyContent: 'center' },
  tryText: { ...typography.button, color: colors.textPrimary },
  ruleHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 9 },
  ruleName: { ...typography.cardTitle, color: colors.textPrimary },
  ruleGain: { ...typography.cardTitle, color: colors.primary },
  ruleTrack: { height: 20, borderRadius: 3, backgroundColor: colors.surface, overflow: 'hidden', flexDirection: 'row' },
  num: { flexDirection: 'row', alignItems: 'flex-end', gap: 14 },
  unit: { ...typography.cardTitle, color: colors.textSecondary, marginBottom: 20 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { width: 52, height: 52, borderRadius: radius.button, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderCard, alignItems: 'center', justifyContent: 'center' },
  label: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18, marginBottom: 10 },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  dayCount: { ...typography.cardTitle, color: colors.textPrimary },
  clock: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, marginTop: spacing.lg },
  tone: { borderRadius: radius.card, padding: spacing.lg, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.surface },
  toneOn: { borderColor: colors.primary, backgroundColor: colors.surfaceHero },
  toneName: { ...typography.cardTitle, color: colors.textPrimary, marginBottom: 11 },
  second: { marginTop: 24, paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.divider },
});
