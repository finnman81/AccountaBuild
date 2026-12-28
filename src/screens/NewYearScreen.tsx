import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from 'react-native-paper';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { HoldButton, useLockHold } from '../components/newyear/LockDial';
import { DoneScene, LockScene, type Term } from '../components/newyear/LockScenes';
import { Big, buzz, Pop, Rise } from '../components/newyear/parts';
import { CaloriesScene, FrequencyScene, levelOf, RuleScene, Title, VoiceScene, WeightScene, WhenScene, WorkoutsScene } from '../components/newyear/QuestionScenes';
import PromiseScene from '../components/newyear/PromiseScene';
import RankFlip from '../components/newyear/RankFlip';
import WelcomeScene from '../components/newyear/WelcomeScene';
import MetalRankCard from '../components/rank/MetalRankCard';
import RankWash from '../components/rank/RankWash';
import InviteSeats, { useInviteSeats } from '../components/social/InviteSeats';
import AppText from '../components/ui/AppText';
import PrimaryButton from '../components/ui/PrimaryButton';
import { releaseNewYear } from '../hooks/useNewYear';
import { useJanuarySeats } from '../hooks/useJanuarySeats';
import { DEFAULT_TZ, yyyyMmDdInTz } from '../mmr/time';
import type { RootStackParamList } from '../navigation/types';
import { sendGroupMessage } from '../services/chat';
import { finishNewYear, loadNewYear, type NewYearData, type NotifAnswers } from '../services/newYear';
import { inviteCodeOf } from '../services/groups';
import { INVITE_SEATS, textInvite } from '../services/invites';
import { requestNotificationPermissions } from '../services/notifications';
import { AuthContext } from '../store/AuthContext';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { colors, radius, spacing, tierColors } from '../theme';
import type { Tier } from '../mmr/types';
import { clockShort, goalsChanged, NEW_YEAR, sameRank, type NewYearAnswers } from '../viewmodels/newYear';

type Scene = 'welcome' | 'season' | 'rule' | 'workouts' | 'calories' | 'weight' | 'frequency' | 'when' | 'voice' | 'invite' | 'promise' | 'lock' | 'done';
const SECTION: Record<Scene, number> = { welcome: 0, season: 0, rule: 0, workouts: 1, calories: 1, weight: 1, frequency: 2, when: 2, voice: 2, invite: 3, promise: 3, lock: 3, done: 3 };
const SAVE_TIMEOUT_MS = 12_000;

function Wash({ tier, on }: { tier: Tier; on: boolean }) {
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => { v.value = withTiming(on ? 1 : 0, { duration: 900 }); }, [on, v]);
  const anim = useAnimatedStyle(() => ({ opacity: v.value }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, anim]}><RankWash tier={tier} height="62%" /></Animated.View>;
}

const TIERS = Object.keys(tierColors) as Tier[];

