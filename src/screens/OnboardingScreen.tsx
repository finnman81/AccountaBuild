import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommonActions } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';

import FlowTop, { sectionProgress, Wash } from '../components/newyear/FlowTop';
import InviteScene from '../components/newyear/InviteScene';
import { HoldButton, LockDial, useLockHold } from '../components/newyear/LockDial';
import { LockScene, type Term } from '../components/newyear/LockScenes';
import { buzz, Rise } from '../components/newyear/parts';
import PromiseScene from '../components/newyear/PromiseScene';
import { CaloriesScene, FrequencyScene, levelOf, RuleScene, Title, VoiceScene, WeightScene, WhenScene, WorkoutsScene } from '../components/newyear/QuestionScenes';
import { EntryScene, FriendScene, HealthRow, HelloScene, IntentScene, RanksScene, WhyGroupScene } from '../components/onboarding/OnboardingScenes';
import TargetScene from '../components/onboarding/TargetScene';
import PersonalEstimate from '../components/onboarding/PersonalEstimate';
import MetalRankCard from '../components/rank/MetalRankCard';
import InviteSeats, { useInviteSeats } from '../components/social/InviteSeats';
import AppText from '../components/ui/AppText';
import PrimaryButton from '../components/ui/PrimaryButton';
import { useJanuarySeats } from '../hooks/useJanuarySeats';
import { STARTING_DIVISION, STARTING_TIER } from '../mmr/constants';
import { DEFAULT_TZ, yyyyMmDdInTz } from '../mmr/time';
import { navigationRef } from '../navigation/navigationRef';
import { canFindFriends, setFindable } from '../services/friends';
import { createGroup, inviteCodeOf, joinGroupByCode } from '../services/groups';
import { androidHealthPromptSafe, requestHealthPermissions } from '../services/health/healthService';
import { updateHealthSettings } from '../services/healthSettings';
import { clearPendingJoinCode, fetchInvite, fetchJoinPreview, peekPendingJoinCode, type JoinPreview } from '../services/inviteLinks';
import { canPickContacts, INVITE_SEATS, pickContactName, SHEET_GAP_MS, textInvites } from '../services/invites';
import { getNotificationPermissionsStatus, requestNotificationPermissions } from '../services/notifications';
import { completeOnboarding } from '../services/onboarding';
import { clearDraft, finishAnswers, FRESH_NOTIFS, loadDraft, loadExisting, markStep, saveDraft, saveOnboardingGoals, type OnboardingDraft } from '../services/onboardingFlow';
import { AuthContext } from '../store/AuthContext';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { colors, spacing } from '../theme';
import { todayYYYYMMDD } from '../utils/dates';
import { friendlyNameFromDisplayName } from '../utils/formatters';
import { recommendTargets } from '../utils/recommendedTargets';
import { clockShort, NEW_YEAR, type NewYearAnswers } from '../viewmodels/newYear';
import { codeFromPaste, initialsOf } from '../viewmodels/textInvite';
import { fourWeeksFrom, modeOf, onboardingScenes, startingAnswers, type Intent, type OnboardingScene as Scene } from '../viewmodels/onboarding';

const SECTION: Record<Scene, number> = {
  hello: 0, friend: 0, intent: 0, ranks: 0, workouts: 1, rule: 1, calories: 1, weight: 1, target: 1,
  group: 2, invite: 2, findable: 2, frequency: 3, when: 3, voice: 3, promise: 4, lock: 4, first: 4,
};
const SAVE_TIMEOUT_MS = 12_000;
const HEALTH = Platform.OS === 'ios' ? 'Apple Health' : 'Health Connect';
const inTime = <T,>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), SAVE_TIMEOUT_MS))]);

const fresh = (): OnboardingDraft => ({
  scene: 'hello',
  intent: null,
  goals: startingAnswers(null),
  units: 'imperial',
  stats: { sex: null, age: null, heightIn: null, weightLb: null },
  plan: null,
  notifs: FRESH_NOTIFS,
  invite: null,
  coming: false,
  joined: null,
  locked: false,
});

/**
 * How far the keyboard covers the page. KeyboardAvoidingView leaves a gap
 * behind on Android once the keyboard has closed.
 */
