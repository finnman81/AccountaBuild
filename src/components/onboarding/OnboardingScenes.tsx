import React, { useEffect } from 'react';
import { Image, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { Icon } from 'react-native-paper';

import { Title } from '../newyear/QuestionScenes';
import { Big, buzz, EASE, MARK_OFF, Rise, useCompact } from '../newyear/parts';
import MetalRankCard from '../rank/MetalRankCard';
import AppText from '../ui/AppText';
import PressableScale from '../ui/PressableScale';
import Text from '../ui/Text';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { STARTING_DIVISION, STARTING_TIER } from '../../mmr/constants';
import type { Tier } from '../../mmr/types';
import type { Invite } from '../../services/inviteLinks';
import { colors, radius, spacing, tierColors } from '../../theme';
import { display } from '../../theme/fonts';
import { typography } from '../../theme/typography';
import { INTENTS, type Intent } from '../../viewmodels/onboarding';

// ── Hello ───────────────────────────────────────────────────────────────────

const PEOPLE = 5;
const LAGS = 3; // this one stops on Wednesday
const STOPS = 3;
const DAY_MS = 150;
const PAUSE = 1000; // everyone else is done; the row waits
const startOf = (row: number, day: number) => 500 + day * DAY_MS + row * 35 + (row === LAGS && day >= STOPS ? PAUSE : 0);

function Mark({ row, day, height }: { row: number; day: number; height: number }) {
  const reduce = useReduceMotion();
  const caught = row === LAGS && day >= STOPS;
  const v = useSharedValue(reduce ? 1 : 0);
  useEffect(() => { v.value = reduce ? 1 : withDelay(startOf(row, day), withTiming(1, { duration: 260, easing: EASE })); }, [row, day, reduce, v]);
  const tint = caught ? colors.rankGold : colors.primary;
  const anim = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(v.value, [0, 1], [MARK_OFF, tint]) }));
  return <Animated.View style={[styles.mark, { height }, anim]} />;
}

/** Five people, one week. One of them stops, and the rest bring them back. */
export function HelloScene({ invitedTo, scale }: { invitedTo: string | null; scale: number }) {
  useEffect(() => {
    const ts = [0, 1, 2, 3, 4, 5, 6].map((d) => setTimeout(buzz.pick, startOf(0, d)));
    ts.push(setTimeout(buzz.medium, startOf(LAGS, STOPS)), setTimeout(buzz.done, startOf(LAGS, 6) + 200));
    return () => ts.forEach(clearTimeout);
  }, []);
  const height = Math.round(44 * scale);
  return (
    <>
      <Rise>
        <Big size={Math.round(78 * scale)}>{'Nobody left behind.'}</Big>
        <AppText variant="body" color="secondary" style={{ marginTop: 12 }}>
          {invitedTo ? `${invitedTo} is waiting for you. Set your goals and you're in.` : 'Set your goals. Bring your people. Everyone sees who showed up.'}
        </AppText>
      </Rise>
      <Rise i={1} style={{ marginTop: 34 * scale, gap: 9 }}>
        <View accessible accessibilityLabel="Five people training through one week. One falls behind, then catches up." style={{ gap: 9 }}>
          {Array.from({ length: PEOPLE }, (_, r) => (
            <View key={r} style={styles.week}>{Array.from({ length: 7 }, (_x, d) => <Mark key={d} row={r} day={d} height={height} />)}</View>
          ))}
        </View>
        <View style={styles.week}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <AppText key={i} variant="cardLabel" color="secondary" style={styles.dayName}>{d}</AppText>)}
        </View>
      </Rise>
    </>
  );
}

// ── What are you training for ───────────────────────────────────────────────