/** Preview only: replay the lock in any rank's color. */
function RankPicker({ value, onPick, disabled }: { value?: Tier | null; onPick: (t: Tier) => void; disabled: boolean }) {
  return (
    <View style={{ opacity: disabled ? 0.4 : 1 }}>
      <AppText variant="rowSubtitle" color="secondary" style={{ textAlign: 'center' }}>{`Preview: ${value ?? 'no rank'}. Tap a rank to try it.`}</AppText>
      <View style={styles.ranks}>
        {TIERS.map((t) => (
          <Pressable key={t} disabled={disabled} onPress={() => onPick(t)} style={styles.rank} accessibilityRole="button" accessibilityLabel={t} accessibilityState={{ selected: t === value }}>
            <View style={[styles.swatch, { backgroundColor: tierColors[t].start }, t === value && styles.swatchOn]} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Segment({ p }: { p: number }) {
  const v = useSharedValue(0);
  useEffect(() => { v.value = withTiming(p, { duration: 450 }); }, [p, v]);
  const anim = useAnimatedStyle(() => ({ width: `${v.value * 100}%` }));
  return <View style={styles.seg}><Animated.View style={[styles.segFill, anim]} /></View>;
}

/**
 * January 4: welcome back, the new season, this year's goals and
 * notifications, then hold to lock in January. Answers are kept here and
 * written once, at the end. `preview` writes and sends nothing.
 */
export default function NewYearScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'NewYear'>) {
  const { version, preview = false } = route.params;
  const full = version === 'full';
  const { user } = useContext(AuthContext);
  const uid = user?.uid ?? '';
  const { groups, groupsLoaded, activeGroupId } = useActiveGroup();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const inner = Math.min(width, 520) - 48;
  const scale = Math.max(0.68, Math.min(1, height / 844));
  const dial = Math.min(300, Math.round(height * 0.34), inner);

  const [data, setData] = useState<NewYearData | null>(null);
  const [failed, setFailed] = useState(false);
  const [goals, setGoals] = useState<NewYearAnswers | null>(null);
  const [notifs, setNotifs] = useState<NotifAnswers | null>(null);
  const [scene, setScene] = useState<Scene>('welcome');
  const [turned, setTurned] = useState(false);
  const [editing, setEditing] = useState(false);
  const [tryTier, setTryTier] = useState<Tier | null>(null); // preview only: see the lock in any rank
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState<'no' | 'busy' | 'yes'>('no');
  const notifsSeen = useRef(false);
  const { seats, me, inLockdown } = useJanuarySeats(activeGroupId, uid);

  // The invite step: full version, in a group, seats still open when they get there.
  const group = groups.find((g) => g.groupId === activeGroupId);
  const code = inviteCodeOf(group);
  const invites = useInviteSeats(uid, activeGroupId);
  const inviteSeen = useRef(false);
  const [notSent, setNotSent] = useState(false); // preview only
  const canInvite = !!code && !!activeGroupId && (preview || inviteSeen.current || invites.filled < INVITE_SEATS);
  const spots = INVITE_SEATS - invites.filled;
  const invite = () => {
    if (!code || !activeGroupId) return;
    buzz.tap();
    if (preview) return setNotSent(true);
    void textInvite({ uid, groupId: activeGroupId, groupName: group?.name, code }).then((ok) => { if (ok) buzz.done(); });
  };

  const groupKey = groups.map((g) => g.groupId).sort().join(',');
  const load = useCallback(() => {
    if (!uid || !groupsLoaded) return;
    setFailed(false);
    const slow = new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 15_000));
    Promise.race([loadNewYear(uid, groupKey ? groupKey.split(',') : []), slow])
      .then((d) => {
        setData((was) => was ?? d);
        setGoals((was) => was ?? d.goals);
        setNotifs((was) => was ?? { ...d.notifs, settings: { ...d.notifs.settings, level: d.notifs.settings.level ?? 'standard' } });
      })
      .catch(() => setFailed(true));
  }, [uid, groupKey, groupsLoaded]);
  useEffect(load, [load]);

  const scenes = useMemo<Scene[]>(() => {
    const ranked = !!data?.finish && !!data?.start;
    const intro: Scene[] = ['welcome', ...(ranked ? (['season'] as const) : []), 'rule'];
    if (!full) return [...intro, 'promise', 'lock', 'done'];
    const std = notifs ? levelOf(notifs) === 'standard' : true;
    const quietAlone = !!notifs && levelOf(notifs) === 'quiet' && !groups.length;
    return [...intro, 'workouts', 'calories', 'weight', 'frequency', ...(std ? (['when'] as const) : []), ...(quietAlone ? [] : (['voice'] as const)), ...(canInvite ? (['invite'] as const) : []), 'promise', 'lock', 'done'];
  }, [data, full, notifs, groups.length, canInvite]);
  const at = scenes.indexOf(scene);

  const go = useCallback((s: Scene) => {
    if (s === 'frequency') notifsSeen.current = true;
    if (s === 'invite') inviteSeen.current = true;
    if (s === 'lock') setEditing(false);
    setScene(s);
  }, []);
  const next = () => {
    buzz.tap();
    // Editing one answer from the lock screen comes straight back to it.
    if (editing && !(scene === 'frequency' && scenes.includes('when'))) return go('lock');
    go(scenes[at + 1] ?? 'lock');
  };
  const back = useCallback(() => {
    if (at <= 0 || scene === 'done') return;
    buzz.tap();
    go(editing ? 'lock' : scenes[at - 1]!);
  }, [at, scene, scenes, editing, go]);

  const leave = useCallback(() => {
    if (preview) return navigation.goBack();
    releaseNewYear();
    // "You'll pick the goal weight and date once you're locked in."
    if (scene === 'done' && goals?.weight && data && !data.weightGoal) navigation.replace('WeightGoal');
    else navigation.goBack();
    if (notifs && levelOf(notifs) !== 'quiet') void requestNotificationPermissions().catch(() => {});
  }, [data, goals, navigation, notifs, preview, scene]);

  const save = useCallback(async (locked: boolean) => {
    if (preview || !data || !goals || !notifs) return;
    const slow = new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), SAVE_TIMEOUT_MS));
    await Promise.race([
      finishNewYear({ uid, groupIds: groupKey ? groupKey.split(',') : [], data, goals, notifs, notifsAnswered: notifsSeen.current, locked }),
      slow,
    ]);
  }, [preview, data, goals, notifs, uid, groupKey]);
  const cantSave = () => Alert.alert("That didn't save", 'Check your connection and try again.');

  const reopen = useRef<() => void>(() => {});
  const onLocked = useCallback(() => {
    Promise.all([save(true), new Promise((r) => setTimeout(r, 1150))])
      .then(() => setScene('done'))
      .catch(() => { cantSave(); reopen.current(); });
  }, [save]);
  const hold = useLockHold(onLocked);
  reopen.current = hold.reopen;

  const lockTier = tryTier ?? data?.start?.tier;
  const tryRank = (t: Tier) => {
    buzz.pick();
    setTryTier(t);
    hold.reopen();
    go('lock');
  };

  const notNow = () => {
    if (hold.locked || saving) return;
    setSaving(true);
    save(false).then(leave).catch(cantSave).finally(() => setSaving(false));
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (scene === 'done') leave();
      else if (!hold.locked) back();
      return true;
    });
    return () => sub.remove();
  }, [scene, leave, back, hold.locked]);

  const lockedIn = seats.filter((s) => s.locked).length + 1;
  const remind = () => {
    if (!activeGroupId || sent !== 'no') return;
    buzz.tap();
    if (preview) return setSent('yes');
    setSent('busy');
    sendGroupMessage({ groupId: activeGroupId, uid, text: `I'm locked in for January. ${lockedIn} of ${seats.length + 1} of us so far. Who's next?` })
      .then(() => { setSent('yes'); buzz.done(); })
      .catch(() => { setSent('no'); cantSave(); });
  };

  if (failed && !data) {
    return (
      <View style={[styles.container, styles.center]}>
        <AppText variant="cardTitle" color="primary">That didn't load</AppText>
        <AppText variant="body" color="secondary" style={{ textAlign: 'center' }}>Check your connection and try again.</AppText>
        <PrimaryButton onPress={load} style={{ alignSelf: 'stretch' }}>Try again</PrimaryButton>
        <PrimaryButton secondary mode="outlined" onPress={leave} style={{ alignSelf: 'stretch' }}>Go to Today</PrimaryButton>
      </View>
    );
  }

  const set = (p: Partial<NewYearAnswers>) => setGoals((g) => (g ? { ...g, ...p } : g));
  const was = data?.goals;
  const drop = !!data?.finish && !!data.start && !sameRank(data.finish, data.start);
  const today = yyyyMmDdInTz(new Date(), DEFAULT_TZ);
  const shownDay = today < NEW_YEAR.fromYmd ? NEW_YEAR.fromYmd : today; // an early preview plays as Jan 4

  let body: React.ReactNode = null;
  let cta = 'Next';
  let blocked = !data;
  if (scene === 'welcome') {
    body = <WelcomeScene year={data ? (full ? data.year : null) : undefined} today={shownDay} width={inner} scale={scale} />;
    cta = "Let's go";
  } else if (data && goals && notifs && was) {
    const q = { data, a: goals, set, scale };
    const nq = { n: notifs, set: setNotifs, scale };
    switch (scene) {
      case 'season': {
        const w = Math.min(316, Math.round(height * 0.38), inner);
        body = (
          <>
            <Title onWash sub={drop ? 'Everyone at Silver or higher starts one rank down. Your daily streak stays.' : 'Silver and higher start one rank down. You keep yours, and your daily streak stays.'}>New season</Title>
            <Rise i={1} style={{ marginTop: 22 }}>
              {drop
                ? <RankFlip finish={data.finish!} start={data.start!} width={w} turned={turned} onTurn={setTurned} />
                : <View style={{ alignSelf: 'center' }}><MetalRankCard {...data.start!} width={w} label={String(NEW_YEAR.year)} left="Where you start" /></View>}
            </Rise>
          </>
        );
        cta = drop ? 'Earn it back' : 'Move up';
        break;
      }
      case 'rule': body = <RuleScene days={was.workouts ? was.days : null} />; cta = full ? 'Set my goals' : 'Next'; break;
      case 'workouts':
        body = <WorkoutsScene {...q} />;
        cta = !goals.workouts ? 'Next' : was.workouts && goals.days === was.days ? `Keep ${goals.days} a week` : `Set ${goals.days} a week`;
        break;
      case 'calories':
        body = <CaloriesScene {...q} />;
        cta = goals.calories
          ? !was.calories ? 'Add calories' : goals.kcal === was.kcal && goals.calorieDays === was.calorieDays ? 'Keep it' : 'Set calories'
          : was.calories ? 'Turn it off' : 'Keep it off';
        break;
      case 'weight': {
        const none = !goals.workouts && !goals.calories && !goals.weight;
        body = <WeightScene {...q} />;
        cta = none ? 'Track at least one'
          : goals.weight ? (!was.weight ? 'Add weight' : goals.weighIns === was.weighIns ? 'Keep it' : 'Set weigh-ins')
          : was.weight ? 'Turn it off' : 'Keep it off';
        blocked = none;
        break;
      }
      case 'frequency': {
        const l = levelOf(notifs);
        body = <FrequencyScene {...nq} names={seats.map((s) => s.name).filter((x) => x !== 'Teammate')} />;
        cta = l === 'quiet' ? 'Go quiet' : l === 'allin' ? 'Go all in' : l === 'custom' ? 'Keep my mix' : 'Keep standard';
        if (l !== data.notifs.settings.level && l === 'standard' && data.notifs.settings.level) cta = 'Go standard';
        else if (l === data.notifs.settings.level && l !== 'custom') cta = `Keep ${l === 'allin' ? 'all in' : l}`;
        break;
      }
      case 'when':
        body = <WhenScene {...nq} usual={data.usualHour} />;
        cta = `${notifs.settings.reminderTime === data.notifs.settings.reminderTime ? 'Keep' : 'Set'} ${clockShort(notifs.settings.reminderTime)}`;
        break;
      case 'voice': body = <VoiceScene {...nq} hasGroup={groups.length > 0} />; break;
      case 'invite':
        body = (
          <>
            <Title sub="It's harder to quit when someone would notice.">Who's doing 2027 with you?</Title>
            <Rise i={1} style={[styles.spots, height < 740 && { marginTop: spacing.xs }]}>
              <Pop k={spots}><Big size={Math.round((height < 740 ? 112 : 148) * scale)}>{spots}</Big></Pop>
              <View style={{ flex: 1, marginBottom: 16 * scale }}>
                <Big size={30} numberOfLines={2} style={{ color: colors.textSecondary }}>{`${spots === 1 ? 'spot' : 'spots'} left in ${group?.name ?? 'your group'}`}</Big>
              </View>
            </Rise>
            <Rise i={2} style={{ marginTop: spacing.lg }}>
              <InviteSeats uid={uid} groupId={activeGroupId!} groupName={group?.name} code={code!} filled={invites.filled} joined={invites.joined} onEmpty={invite} />
            </Rise>
            <Rise i={3} style={[styles.reward, height < 740 && { marginTop: spacing.md }]}>
              <AppText variant="rowTitle" color="primary">A streak freeze for you both</AppText>
              <AppText variant="body" color="secondary">You each get one when someone new joins from your invite.</AppText>
            </Rise>
          </>
        );
        break;
      case 'promise':
        body = <PromiseScene goals={goals} hasGroup={seats.length > 0} />;
        cta = "I'm ready";
        break;
      case 'lock': {
        const l = levelOf(notifs);
        const edit = (s: Scene) => (full ? () => { buzz.tap(); go(s); setEditing(true); } : undefined);
        const terms: Term[] = [
          ...(goals.workouts ? [{ name: 'Workouts', value: `${goals.days} a week`, onPress: edit('workouts') }] : []),
          ...(goals.calories ? [{ name: 'Calories', value: `${goals.kcal.toLocaleString('en-US')}, ${goals.calorieDays} ${goals.calorieDays === 1 ? 'day' : 'days'}`, onPress: edit('calories') }] : []),
          ...(goals.weight ? [{ name: 'Weigh-ins', value: `${goals.weighIns} a week`, onPress: edit('weight') }] : []),
          { name: 'Reminders', value: l === 'standard' ? clockShort(notifs.settings.reminderTime) : l === 'quiet' ? 'Quiet' : l === 'allin' ? 'All in' : 'Your mix', onPress: edit('frequency') },
        ];
        body = <LockScene hold={hold} tier={lockTier} terms={terms} size={dial} sub={full && goalsChanged(was, goals) ? 'Four weeks of the goals you just set.' : 'Four weeks of the goals you picked.'} />;
        break;
      }
      case 'done':
        body = <DoneScene tier={lockTier} seats={seats} inLockdown={inLockdown} me={me} size={dial} />;
        break;
    }
  }

  const sections = [...new Set(scenes.map((s) => SECTION[s]))];
  const progress = sections.map((k) => {
    const mine = scenes.map((s, i) => [s, i] as const).filter(([s]) => SECTION[s] === k);
    return mine.filter(([, i]) => i <= at).length / mine.length;
  });
  const showBack = at > 0 && scene !== 'done' && !hold.locked;
  const showSkip = scene !== 'done' && scene !== 'promise' && !hold.locked && !!data;
  const canRemind = seats.some((s) => !s.locked);

  return (
    <View
      style={[
        styles.container,
        { paddingTop: Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0) + 6, paddingBottom: Math.max(insets.bottom, initialWindowMetrics?.insets.bottom ?? 0) + 14 },
      ]}
    >
      {data?.finish && data.start ? (
        <>
          <Wash tier={data.finish.tier} on={scene === 'season' && drop && !turned} />
          <Wash tier={scene === 'season' || !lockTier ? data.start.tier : lockTier} on={(scene === 'season' && (!drop || turned)) || (scene === 'lock' && hold.locked) || scene === 'done'} />
        </>
      ) : null}
      <View style={styles.top}>
        <Pressable onPress={back} disabled={!showBack} style={[styles.back, !showBack && { opacity: 0 }]} accessibilityRole="button" accessibilityLabel="Back" aria-hidden={!showBack}>
          <Icon source="chevron-left" size={30} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.segs} aria-hidden>{progress.map((p, i) => <Segment key={i} p={p} />)}</View>
        <Pressable
          onPress={scene === 'lock' ? notNow : () => { buzz.tap(); go('promise'); }}
          disabled={!showSkip || saving}
          style={[styles.skip, !showSkip && { opacity: 0 }]}
          accessibilityRole="button"
          aria-hidden={!showSkip}
        >
          <AppText variant="rowTitle" color="primary">{scene === 'lock' ? 'Not now' : 'Skip'}</AppText>
        </Pressable>
      </View>

      <ScrollView key={scene} style={{ flex: 1 }} contentContainerStyle={[styles.stage, height < 740 && { paddingTop: spacing.xs }, { width: inner }]} showsVerticalScrollIndicator={false} alwaysBounceVertical={false}>
        {body}
      </ScrollView>

      <View style={[styles.foot, { width: inner }]}>
        {preview && (scene === 'lock' || scene === 'done') ? (
          <RankPicker value={lockTier} onPick={tryRank} disabled={scene === 'lock' && hold.locked} />
        ) : null}
        {scene === 'lock' ? (
          <HoldButton hold={hold} width={inner} />
        ) : scene === 'invite' && invites.filled < INVITE_SEATS ? (
          <>
            <PrimaryButton onPress={invite} disabled={notSent}>{notSent ? 'Preview: nothing sent' : invites.filled ? 'Text another friend' : 'Text a friend'}</PrimaryButton>
            <PrimaryButton secondary mode="outlined" textColor={colors.textPrimary} onPress={next}>{invites.filled ? 'Next' : 'Not now'}</PrimaryButton>
          </>
        ) : scene === 'done' ? (
          <>
            {canRemind ? (
              <PrimaryButton onPress={remind} disabled={sent !== 'no'}>
                {sent === 'yes' ? (preview ? 'Preview: nothing sent' : 'Sent to the group chat') : 'Remind your group'}
              </PrimaryButton>
            ) : null}
            <PrimaryButton secondary={canRemind} mode={canRemind ? 'outlined' : 'contained'} textColor={canRemind ? colors.textPrimary : undefined} onPress={leave}>
              {goals?.weight && !data?.weightGoal ? 'Pick my goal weight' : 'Go to Today'}
            </PrimaryButton>
          </>
        ) : (
          <PrimaryButton onPress={next} disabled={blocked} loading={!data}>{cta}</PrimaryButton>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, alignItems: 'center' },
  center: { justifyContent: 'center', padding: spacing.xl, gap: spacing.lg },
  top: { flexDirection: 'row', alignItems: 'center', height: 44, gap: 14, paddingHorizontal: 24, alignSelf: 'stretch' },
  back: { width: 44, height: 44, marginLeft: -12, alignItems: 'center', justifyContent: 'center' },
  segs: { flex: 1, flexDirection: 'row', gap: 5 },
  seg: { flex: 1, height: 3, borderRadius: 2, backgroundColor: colors.track, overflow: 'hidden' },
  segFill: { height: '100%', backgroundColor: colors.primary },
  skip: { height: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
  stage: { paddingTop: spacing.lg, paddingBottom: spacing.md, flexGrow: 1 },
  spots: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, marginTop: spacing.lg },
  reward: { marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider, gap: 2 },
  ranks: { flexDirection: 'row' },
  rank: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 22, height: 22, borderRadius: radius.chip },
  swatchOn: { borderWidth: 3, borderColor: colors.textPrimary, width: 30, height: 30 },
  foot: { paddingTop: spacing.md, gap: 10 },
});