function useKeyboardCover(): number {
  const [cover, setCover] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const move = (h: number, ms?: number) => {
      if (ios) LayoutAnimation.configureNext(LayoutAnimation.create(ms || 250, 'keyboard', 'opacity'));
      setCover(h);
    };
    // Android's height leaves out the navigation bar the keyboard sits on.
    const bar = ios ? 0 : initialWindowMetrics?.insets.bottom ?? 0;
    const subs = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => move(e.endCoordinates.height + bar, e.duration)),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => move(0, e?.duration)),
    ];
    return () => subs.forEach((x) => x.remove());
  }, []);
  return cover;
}

/**
 * New member setup: one question a screen, in the same pieces as the January
 * flow. Goals are saved before the group step and again at the lock; the rest
 * is saved at the lock. Closing the app keeps the place. `onExit` = a preview:
 * it plays as a brand-new member and writes, joins and sends nothing.
 */
export default function OnboardingScreen({ onExit, invited }: { onExit?: () => void; /** Preview only: play it as someone your group invited. */ invited?: boolean }) {
  const preview = !!onExit;
  const { user } = useContext(AuthContext);
  const uid = user?.uid ?? '';
  const { groups, groupsLoaded, activeGroupId, setActiveGroupId } = useActiveGroup();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const cover = useKeyboardCover();
  const inner = Math.min(width, 520) - 48;
  const scale = Math.max(0.68, Math.min(1, height / 844));
  const dial = Math.min(300, Math.round(height * 0.34), inner);

  const [d, setD] = useState<OnboardingDraft | null>(preview ? fresh : null);
  const put = useCallback((p: Partial<OnboardingDraft>) => setD((x) => (x ? { ...x, ...p } : x)), []);
  const scene = d?.scene ?? 'hello';
  const [hadGoals, setHadGoals] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── Load: a place kept from last time, else goals they already have, else fresh ──
  useEffect(() => {
    if (preview || !uid) return;
    let live = true;
    void Promise.all([loadDraft(uid), inTime(loadExisting(uid)).catch(() => null)]).then(([draft, had]) => {
      if (!live) return;
      setHadGoals(!!had?.goals);
      if (!draft) markStep(uid, 'hello', true);
      const start = fresh();
      setD(draft ?? { ...start, goals: had?.goals ?? start.goals, units: had?.units ?? start.units, stats: had?.stats ?? start.stats });
    });
    return () => { live = false; };
  }, [preview, uid]);
  useEffect(() => { if (!preview && uid && d) saveDraft(uid, d); }, [preview, uid, d]);

  // ── An invite tapped before signing up ──
  const [mode, setMode] = useState<'why' | 'join' | 'create'>('why');
  const [code, setCode] = useState('');
  const [groupName, setGroupName] = useState('');
  const [found, setFound] = useState<JoinPreview | null>(null);
  const invite = d?.invite ?? null;
  const open = !!d && !d.invite && !d.joined && groupsLoaded && !groups.length;
  useEffect(() => {
    if (preview || !open) return;
    let live = true;
    // Looked at again on every return to the app: they may go back to tap the link.
    const look = () => void peekPendingJoinCode().then(async (c) => {
      const inv = c && live ? await fetchInvite(c) : null;
      if (live && inv) put({ invite: inv });
    });
    look();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') look(); });
    return () => { live = false; sub.remove(); };
  }, [preview, open, put]);
  // The preview shows your own group, as a friend you invited would see it.
  const mine = groups.find((g) => g.groupId === activeGroupId) ?? groups[0];
  const { seats: myGroup, me } = useJanuarySeats(invited ? mine?.groupId ?? null : null, invited ? uid : '');
  useEffect(() => {
    if (!invited || !mine) return;
    const first = (n: string) => n.split(' ')[0]!;
    const faces = [{ name: first(me.name), photoURL: me.photoURL }, ...myGroup.map((s) => ({ name: first(s.name), photoURL: s.photoURL }))];
    put({ invite: { code: 'PREVEW', name: mine.name, by: first(me.name), count: faces.length, faces: faces.slice(0, 5) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invited, mine?.groupId, me.name, me.photoURL, myGroup.map((s) => s.name + s.photoURL).join(), put]);
  const [canPaste, setCanPaste] = useState(false);
  useEffect(() => {
    const c = code.trim().toUpperCase();
    setFound(null);
    if (c.length !== 6) return;
    let live = true;
    fetchJoinPreview(c).then((p) => { if (live) setFound(p); }).catch(() => {});
    return () => { live = false; };
  }, [code]);

  // ── Group ──
  const joined = d?.joined ?? null;
  // Only a group they are really in: the phone can remember one they left.
  const groupId = joined?.groupId ?? (preview ? null : groups.find((g) => g.groupId === activeGroupId)?.groupId ?? groups[0]?.groupId ?? null);
  const group = groups.find((g) => g.groupId === groupId);
  // The server makes the member's own code a moment after they join. Until it
  // lands, the group's code works too (it just can't credit them).
  const inviteCode = inviteCodeOf(group) ?? joined?.joinCode ?? '';
  const inviteName = group?.name ?? joined?.name;
  const invites = useInviteSeats(preview ? null : uid, preview ? null : groupId);
  const { seats } = useJanuarySeats(preview ? null : groupId, preview ? '' : uid);
  const [picked, setPicked] = useState<string[]>([]); // preview only
  const filled = preview ? picked.length : invites.filled;
  // While the group step is on screen it stays in the list, or it would vanish
  // under them the moment the join lands.
  const hadGroup = !preview && !joined && groups.length > 0 && scene !== 'group';

  const canFind = useMemo(canFindFriends, []);
  const scenes = useMemo<Scene[]>(
    () => onboardingScenes({ goals: d?.goals ?? startingAnswers(null), level: d ? levelOf(d.notifs) : 'standard', hadGroup: hadGroup || (!!joined && scene !== 'group'), inGroup: !!joined || hadGroup, invited: (!!d?.invite && !joined) || scene === 'friend', coming: !!d?.coming && !joined && scene !== 'group', canFind }),
    [canFind, d, hadGroup, joined, scene],
  );
  const at = scenes.indexOf(scene);

  const weeks = useMemo(() => fourWeeksFrom(yyyyMmDdInTz(new Date(), DEFAULT_TZ)), []);

  // The phone's own question comes after the last notification one.
  const [mustAsk, setMustAsk] = useState(false);
  useEffect(() => {
    if (scene === 'frequency') void getNotificationPermissionsStatus().then((s) => setMustAsk(s !== 'granted')).catch(() => {});
  }, [scene]);

  const go = useCallback((s: Scene) => {
    Keyboard.dismiss();
    setError(null);
    if (s === 'lock') setEditing(false);
    put({ scene: s });
    if (!preview && uid) markStep(uid, s, false);
  }, [preview, put, uid]);
  const cantSave = () => Alert.alert("That didn't save", 'Check your connection and try again.');

  /** Where Next goes from here, before any saving. */
  const following = (): Scene => {
    if (editing) {
      const more = (scene === 'weight' && scenes.includes('target')) || (scene === 'frequency' && scenes.includes('when'));
      return more ? scenes[at + 1]! : 'lock';
    }
    return scenes[at + 1] ?? 'lock';
  };
  const next = async () => {
    if (!d || busy) return;
    buzz.tap();
    const to = following();
    const lastNotif = !editing && SECTION[scene] === 3 && SECTION[to] !== 3;
    const answered = !editing && SECTION[scene] === 1 && SECTION[to] !== 1;
    const accepted = answered && d.coming && !joined ? invite : null;
    if (preview) return accepted ? enter({ groupId: 'preview', joinCode: 'PREVEW', name: accepted.name }) : go(to);
    try {
      setBusy(true);
      // Before the group step: nobody joins a group without goals to score.
      if (answered) await inTime(saveOnboardingGoals(uid, d));
      if (accepted) {
        try {
          return await join(accepted.code, accepted.name);
        } catch (e) {
          // The invite went stale while they were answering. Let them fix it.
          put({ coming: false });
          setCode(accepted.code);
          setMode('join');
          go('group');
          return setError(joinError(e));
        }
      }
      if (lastNotif) await requestNotificationPermissions().catch(() => {});
      go(to);
    } catch {
      cantSave();
    } finally {
      setBusy(false);
    }
  };
  const back = useCallback(() => {
    if (busy) return;
    if (scene === 'group' && mode !== 'why') { buzz.tap(); setError(null); Keyboard.dismiss(); return setMode('why'); }
    if (scene === 'friend' && !invite) { buzz.tap(); return go('hello'); }
    if (at <= 0 || scene === 'first') return;
    buzz.tap();
    go(editing ? 'lock' : scenes[at - 1]!);
  }, [at, busy, editing, go, invite, mode, scene, scenes]);

  const setGoals = (p: Partial<NewYearAnswers>) => setD((x) => (x ? { ...x, goals: { ...x.goals, ...p } } : x));
  const pickIntent = (intent: Intent) => {
    const firstPick = !d?.intent;
    // Their own goals win over the suggestion if they have been here before.
    put({ intent, ...(hadGoals ? {} : { goals: startingAnswers(intent) }) });
    if (firstPick) setTimeout(() => go('ranks'), 320); // one tap, on we go
  };

  const enter = (g: { groupId: string; joinCode: string; name: string }) => {
    buzz.done();
    setMode('why');
    put({ joined: g });
    go('invite');
  };
  const join = async (c: string, name: string) => {
    const displayName = user?.displayName ?? friendlyNameFromDisplayName(user?.email ?? null, uid);
    const res = await joinGroupByCode({ uid, displayName, joinCode: c });
    await clearPendingJoinCode().catch(() => {});
    await setActiveGroupId(res.groupId).catch(() => {});
    enter({ groupId: res.groupId, joinCode: c, name });
  };
  const joinError = (e: unknown) => (/not found/i.test(e instanceof Error ? e.message : '') ? "We can't find that code. Check it with your friend." : "That didn't work. Check your connection and try again.");
  const paste = async () => {
    const c = codeFromPaste(await Clipboard.getStringAsync().catch(() => null));
    if (!c) return setError("That's not an invite. Copy your friend's message and try again.");
    setError(null);
    setCode(c);
  };
  // "A friend invited me": from the code to their group's page.
  const lookUp = async () => {
    if (busy) return;
    buzz.tap();
    Keyboard.dismiss();
    if (preview) return put({ invite: { code, name: found?.name ?? 'Iron Circle', by: null, count: 0, faces: [] } });
    setBusy(true);
    const inv = await fetchInvite(code).catch(() => null);
    setBusy(false);
    if (inv) put({ invite: inv }); else setError("We can't find that code. Check it with your friend.");
  };
  const answerInvite = (yes: boolean) => {
    buzz[yes ? 'done' : 'tap']();
    if (!yes) void clearPendingJoinCode().catch(() => {});
    put(yes ? { coming: true } : { coming: false, invite: null });
    setCode('');
    go('intent');
  };
  const submitGroup = async () => {
    if (busy || !user) return;
    const joining = mode === 'join';
    const typed = joining ? code.trim().toUpperCase() : groupName.trim();
    const name = joining ? found?.name ?? 'your group' : typed;
    if (preview) return enter({ groupId: 'preview', joinCode: 'PREVEW', name });
    setError(null);
    setBusy(true);
    try {
      if (joining) return await join(typed, name);
      const displayName = user.displayName ?? friendlyNameFromDisplayName(user.email ?? null, uid);
      const res = await createGroup({ uid, displayName, name: typed });
      await setActiveGroupId(res.groupId).catch(() => {});
      enter({ groupId: res.groupId, joinCode: res.joinCode, name });
    } catch (e) {
      setError(joining ? joinError(e) : "We couldn't make the group. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  // Contacts opens by itself, and again after each text, until all five spots
  // are taken or they close it. Leaving early is asked about once.
  const target = useRef<() => { uid: string; groupId: string; groupName: string | undefined; code: string } | null>(() => null);
  target.current = () => (groupId && inviteCode ? { uid, groupId, groupName: inviteName, code: inviteCode } : null);
  const texting = useRef(false);
  const [opensContacts, setOpensContacts] = useState(false);
  const [leaving, setLeaving] = useState<'no' | 'asking' | 'asked'>('no');
  const pickPeople = useCallback(async () => {
    if (texting.current) return;
    texting.current = true;
    setLeaving((l) => (l === 'asking' ? 'asked' : l));
    try {
      if (!preview) return await textInvites(() => target.current());
      if (!(await canPickContacts())) return setPicked((p) => [...p, '']);
      for (let n = picked.length; n < INVITE_SEATS; n += 1) {
        const name = await pickContactName();
        if (name == null) return;
        setPicked((p) => [...p, initialsOf(name)]);
        await new Promise((r) => setTimeout(r, SHEET_GAP_MS));
      }
    } finally {
      texting.current = false;
    }
  }, [picked.length, preview]);
  const pickNow = useRef(pickPeople);
  pickNow.current = pickPeople;
  const opened = useRef(false);
  useEffect(() => {
    if (scene !== 'invite' || !d) return;
    let live = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    void canPickContacts().then((can) => {
      if (!live) return;
      setOpensContacts(can);
      if (!can || opened.current) return;
      t = setTimeout(() => { opened.current = true; void pickNow.current(); }, 1400); // time to read the page first
    });
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, !!d]);
  useEffect(() => { if (filled) buzz.done(); }, [filled]);
  const leaveSeats = () => {
    if (leaving !== 'no') return void next();
    buzz.medium();
    setLeaving('asking');
  };
  useEffect(() => {
    if (scene !== 'friend' && scene !== 'group') return;
    void Clipboard.hasStringAsync().then(setCanPaste).catch(() => {});
  }, [scene, mode]);

  // Being found is their call: only the button turns it on, and the number is optional.
  const [phone, setPhone] = useState('');
  const beFound = async () => {
    if (busy) return;
    buzz.tap();
    if (preview) return go(following());
    setError(null);
    setBusy(true);
    try {
      await setFindable(true, phone);
      go(following());
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // ── Lock ──
  const allGroups = [...new Set([...groups.map((g) => g.groupId), ...(joined ? [joined.groupId] : [])])];
  const finish = async (locked: boolean) => {
    if (preview || !d) return;
    await inTime(finishAnswers(uid, d, allGroups, weeks, locked));
  };
  const reopen = useRef<() => void>(() => {});
  const lockedNow = useRef<() => void>(() => {});
  lockedNow.current = () => {
    Promise.all([finish(true), new Promise((r) => setTimeout(r, 1150))])
      .then(() => { put({ locked: true }); go('first'); })
      .catch(() => { cantSave(); reopen.current(); });
  };
  const hold = useLockHold(useCallback(() => lockedNow.current(), []));
  reopen.current = hold.reopen;
  const notNow = () => {
    if (hold.locked || busy) return;
    setBusy(true);
    finish(false).then(() => { put({ locked: false }); go('first'); }).catch(cantSave).finally(() => setBusy(false));
  };

  const whole = useSharedValue(1); // the dial, already shut

  // ── Out ──
  const [health, setHealth] = useState<'off' | 'busy' | 'on' | 'failed'>('off');
  const connect = async () => {
    if (preview) return setHealth('on');
    setHealth('busy');
    try {
      const r = await requestHealthPermissions();
      if (!r.success) return setHealth('failed');
      await updateHealthSettings(uid, { syncWorkouts: true, syncCalories: true, syncWeight: true, healthKitAuthorized: Platform.OS === 'ios', googleFitAuthorized: Platform.OS === 'android' });
      setHealth('on');
    } catch {
      setHealth('failed');
    }
  };
  const leave = async (thenLog: boolean) => {
    if (preview) return onExit!();
    if (busy || !d) return;
    buzz.medium();
    setBusy(true);
    try {
      await inTime(completeOnboarding(uid));
    } catch {
      setBusy(false);
      return cantSave();
    }
    clearDraft(uid);
    void clearPendingJoinCode().catch(() => {}); // they had their chance to use it
    // The app has swapped to its tabs by now. The first log is where it pays
    // off, so the main button opens the log screen on top of Today.
    const type = d.goals.workouts ? 'workout' : d.goals.calories ? 'calories' : 'weight';
    navigationRef.dispatch(CommonActions.reset({
      index: thenLog ? 1 : 0,
      routes: [
        { name: 'MainTabs', params: { screen: 'HomeTab', params: { screen: 'Today' } } },
        ...(thenLog ? [{ name: 'LogComposer', params: { initialType: type } }] : []),
      ],
    }));
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (scene === 'hello') { if (onExit) { onExit(); return true; } return false; }
      if (!hold.locked && scene !== 'first') back();
      return true;
    });
    return () => sub.remove();
  }, [scene, back, hold.locked, onExit]);

  if (!d || (!preview && !groupsLoaded && scene === 'hello')) {
    return <View style={[styles.container, { justifyContent: 'center' }]}><ActivityIndicator color={colors.primary} /></View>;
  }

  const { goals, notifs } = d;
  const level = levelOf(notifs);
  const q = { data: { goals, average: null, loggedCalories: true, weightGoal: null }, a: goals, set: setGoals, scale, fresh: true };
  const nq = { n: notifs, set: (n: typeof notifs) => put({ notifs: n }), scale };
  const askNote = mustAsk && !editing && SECTION[following()] !== 3 && SECTION[scene] === 3;

  const typeCode = (t: string) => { setError(null); setCode(t.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6)); };
  let body: React.ReactNode = null;
  let cta = 'Next';
  let blocked = false;
  switch (scene) {
    case 'hello': body = <HelloScene invitedTo={invite?.name ?? null} scale={scale} />; cta = 'Get started'; break;
    case 'friend':
      if (invite) { body = <FriendScene invite={invite} />; break; }
      body = <EntryScene title="What's the code?" sub="It's in the message your friend sent you." error={error} value={code} onChangeText={typeCode} autoCapitalize="characters" placeholder="ABC123" accessibilityLabel="Join code" editable={!busy} onPaste={canPaste && !code ? () => void paste() : undefined} />;
      break;
    case 'intent': body = <IntentScene value={d.intent} onPick={pickIntent} />; blocked = !d.intent; cta = d.intent ? 'Next' : 'Pick one'; break;
    case 'ranks': body = <RanksScene width={Math.min(260, Math.round(height * 0.31), inner)} />; cta = 'Set my goals'; break;
    case 'workouts': body = <WorkoutsScene {...q} />; cta = goals.workouts ? `Set ${goals.days} a week` : 'Next'; break;
    case 'rule': body = <RuleScene days={goals.days} sub={weeks.warmUp && weeks.startYmd === NEW_YEAR.fromYmd ? 'From Monday, Jan 4. Shorter workouts still earn full FP.' : undefined} />; break;
    case 'calories':
      body = (
        <CaloriesScene {...q}>
          <PersonalEstimate
            key={d.units}
            units={d.units}
            initial={d.stats}
            onEstimate={(e) => {
              const rec = recommendTargets({ goalMode: modeOf(d.intent), workoutsPerWeek: goals.days, weightLb: e.weightLb, heightIn: e.heightIn, age: e.age, sex: e.sex });
              put({ stats: e, goals: { ...goals, kcal: rec.dailyCalorieGoal } });
            }}
          />
        </CaloriesScene>
      );
      cta = goals.calories ? 'Set calories' : 'Leave it off';
      break;
    case 'weight': {
      blocked = !goals.workouts && !goals.calories && !goals.weight;
      body = <WeightScene {...q} />;
      cta = blocked ? 'Track at least one' : goals.weight ? 'Set weigh-ins' : 'Leave it off';
      break;
    }
    case 'target':
      body = <TargetScene units={d.units} onUnits={(units) => put({ units })} currentLb={d.stats.weightLb} plan={d.plan} today={todayYYYYMMDD()} onPlan={(plan) => put({ plan })} />;
      blocked = !d.plan;
      cta = d.plan ? 'Set my goal' : 'Enter both weights';
      break;
    case 'group':
      if (mode === 'join') {
        body = <EntryScene title={found ? `Join ${found.name}` : "What's the code?"} sub={found ? 'One tap and you\'re in.' : 'Six characters, from the friend who invited you.'} error={error} value={code} onChangeText={typeCode} onPaste={canPaste && !code ? () => void paste() : undefined} autoCapitalize="characters" placeholder="ABC123" accessibilityLabel="Join code" editable={!busy} />;
      } else if (mode === 'create') {
        body = <EntryScene title="Name your group" sub="You can change it later." error={error} value={groupName} onChangeText={(t) => { setError(null); setGroupName(t.slice(0, 30)); }} autoCapitalize="words" placeholder="Iron Circle" accessibilityLabel="Group name" editable={!busy} />;
      } else body = <WhyGroupScene />;
      break;
    case 'invite':
      body = (
        <InviteScene
          title={leaving === 'asking' ? `Leave ${INVITE_SEATS - filled} ${INVITE_SEATS - filled === 1 ? 'spot' : 'spots'} empty?` : 'Bring your five'}
          sub={leaving === 'asking' ? "Think of who you'd want checking on you. It takes a minute." : undefined}
          filled={filled}
          groupName={inviteName}
        >
          <InviteSeats uid={uid} groupId={groupId ?? ''} groupName={inviteName} code={inviteCode} filled={filled} joined={invites.joined} names={preview ? picked : undefined} onEmpty={() => { buzz.tap(); void pickPeople(); }} />
        </InviteScene>
      );
      break;
    case 'findable':
      body = (
        <EntryScene title="Let your friends find you" sub="Friends who have your number or email see your name, photo and groups, and can ask to join. Nobody sees the number." error={error} value={phone} onChangeText={(t) => { setError(null); setPhone(t); }} keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" placeholder="Your number" accessibilityLabel="Your phone number, optional" editable={!busy} autoFocus={false} />
      );
      break;
    case 'frequency': body = <FrequencyScene {...nq} names={seats.map((s) => s.name).filter((x) => x !== 'Teammate')} />; cta = level === 'quiet' ? 'Go quiet' : level === 'allin' ? 'Go all in' : 'Go standard'; break;
    case 'when': body = <WhenScene {...nq} usual={null} />; cta = `Set ${clockShort(notifs.settings.reminderTime)}`; break;
    case 'voice': body = <VoiceScene {...nq} hasGroup={!!groupId} />; break;
    case 'promise': body = <PromiseScene goals={goals} hasGroup={!!groupId} fresh={weeks} />; cta = "I'm ready"; break;
    case 'lock': {
      const edit = (s: Scene) => () => { buzz.tap(); go(s); setEditing(true); };
      const terms: Term[] = [
        ...(goals.workouts ? [{ name: 'Workouts', value: `${goals.days} a week`, onPress: edit('workouts') }] : []),
        ...(goals.calories ? [{ name: 'Calories', value: `${goals.kcal.toLocaleString('en-US')}, ${goals.calorieDays} ${goals.calorieDays === 1 ? 'day' : 'days'}`, onPress: edit('calories') }] : []),
        ...(goals.weight ? [{ name: 'Weigh-ins', value: `${goals.weighIns} a week`, onPress: edit('weight') }] : []),
        { name: 'Reminders', value: level === 'standard' ? clockShort(notifs.settings.reminderTime) : level === 'quiet' ? 'Quiet' : 'All in', onPress: edit('frequency') },
      ];
      body = <LockScene hold={hold} tier={STARTING_TIER} terms={terms} size={dial} title="Lock in" label={weeks.range} sub="Four weeks of the goals you just set." />;
      break;
    }
    case 'first': {
      const canConnect = Platform.OS === 'ios' || androidHealthPromptSafe();
      const size = Math.min(230, Math.round(height * 0.27));
      body = (
        <>
          <Title onWash sub={weeks.warmUp ? `Week one starts ${weeks.starts}. Log today for a head start.` : 'Week one starts today. Your first log puts you on the board.'}>{d.locked ? "You're locked in" : "You're set"}</Title>
          <Rise i={1} style={{ marginTop: (height < 740 ? 16 : 28) * scale, alignSelf: 'center' }}>
            {d.locked
              ? <LockDial p={whole} shut={whole} lit={NEW_YEAR.days} size={size} tier={STARTING_TIER} locked label={weeks.range} />
              : <MetalRankCard tier={STARTING_TIER} division={STARTING_DIVISION} width={Math.max(176, size * 0.86)} />}
          </Rise>
          {canConnect && goals.workouts ? <Rise i={2} style={{ marginTop: (height < 740 ? 16 : 30) * scale }}><HealthRow name={HEALTH} state={health} onPress={() => void connect()} /></Rise> : null}
        </>
      );
      cta = goals.workouts ? 'Log my first workout' : 'Make my first log';
      break;
    }
  }

  const typing = scene === 'group' && mode !== 'why';
  const showBack = (at > 0 || typing) && scene !== 'first' && !hold.locked;
  const skip = scene === 'lock' ? (hold.locked ? null : { label: 'Not now', onPress: notNow, disabled: busy })
    : scene === 'target' ? { label: 'Later', onPress: () => { put({ plan: null }); void next(); }, disabled: busy }
    : scene === 'group' ? { label: 'Skip', onPress: () => void next(), disabled: busy }
    : preview && scene !== 'first' ? { label: 'Close', onPress: onExit! }
    : null;

  return (
    <View
      style={[
        styles.container,
        { paddingTop: Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0) + 6, paddingBottom: Math.max(cover, insets.bottom, initialWindowMetrics?.insets.bottom ?? 0) + 14 },
      ]}
    >
      <Wash tier={STARTING_TIER} on={scene === 'ranks' || scene === 'first' || (scene === 'lock' && hold.locked)} />
      <FlowTop progress={sectionProgress(scenes, scene, SECTION)} onBack={showBack ? back : null} skip={skip} />
      <View style={styles.fill}>
        <ScrollView key={`${scene}${typing ? mode : ''}`} style={{ flex: 1 }} contentContainerStyle={[styles.stage, height < 740 && { paddingTop: spacing.xs }, { width: inner }]} showsVerticalScrollIndicator={false} alwaysBounceVertical={false} keyboardShouldPersistTaps="handled">
          {body}
        </ScrollView>
        <View style={[styles.foot, { width: inner }]}>
          {askNote ? <AppText variant="rowSubtitle" color="secondary" style={styles.note}>Your phone asks next. Say yes, or none of this can reach you.</AppText> : null}
          {scene === 'lock' ? (
            <HoldButton hold={hold} width={inner} name="Lock in for four weeks" />
          ) : typing ? (
            <PrimaryButton onPress={() => void submitGroup()} loading={busy} disabled={busy || (mode === 'join' ? code.length !== 6 : !groupName.trim())}>
              {mode === 'create' ? 'Start the group' : found ? `Join ${found.name}` : 'Join'}
            </PrimaryButton>
          ) : scene === 'group' ? (
            <>
              <PrimaryButton onPress={() => { buzz.tap(); setMode('create'); }}>Start a group</PrimaryButton>
              <PrimaryButton secondary mode="outlined" textColor={colors.textPrimary} onPress={() => { buzz.tap(); setMode('join'); }}>I have a code</PrimaryButton>
            </>
          ) : scene === 'hello' && open ? (
            <>
              <PrimaryButton onPress={() => void next()}>{cta}</PrimaryButton>
              <PrimaryButton secondary mode="outlined" textColor={colors.textPrimary} onPress={() => { buzz.tap(); go('friend'); }}>A friend invited me</PrimaryButton>
            </>
          ) : scene === 'friend' && invite ? (
            <>
              <PrimaryButton onPress={() => answerInvite(true)}>{"I'm in"}</PrimaryButton>
              <PrimaryButton secondary mode="outlined" textColor={colors.textPrimary} onPress={() => answerInvite(false)}>Not this group</PrimaryButton>
            </>
          ) : scene === 'friend' ? (
            <PrimaryButton onPress={() => void lookUp()} loading={busy} disabled={busy || code.length !== 6}>Find my group</PrimaryButton>
          ) : scene === 'invite' && filled < INVITE_SEATS ? (
            <>
              <PrimaryButton onPress={() => { buzz.tap(); void pickPeople(); }}>{opensContacts ? (filled ? `Pick friend ${filled + 1} of ${INVITE_SEATS}` : 'Open my contacts') : filled ? `Text friend ${filled + 1} of ${INVITE_SEATS}` : 'Text a friend'}</PrimaryButton>
              <Pressable onPress={leaveSeats} disabled={busy} hitSlop={8} style={styles.quiet} accessibilityRole="button">
                <AppText variant="rowTitle" color="secondary">{leaving === 'asking' ? 'Leave them empty' : "I'll do it later"}</AppText>
              </Pressable>
            </>
          ) : scene === 'findable' ? (
            <>
              <PrimaryButton onPress={() => void beFound()} loading={busy} disabled={busy}>{phone.trim() ? 'Let friends find me' : 'Let them find me by email'}</PrimaryButton>
              <Pressable onPress={() => void next()} disabled={busy} hitSlop={8} style={styles.quiet} accessibilityRole="button">
                <AppText variant="rowTitle" color="secondary">Not now</AppText>
              </Pressable>
            </>
          ) : scene === 'first' ? (
            <>
              <PrimaryButton onPress={() => void leave(true)} loading={busy} disabled={busy}>{cta}</PrimaryButton>
              <PrimaryButton secondary mode="outlined" textColor={colors.textPrimary} onPress={() => void leave(false)} disabled={busy}>Go to Today</PrimaryButton>
            </>
          ) : (
            <PrimaryButton onPress={() => void next()} disabled={blocked || busy} loading={busy}>{cta}</PrimaryButton>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, alignItems: 'center' },
  fill: { flex: 1, alignSelf: 'stretch', alignItems: 'center' },
  stage: { paddingTop: spacing.lg, paddingBottom: spacing.md, flexGrow: 1 },
  foot: { paddingTop: spacing.md, gap: 10 },
  note: { textAlign: 'center' },
  quiet: { height: 48, alignItems: 'center', justifyContent: 'center' },
});