export function IntentScene({ value, onPick }: { value: Intent | null; onPick: (i: Intent) => void }) {
  const compact = useCompact();
  return (
    <>
      <Title sub="This sets your starting goals. You can change every one.">What are you training for?</Title>
      <View style={{ marginTop: spacing.xl, gap: 10 }} accessibilityRole="radiogroup">
        {INTENTS.map((o, i) => {
          const on = o.key === value;
          return (
            <Rise key={o.key} i={i + 1}>
              <PressableScale onPress={() => { buzz.tap(); onPick(o.key); }} style={[styles.intent, compact && { height: 66 }, on && styles.intentOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                <Big size={30} style={on ? { color: colors.onPrimary } : undefined}>{o.title}</Big>
              </PressableScale>
            </Rise>
          );
        })}
      </View>
    </>
  );
}

// ── Ranks ───────────────────────────────────────────────────────────────────

const TIERS = Object.keys(tierColors) as Tier[];

export function RanksScene({ width }: { width: number }) {
  const compact = useCompact();
  const here = TIERS.indexOf(STARTING_TIER);
  return (
    <>
      <Title onWash sub="Hit your weekly goals to earn Fitness Points (FP) and move up. Miss a week and you slip.">{`You start at ${STARTING_TIER}`}</Title>
      <Rise i={1} style={{ marginTop: compact ? 14 : 26, alignSelf: 'center' }}>
        <MetalRankCard tier={STARTING_TIER} division={STARTING_DIVISION} width={width} left="Where you start" />
      </Rise>
      <Rise i={2} style={{ marginTop: compact ? 14 : 26 }}>
        <View style={styles.ladder} accessible accessibilityLabel={`Eight ranks, from ${TIERS[0]} to ${TIERS[TIERS.length - 1]}. You start at ${STARTING_TIER}.`}>
          {TIERS.map((t, i) => <View key={t} style={[styles.rung, { height: (compact ? 10 : 14) + i * (compact ? 3 : 5), backgroundColor: tierColors[t].start, opacity: i === here ? 1 : 0.4 }]} />)}
        </View>
        <View style={styles.ends}>
          <AppText variant="cardLabel" color="secondary">{TIERS[0]}</AppText>
          <AppText variant="cardLabel" color="secondary">{TIERS[TIERS.length - 1]}</AppText>
        </View>
      </Rise>
    </>
  );
}

// ── Group ───────────────────────────────────────────────────────────────────

function Share({ name, pct, on, delay }: { name: string; pct: number; on?: boolean; delay: number }) {
  const v = useSharedValue(0);
  useEffect(() => { v.value = withDelay(delay, withTiming(1, { duration: 800, easing: EASE })); }, [v, delay]);
  const anim = useAnimatedStyle(() => ({ width: `${pct * v.value}%` }));
  return (
    <View accessible accessibilityLabel={`${name}: ${pct}%`}>
      <View style={styles.shareHead}>
        <AppText variant="rowTitle" color={on ? 'primary' : 'secondary'} style={{ flex: 1 }}>{name}</AppText>
        <Big size={on ? 54 : 34} style={on ? undefined : { color: colors.textSecondary }}>{`${pct}%`}</Big>
      </View>
      <View style={styles.track}><Animated.View style={[{ height: '100%', backgroundColor: on ? colors.primary : MARK_OFF }, anim]} /></View>
    </View>
  );
}

export function WhyGroupScene() {
  return (
    <>
      <Title sub="People who reached their goals, or got at least halfway:">{"Motivation fades. Accountability doesn't."}</Title>
      <Rise i={1} style={{ marginTop: spacing.xl, gap: 26 }}>
        <Share name="Told a friend how it went, every week" pct={76} on delay={300} />
        <Share name="Kept it in their head" pct={43} delay={500} />
      </Rise>
      <Rise i={2} style={{ marginTop: spacing.lg }}>
        <AppText variant="rowSubtitle" color="secondary">Dr. Gail Matthews, Dominican University of California</AppText>
      </Rise>
    </>
  );
}

/** The group a friend asked them into: who, how many, and the faces. */
export function FriendScene({ invite }: { invite: Invite }) {
  const compact = useCompact();
  const { width } = useWindowDimensions();
  const { by, name, faces, count } = invite;
  const more = count - faces.length;
  const face = Math.min(compact ? 84 : 104, Math.floor((Math.min(width, 520) - 48 - 32) / 3));
  return (
    <>
      <Title sub={by ? `${by} is saving you a spot.` : 'Someone is saving you a spot.'}>{by ? `${by} wants you in ${name}` : `You're invited to ${name}`}</Title>
      {faces.length ? (
        <Rise i={1} style={[styles.faces, compact && { marginTop: spacing.md }]}>
          {faces.map((f, i) => (
            <View key={i} style={{ width: face, alignItems: 'center', gap: 7 }}>
              <View style={[styles.face, { width: face, height: face }, !!by && i === 0 && styles.faceBy]}>
                {f.photoURL ? <Image source={{ uri: f.photoURL }} style={{ width: '100%', height: '100%' }} /> : <Big size={Math.round(face * 0.42)}>{f.name.slice(0, 1).toUpperCase()}</Big>}
              </View>
              <AppText variant="cardLabel" color={by && i === 0 ? 'primary' : 'secondary'} numberOfLines={1}>{f.name}</AppText>
            </View>
          ))}
          {more > 0 ? (
            <View style={{ width: face, alignItems: 'center', gap: 7 }}>
              <View style={[styles.face, { width: face, height: face }]}><Big size={Math.round(face * 0.36)}>{`+${more}`}</Big></View>
              <AppText variant="cardLabel" color="secondary">more</AppText>
            </View>
          ) : null}
        </Rise>
      ) : null}
      <Rise i={2} style={styles.terms}>
        <AppText variant="rowTitle" color="primary">{"You'll see each other's logs"}</AppText>
        <AppText variant="body" color="secondary">{"That's how it works. You join once your goals are set."}</AppText>
      </Rise>
    </>
  );
}

/** One big line to type into: a code, or a name. */
export function EntryScene({ title, sub, error, onPaste, ...input }: { title: string; sub: string; error: string | null; /** Shows a Paste button. */ onPaste?: () => void } & React.ComponentProps<typeof TextInput>) {
  return (
    <>
      <Title sub={sub}>{title}</Title>
      <Rise i={1} style={{ marginTop: spacing.xl }}>
        <TextInput
          {...input}
          autoFocus
          autoCorrect={false}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          style={[styles.entry, !!error && { borderBottomColor: colors.danger }]}
        />
        {error ? <AppText variant="body" color="danger" style={{ marginTop: spacing.md }}>{error}</AppText> : null}
        {onPaste ? (
          <PressableScale style={[styles.connect, { alignSelf: 'flex-start', marginTop: spacing.lg }]} onPress={() => { buzz.tap(); onPaste(); }} accessibilityRole="button">
            <Text style={styles.connectText}>Paste my invite</Text>
          </PressableScale>
        ) : null}
      </Rise>
    </>
  );
}

// ── The first log ───────────────────────────────────────────────────────────

export function HealthRow({ name, state, onPress }: { name: string; state: 'off' | 'busy' | 'on' | 'failed'; onPress: () => void }) {
  return (
    <View style={styles.health}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="rowTitle" color="primary">{state === 'on' ? `${name} is connected` : `Connect ${name}`}</AppText>
        <AppText variant="body" color="secondary">{state === 'failed' ? "That didn't connect. You can try again from Settings." : 'Your workouts log themselves.'}</AppText>
      </View>
      {state === 'on' ? <Icon source="check" size={26} color={colors.success} /> : (
        <PressableScale style={styles.connect} disabled={state === 'busy'} onPress={() => { buzz.tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`Connect ${name}`}>
          <Text style={styles.connectText}>{state === 'busy' ? 'Wait' : 'Connect'}</Text>
        </PressableScale>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  week: { flexDirection: 'row', gap: 6 },
  mark: { flex: 1, borderRadius: 3 },
  dayName: { flex: 1, textAlign: 'center' },
  intent: { height: 82, borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderCard, justifyContent: 'center', paddingHorizontal: spacing.lg },
  intentOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  ladder: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  rung: { flex: 1, borderRadius: 3 },
  ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm },
  faces: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 16, rowGap: 18, marginTop: spacing.xl },
  face: { borderRadius: radius.pill, backgroundColor: colors.surface2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  faceBy: { borderWidth: 3, borderColor: colors.primary },
  terms: { marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider, gap: 2 },
  shareHead: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md, marginBottom: 9 },
  track: { height: 20, borderRadius: 3, backgroundColor: colors.surface, overflow: 'hidden' },
  entry: { ...typography.displayTitle, fontFamily: display.extrabold, color: colors.textPrimary, height: 68, paddingVertical: 0, borderBottomWidth: 2, borderBottomColor: colors.textMuted },
  health: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.divider, paddingVertical: spacing.md },
  connect: { height: 44, paddingHorizontal: 15, borderRadius: radius.button, borderWidth: 1, borderColor: colors.textMuted, justifyContent: 'center' },
  connectText: { ...typography.button, color: colors.textPrimary },
});
