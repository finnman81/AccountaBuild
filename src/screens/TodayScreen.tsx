import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { Icon, Snackbar } from 'react-native-paper';
import Text from '../components/ui/Text';
import AnimatedNumber from '../components/ui/AnimatedNumber';
import { typography } from '../theme/typography';
import { useIsFocused } from '@react-navigation/native';

import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import { todayYYYYMMDD } from '../utils/dates';
import { friendlyNameFromDisplayName } from '../utils/formatters';
import { useTodayData } from '../hooks/useTodayData';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { subscribeGroupChallenge, challengeProgress, isChallengeVisible, type GroupChallenge } from '../services/challenges';
import { subscribeLatestGroupMessage, type GroupMessage } from '../services/chat';
import { inviteCodeOf, subscribeMyGroupMeta } from '../services/groups';
import { subscribeUnreadActivityCount } from '../services/activity';
import { useMyUnits } from '../hooks/useMyUnits';
import { useYesterdayFp } from '../hooks/useYesterdayFp';
import { todayVerdict } from '../viewmodels/verdict';
import { buildLeaderboardPreview, buildTeamToday, buildTodayChecklist, type ChecklistType } from '../viewmodels/today';
import RankWash from '../components/rank/RankWash';
import TodayHeader from '../components/today/TodayHeader';
import FpExplainerSheet from '../components/mmr/FpExplainerSheet';
import TodaysLogCard from '../components/today/TodaysLogCard';
import TodayEntriesSheet from '../components/today/TodayEntriesSheet';
import TeamTodayRail from '../components/today/TeamTodayRail';
import LeaderboardPreviewCard from '../components/today/LeaderboardPreviewCard';
import WeeklyRecapBanner from '../components/today/WeeklyRecapBanner';
import SetupChecklistCard from '../components/today/SetupChecklistCard';
import JanuaryGoalCard from '../components/today/JanuaryGoalCard';
import NotificationPromptCard from '../components/today/NotificationPromptCard';
import { ChallengeStartCard, InviteFirstCard } from '../components/today/GrowthCards';
import InviterPrompt from '../components/today/InviterPrompt';
import ContestCard from '../components/today/ContestCard';
import LockdownCard from '../components/today/LockdownCard';
import { PromptSlotProvider } from '../components/today/PromptSlot';
import YearRecapCard from '../components/today/YearRecapCard';
import { featuredOpen, subscribeFeaturedChallenge, type FeaturedChallenge } from '../services/featuredChallenge';
import TargetReviewCard from '../components/today/TargetReviewCard';
import GoalReachedCard from '../components/today/GoalReachedCard';
import GoalDeadlineCard from '../components/today/GoalDeadlineCard';
import SignWeekCard from '../components/today/SignWeekCard';
import UpdateBanner from '../components/today/UpdateBanner';
import VacationCard from '../components/today/VacationCard';
import { addRestLog, deleteGroupLogById } from '../services/logs';
import { enqueueSocialPush } from '../services/socialPush';
import HypePickerSheet from '../components/social/HypePickerSheet';
import type { Hype } from '../services/hypeCatalog';
import { fetchGroupWeekDeltas } from '../services/publicUsers';
import { recomputeMyMmr } from '../services/mmrRecompute';
import { DEFAULT_TZ, isoWeekDatesInTz, isoWeekIdInTz } from '../mmr/time';
import { notifyLogsChanged } from '../services/fpEvents';
import { getCachedDisplayName, getCachedGroupName, rememberDisplayName, rememberGroupName } from '../services/profileCache';
import { getHydrated, setHydrated } from '../services/hydrationCache';
import { subscribeMyMmrGoals } from '../services/mmrGoals';
import { useMyLogsAllGroups } from '../hooks/useMyLogsAllGroups';
import type { ChecklistItem, TodayLogEntry } from '../viewmodels/today';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { markAppSettled } from '../services/startupGate';
import { FullDisplay } from '../services/sentry';

const SIGNING_ENABLED = false;
import SyncStatus from '../components/today/SyncStatus';
import type { Tier } from '../mmr/types';
import PressableScale from '../components/ui/PressableScale';
import RankEmblem from '../components/ui/RankEmblem';
import ProgressBar from '../components/ui/ProgressBar';
import { BANDS, bandForMMR } from '../mmr/ranks';

type Props = {
  onOpenLog?: (type: ChecklistType) => void;
  onViewLeaderboard?: () => void;
  onOpenMember?: (uid: string) => void;
  onSwitchGroup?: () => void;
  onChat?: () => void;
  onBell?: () => void;
  onOpenChallenge?: () => void;
  onOpenWeeklyRecap?: () => void;
  onEditEntry?: (entry: TodayLogEntry) => void;
  onJoinGroup?: () => void;
  onCreateGroup?: () => void;
};

const TIERS: Tier[] = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Challenger'];
const asTier = (x: unknown): Tier | null => (TIERS as string[]).includes(String(x ?? '').trim()) ? (String(x).trim() as Tier) : null;

function greetingFor(hour: number): string {
  if (hour < 12) return 'Morning';
  if (hour < 18) return 'Afternoon';
  return 'Evening';
}

function dateLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

const ROMAN_DIV = ['', 'I', 'II', 'III', 'IV'];

export default function TodayScreen({ onOpenLog, onViewLeaderboard, onOpenMember, onSwitchGroup, onChat, onBell, onOpenChallenge, onOpenWeeklyRecap, onEditEntry, onJoinGroup, onCreateGroup }: Props) {
  const { user, group, memberUids, canSee, publicUsers, logs, myProfile, logsLive } = useTodayData();
  const { activeGroupId, isReady: activeGroupReady, groupsLoaded, groups } = useActiveGroup();
  // The scroll view starts BELOW the status bar / camera cutout. It used to
  // start at y=0, so the pull-to-refresh spinner (drawn at the scroll view's
  // top edge) sat behind the Dynamic Island where nobody could see it.
  const insets = useSafeAreaInsets();
  const [entriesItem, setEntriesItem] = useState<ChecklistItem | null>(null);
  const [fpExplainer, setFpExplainer] = useState(false);
  const [cheerSnack, setCheerSnack] = useState<string | null>(null);
  const [hypeTarget, setHypeTarget] = useState<{ uid: string; name: string } | null>(null);
  const [cheeredToday, setCheeredToday] = useState<Set<string>>(new Set());

  const [challenge, setChallenge] = useState<GroupChallenge | null>(null);
  // Don't offer "Start a group challenge" until we KNOW there isn't one: the
  // card used to flash in BPM over a running Winter Arc while it loaded.
  const [challengeLoaded, setChallengeLoaded] = useState(false);
  const [challengeLive, setChallengeLive] = useState(false); // from the server, not the cache
  useEffect(() => {
    if (!activeGroupId) { setChallenge(null); return; }
    // Last-known challenge paints instantly (and counts as loaded); live replaces it.
    const key = `challenge:${activeGroupId}`;
    const cached = getHydrated<GroupChallenge | null>(key);
    setChallenge(cached ?? null);
    setChallengeLoaded(cached !== undefined);
    setChallengeLive(false);
    return subscribeGroupChallenge(activeGroupId, (c) => {
      setChallenge(c);
      setChallengeLoaded(true);
      setChallengeLive(true);
      setHydrated(key, c);
    });
  }, [activeGroupId]);
  // Ended challenges linger a week for the victory lap, then the card goes
  // quiet until the next one starts.
  const challengeInfo = useMemo(
    () => (challenge && isChallengeVisible(challenge) ? challengeProgress(challenge) : null),
    [challenge],
  );

  // Unread-chat signal: latest message newer than my last-seen, and not mine.
  const [latestMsg, setLatestMsg] = useState<GroupMessage | null>(null);
  const [chatSeenAt, setChatSeenAt] = useState<any>(null);
  useEffect(() => {
    if (!activeGroupId) { setLatestMsg(null); return; }
    return subscribeLatestGroupMessage(activeGroupId, setLatestMsg);
  }, [activeGroupId]);
  useEffect(() => {
    if (!activeGroupId || !user?.uid) { setChatSeenAt(null); return; }
    return subscribeMyGroupMeta(user.uid, activeGroupId, (meta) => setChatSeenAt(meta?.chatLastSeenAt ?? null));
  }, [activeGroupId, user?.uid]);
  const toMs = (t: any) => (t?.toMillis ? t.toMillis() : typeof t?.seconds === 'number' ? t.seconds * 1000 : 0);
  const hasUnreadChat = useMemo(() => {
    if (!latestMsg?.createdAt || latestMsg.uid === user?.uid) return false;
    return toMs(latestMsg.createdAt) > toMs(chatSeenAt);
  }, [latestMsg, chatSeenAt, user?.uid]);

  const [unreadActivity, setUnreadActivity] = useState(0);
  useEffect(() => {
    if (!user?.uid) { setUnreadActivity(0); return; }
    return subscribeUnreadActivityCount(user.uid, setUnreadActivity);
  }, [user?.uid]);

  const today = todayYYYYMMDD();
  const now = new Date();
  const pastCutoff = now.getHours() >= 18;
  const streakRule = group?.streakRule ?? 'any';
  const myUid = user?.uid ?? '';
  const dailyCalorieGoal = myProfile?.dailyCalorieGoal ?? publicUsers[myUid]?.dailyCalorieGoal ?? null;
  const units = useMyUnits();
  const yesterdayFp = useYesterdayFp(myUid);

  // This week's FP race (weeklyPublic deltas) — powers the weekly-first
  // leaderboard preview. Refreshed when logs change (the live settler updates
  // your own delta within seconds of logging).
  const weekId = isoWeekIdInTz(new Date(), DEFAULT_TZ);
  const [weekDeltas, setWeekDeltas] = useState<Record<string, number>>(
    () => (activeGroupId ? getHydrated<Record<string, number>>(`weekDeltas:${activeGroupId}:${weekId}`) ?? {} : {}),
  );
  // Refetch on FOCUS too, not just mount/log-change: Today is a tab that stays
  // mounted for the whole session, so without this its race card kept whatever
  // it fetched hours ago while Leaderboard (a stack screen, remounted on every
  // visit) showed the live number — the two boards then disagreed on screen at
  // the same moment (prod 2026-07-26).
  const isFocused = useIsFocused();
  useEffect(() => {
    if (!activeGroupId || !isFocused) return;
    setWeekDeltas(getHydrated<Record<string, number>>(`weekDeltas:${activeGroupId}:${weekId}`) ?? {});
    let cancelled = false;
    const t = setTimeout(() => {
      fetchGroupWeekDeltas(activeGroupId, weekId)
        .then((rows) => {
          if (cancelled) return;
          const map = Object.fromEntries(rows.map((r) => [r.uid, r.delta]));
          setWeekDeltas(map);
          setHydrated(`weekDeltas:${activeGroupId}:${weekId}`, map);
        })
        .catch(() => {});
    }, 1500); // small debounce: log bursts and the settler write settle first
    return () => { cancelled = true; clearTimeout(t); };
  }, [activeGroupId, weekId, logs.length, isFocused]);

  useEffect(() => {
    if (!activeGroupId) setWeekDeltas({});
  }, [activeGroupId]);

  /**
   * The FP trend line. "Yesterday" only survives inside one week (see
   * useYesterdayFp); on Mon/Tue the honest figure is week-to-date, which is the
   * same number the race card shows — so the two can never contradict.
   */
  const fpTrend = useMemo(() => {
    if (yesterdayFp != null && yesterdayFp !== 0) return { label: 'Yesterday', value: yesterdayFp };
    const wk = Math.round(Number(weekDeltas[myUid]));
    if (yesterdayFp == null && Number.isFinite(wk) && wk !== 0) return { label: 'This week', value: wk };
    return null;
  }, [yesterdayFp, weekDeltas, myUid]);

  // Pull-to-refresh. Everything else on this screen is a live listener, so the
  // only things a manual refresh can genuinely do are (a) ask the server to
  // resettle my FP now instead of after the settler's debounce, and (b) refetch
  // the one-shot week-race deltas. Both are cheap and idempotent.
  const [refreshing, setRefreshing] = useState(false);
  const onPullRefresh = async () => {
    if (!activeGroupId || refreshing) return;
    setRefreshing(true);
    // Keep the spinner up at least ~0.8s: a fast refresh flashed it for a
    // frame and read as "nothing happened".
    const minSpin = new Promise((r) => setTimeout(r, 800));
    // Rescore in the BACKGROUND: the callable took ~16s at p75, and the spinner
    // used to wait on it. FP listeners update the screen when it lands.
    const gid = activeGroupId;
    const loadDeltas = async () => {
      const rows = await fetchGroupWeekDeltas(gid, weekId);
      const map = Object.fromEntries(rows.map((r) => [r.uid, r.delta]));
      setWeekDeltas(map);
      setHydrated(`weekDeltas:${gid}:${weekId}`, map);
    };
    // Race card refetches once more when the rescore lands (my row moves).
    void recomputeMyMmr('week').then(() => loadDeltas()).catch(() => {}); // offline-safe; 6h run covers
    try {
      await loadDeltas();
    } catch {
      /* listeners keep the rest of the screen honest */
    } finally {
      await minSpin;
      setRefreshing(false);
    }
  };

  // Hide checklist rows for things the member doesn't track: goal off AND no
  // recent log of that type (someone weighing in without a weight goal keeps
  // the row). Nothing hides until goals have loaded.
  // My logs from every group: the checklist, "tracks this?" and the vacation
  // prompt are about me, not this group's feed.
  const [myLogsLive, setMyLogsLive] = useState(false);
  const myLogs = useMyLogsAllGroups(myUid, 14, () => setMyLogsLive(true));
  // Fresh data in: let the background chores start (startupGate).
  const homeFresh = logsLive && myLogsLive;
  useEffect(() => {
    if (homeFresh) markAppSettled();
  }, [homeFresh]);
  const [myGoals, setMyGoals] = useState<Record<string, any> | null>(() =>
    myUid ? getHydrated<Record<string, any>>(`myGoals:${myUid}`) ?? null : null,
  );
  useEffect(
    () =>
      myUid
        ? subscribeMyMmrGoals(myUid, (g) => {
            setMyGoals(g);
            setHydrated(`myGoals:${myUid}`, g);
          })
        : undefined,
    [myUid],
  );
  const hiddenTypes = useMemo<ChecklistType[]>(() => {
    if (!myGoals) return [];
    const loggedRecently = (t: string) => myLogs.some((l) => l.type === t);
    const out: ChecklistType[] = [];
    const calories = myGoals.calorieDays?.status;
    if (calories && calories !== 'active' && !loggedRecently('calories')) out.push('calories');
    const weightGoal = ['weightLoss', 'weightGain'].some((id) => myGoals[id]?.status === 'active');
    if (!weightGoal && !loggedRecently('weight')) out.push('weight');
    return out;
  }, [myGoals, myLogs]);
  const checklist = useMemo(
    () => buildTodayChecklist({ logs: myLogs, myUid, today, dailyCalorieGoal, units, hidden: hiddenTypes }),
    [myLogs, myUid, today, dailyCalorieGoal, units, hiddenTypes],
  );
  // The public copy is the goal in force this week (a January goal lands Monday).
  const myWeeklyGoal = publicUsers[myUid]?.workoutsPerWeek;
  // One line that reads the day, from what this member tracks.
  const verdict = useMemo(() => {
    if (!myLogs.length && !myLogsLive) return null; // unknown, not "nothing logged"
    const week = isoWeekDatesInTz(weekId, DEFAULT_TZ);
    const workoutsOn = (myGoals?.workouts?.status ?? 'active') === 'active';
    return todayVerdict({
      items: checklist.items,
      resting: myLogs.some((l) => l.type === 'rest' && l.date === today),
      workoutsDone: new Set(myLogs.filter((l) => l.type === 'workout' && week.includes(l.date)).map((l) => l.date)).size,
      workoutsTarget: workoutsOn ? Number(myWeeklyGoal ?? 0) : 0,
      daysLeft: week.filter((d) => d >= today).length,
    });
  }, [checklist, myLogs, myLogsLive, myGoals, myWeeklyGoal, today, weekId]);
  const [featured, setFeatured] = useState<FeaturedChallenge | null | undefined>(undefined); // undefined = not loaded
  useEffect(() => subscribeFeaturedChallenge(setFeatured), []);
  // The app-wide challenge, while its window is open and nothing else is
  // running. A finished old challenge doesn't block it, and a group of one
  // gets it too: that is the creator flow.
  const lockdownOffer =
    challengeLoaded && (!challenge || challengeInfo?.phase === 'ended') && featured && featuredOpen(featured, today) && challenge?.eventId !== featured?.id
      ? featured
      : null;
  // Today's rest-day log, if any (from any group: logs fan out under one id).
  const restLog = useMemo(() => myLogs.find((l) => l.type === 'rest' && l.date === today) ?? null, [myLogs, today]);
  const [restBusy, setRestBusy] = useState(false);
  const restProps = activeGroupId && myUid
    ? {
        resting: !!restLog,
        onRest: async () => {
          if (restBusy || restLog) return;
          setRestBusy(true);
          try { await addRestLog({ groupId: activeGroupId, uid: myUid, date: today }); } catch { /* non-fatal */ }
          setRestBusy(false);
        },
        onUndo: async () => {
          if (restBusy || !restLog) return;
          setRestBusy(true);
          try { await deleteGroupLogById(restLog.groupId, restLog.id, { tombstone: false }); } catch { /* non-fatal */ }
          setRestBusy(false);
        },
      }
    : undefined;
  const team = useMemo(
    () => buildTeamToday({ memberUids, publicUsers, canSee, myUid, logs, today, streakRule, pastCutoff, currentWeekId: weekId }),
    [memberUids, publicUsers, canSee, myUid, logs, today, streakRule, pastCutoff, weekId],
  );
  const preview = useMemo(
    () => buildLeaderboardPreview({ memberUids, publicUsers, canSee, myUid, limit: 3, weekDeltas }),
    [memberUids, publicUsers, canSee, myUid, weekDeltas],
  );

  if (!user) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.textSecondary }}>You must be signed in.</Text>
      </View>
    );
  }

  // Name resolution order: live -> last-known (disk cache) -> NOTHING.
  // Never fall back to `uid.slice(0,6)` here: greeting a user with their own
  // database key on every cold start is worse than an unnamed greeting.
  const liveName = publicUsers[myUid]?.displayName ?? myProfile?.displayName ?? null;
  rememberDisplayName(myUid, liveName);
  const resolvedName = liveName ?? getCachedDisplayName(myUid);
  const userName = resolvedName ? friendlyNameFromDisplayName(resolvedName, undefined) : '';
  const greeting = greetingFor(now.getHours());
  const greetingLine = userName ? `${greeting}, ${userName}.` : `${greeting}.`;
  const myFpRaw = publicUsers[myUid]?.mmrPublic;
  const myFp = typeof myFpRaw === 'number' ? Math.round(myFpRaw) : null;
  const standing = useMemo(() => {
    if (myFp == null) return null;
    const band = bandForMMR(myFp);
    const i = BANDS.indexOf(band);
    const next = i >= 0 && i < BANDS.length - 1 ? BANDS[i + 1] : null;
    if (!next || !Number.isFinite(band.max)) return { progress: 1, toNext: 0, nextLabel: null as string | null };
    const size = band.max - band.min + 1;
    const inBand = Math.max(0, myFp - band.min);
    return {
      progress: inBand / size,
      toNext: Math.max(0, size - inBand),
      nextLabel: `${next.tier}${next.division ? ` ${ROMAN_DIV[next.division]}` : ''}`,
    };
  }, [myFp]);

  // No active group: the checklist/log flow can't work (logs live under a
  // group), so show a "find your crew" state instead of dead buttons.
  // CRITICAL: only once the stored id AND the groups list have loaded —
  // otherwise every launch flashes this at members for a beat.
  if (!activeGroupId && (!activeGroupReady || !groupsLoaded)) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: 56, paddingBottom: 32 }}>
        <Text numberOfLines={1} style={{ fontSize: 14, color: colors.textSecondary }}>
          {`${greetingLine.replace(/\.$/, '')}. ${dateLabel(now)}.`}
        </Text>
      </ScrollView>
    );
  }
  if (!activeGroupId) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: 56, paddingBottom: 32 }}>
        <Text numberOfLines={1} style={{ fontSize: 14, color: colors.textSecondary }}>
          {`${greetingLine.replace(/\.$/, '')}. ${dateLabel(now)}.`}
        </Text>
        {/* No group yet: notifications are how the daily "start a group"
            reminder reaches them, so ask here too. */}
        <View style={{ marginTop: 20 }}>
          <NotificationPromptCard />
        </View>
        <View
          style={{
            marginTop: 8,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.borderCard,
            borderRadius: 16,
            padding: spacing.lg,
            alignItems: 'center',
          }}
        >
          <Icon source="account-group" size={40} color={colors.primary} />
          <Text style={{ color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginTop: 12 }}>Find your people</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center', marginTop: 6, lineHeight: 20 }}>
            Nobody left behind. Join with a code from a friend, or start a group and bring them in.
          </Text>
          <PressableScale
            onPress={onJoinGroup ?? (() => {})}
            accessibilityRole="button"
            style={{ alignSelf: 'stretch', marginTop: 18, height: 48, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: colors.onPrimary, fontSize: 15, fontWeight: '700' }}>Join with a code</Text>
          </PressableScale>
          <PressableScale
            onPress={onCreateGroup ?? (() => {})}
            accessibilityRole="button"
            style={{ alignSelf: 'stretch', marginTop: 10, height: 48, borderRadius: 12, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '600' }}>Create a group</Text>
          </PressableScale>
        </View>
      </ScrollView>
    );
  }
  // Group selected but its doc/members haven't arrived yet: hold a calm
  // greeting-only frame instead of painting the header with an empty body
  // that pops in piecewise ("BPM (blank)" launch flash).
  if (!group || memberUids.length === 0) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: 56, paddingBottom: 32 }}>
        <Text numberOfLines={1} style={{ fontSize: 14, color: colors.textSecondary }}>
          {`${greetingLine.replace(/\.$/, '')}. ${dateLabel(now)}.`}
        </Text>
      </ScrollView>
    );
  }

  // Same treatment for the group name — cached value beats "Your group".
  rememberGroupName(activeGroupId, group?.name ?? null);
  const groupName = group?.name ?? getCachedGroupName(activeGroupId) ?? 'Your group';

  const rankTier = asTier(publicUsers[myUid]?.rankTierPublic);
  const rankDivision = typeof publicUsers[myUid]?.rankDivisionPublic === 'number' ? publicUsers[myUid]?.rankDivisionPublic : null;
  const myMember = team.members.find((m) => m.uid === myUid);
  const myGroupItem = groups.find((g) => g.groupId === activeGroupId);
  const myInviteCode = inviteCodeOf(myGroupItem);
  const myStreak = myMember?.streakDays ?? 0;

  // Long-press a teammate on the rail to fire a quick cheer. Deduped per-session
  // so you can't spam the same person; the recipient sees it in-app + as a push.
  // Long-press a teammate on the rail -> pick which hype to send.
  const onCheer = (uid: string) => {
    if (!myUid || uid === myUid) return;
    const target = team.members.find((m) => m.uid === uid);
    setHypeTarget({ uid, name: target?.name ?? 'your teammate' });
  };

  const sendHype = (h: Hype) => {
    const target = hypeTarget;
    setHypeTarget(null);
    if (!target || !myUid) return;
    void enqueueSocialPush({ toUid: target.uid, fromUid: myUid, fromName: userName, type: h.kind, hypeId: h.id }).catch(() => {});
    setCheeredToday((prev) => new Set(prev).add(target.uid));
    setCheerSnack(`${h.emoji} sent to ${target.name}`);
  };

  return (
    <PromptSlotProvider key={activeGroupId} ready={featured !== undefined && challengeLive}>
    <View style={{ flex: 1, backgroundColor: colors.background }}>
    <RankWash tier={rankTier} />
    <ScrollView
      style={{ flex: 1, marginTop: insets.top }}
      // Same on-screen spot for the header as before (56 from the top edge).
      contentContainerStyle={{ padding: spacing.lg, paddingTop: Math.max(spacing.sm, 56 - insets.top), paddingBottom: 32 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void onPullRefresh()}
          tintColor={colors.primary}
          colors={[colors.primary]}
          progressBackgroundColor={colors.surface}
        />
      }
    >
      <TodayHeader
        groupName={groupName}
        groupLogoURL={group?.logoURL ?? null}
        userName={userName}
        dateLabel={dateLabel(now)}
        greeting={greetingFor(now.getHours())}
        verdict={verdict}
        unreadChat={hasUnreadChat ? 1 : 0}
        unreadCount={unreadActivity}
        onSwitchGroup={onSwitchGroup ?? (() => {})}
        onChat={onChat ?? (() => {})}
        onBell={onBell ?? (() => {})}
      />
      <FpExplainerSheet visible={fpExplainer} onClose={() => setFpExplainer(false)} />
      <FullDisplay ready={homeFresh} />
      <View style={{ height: 14 }} />
      {/* "Your 2026" leads the screen for the two weeks it is open. */}
      <YearRecapCard uid={myUid} />
      {/* Standing strip: rank is the headline, the bar shows the gap to the
          next division, the streak gets its own line. Flat tier, no card.
          Tap the rank block for the FP explainer. */}
      <PressableScale onPress={() => setFpExplainer(true)} accessibilityRole="button" accessibilityLabel="How Fitness Points work">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {rankTier ? <RankEmblem tier={rankTier} inline size={34} /> : null}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[typography.displayTitle, { fontSize: 58, lineHeight: 60, flexShrink: 1, color: rankTier ? colors.textPrimary : colors.textMuted }]}
          >
            {rankTier ? `${rankTier}${rankDivision ? ` ${ROMAN_DIV[rankDivision]}` : ''}` : 'Unranked'}
          </Text>
        </View>
        {standing ? (
          <View style={{ marginTop: 12 }}>
            <ProgressBar progress={standing.progress} height={6} backgroundColor={colors.track} />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 8 }}>
          {myFp != null ? (
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
              <AnimatedNumber value={myFp} style={[typography.stat, { color: colors.onWash }]} />
              <Text style={[typography.stat, { color: colors.onWash }]}>FP</Text>
            </View>
          ) : <View />}
          {standing?.nextLabel ? (
            <Text style={[typography.stat, { color: colors.onWash }]}>{`${standing.toNext} to ${standing.nextLabel}`}</Text>
          ) : null}
        </View>
      </PressableScale>
      <View style={{ height: 1, backgroundColor: colors.divider, marginTop: 14, marginBottom: 12 }} />
      {(() => {
        const atRisk = (myMember?.atRisk ?? false) && myStreak > 0;
        const streakColor = myStreak === 0 ? colors.textMuted : atRisk ? colors.danger : colors.success;
        return (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 18 }}>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
              accessibilityLabel={atRisk ? `${myStreak} day streak, log today to keep it` : `${myStreak} day streak`}
            >
              <Icon source="fire" size={22} color={streakColor} />
              <Text style={[typography.cardTitle, { fontSize: 26, lineHeight: 28, color: streakColor }]}>
                {myStreak === 0 ? 'No streak yet' : `${myStreak} day streak`}
              </Text>
            </View>
            {atRisk ? (
              <Text style={[typography.stat, { color: colors.danger }]}>Log to keep it</Text>
            ) : fpTrend ? (
              <Text style={[typography.stat, { color: fpTrend.value > 0 ? colors.success : colors.danger }]}>
                {`${fpTrend.value > 0 ? '+' : ''}${fpTrend.value} ${fpTrend.label}`}
              </Text>
            ) : null}
          </View>
        );
      })()}
      <TodaysLogCard checklist={checklist} onLog={onOpenLog ?? (() => {})} onOpenEntries={setEntriesItem} active={isFocused} aside={<SyncStatus uid={myUid} />} rest={restProps} />
      <TeamTodayRail team={team} onMemberPress={onOpenMember ?? (() => {})} onMemberLongPress={onCheer} />
      {/* Prompts and promos sit below the log card and team rail. Each loads
          on its own and mounts late; above the log card, every one that
          appeared shoved it down a step. */}
      <View style={{ height: 20 }} />
      {/* A group of one: the invite goes right under the empty team rail,
          ahead of every other prompt. Nothing else matters more yet. */}
      {memberUids.length < 2 && myInviteCode ? (
        <InviteFirstCard uid={myUid} groupId={activeGroupId} groupName={groupName} joinCode={myInviteCode} />
      ) : null}
      <WeeklyRecapBanner onOpen={onOpenWeeklyRecap ?? (() => {})} />
      <UpdateBanner />
      {/* A weight goal that finished or ran out of time: scoring waits on the
          answer, so it goes ahead of the setup and growth cards. */}
      <GoalReachedCard />
      <GoalDeadlineCard />
      {/* Everything below that asks for something shares one slot, so Today
          never stacks asks. January Lockdown stays mounted across the join so
          its lock can finish closing after the write lands. */}
      <LockdownCard
        key={activeGroupId}
        offer={lockdownOffer}
        challenge={!lockdownOffer && challenge?.eventId && challengeInfo ? challenge : null}
        progress={!lockdownOffer && challenge?.eventId ? challengeInfo : null}
        isAdmin={myGroupItem?.role === 'admin'}
        groupId={activeGroupId}
        groupName={groupName}
        uid={myUid}
        onOpen={onOpenChallenge ?? (() => {})}
        onAskChat={onChat ?? (() => {})}
      />
      <JanuaryGoalCard uid={myUid} goals={myGoals} today={today} weekId={weekId} />
      <NotificationPromptCard />
      <SetupChecklistCard />
      {/* Growth: a real group with no challenge gives its admin a "start one"
          prompt, unless the app-wide challenge is on offer. */}
      {!lockdownOffer && memberUids.length >= 2 && challengeLoaded && !challenge && myGroupItem?.role === 'admin' ? (
        <ChallengeStartCard groupId={activeGroupId} groupName={groupName} onStart={onOpenChallenge ?? (() => {})} />
      ) : null}
      <ContestCard uid={myUid} groupName={groupName} joinCode={myInviteCode} />
      <InviterPrompt
        uid={myUid}
        groupId={activeGroupId}
        groupName={groupName}
        people={team.members.filter((m) => m.uid !== myUid).map((m) => ({ uid: m.uid, name: m.name, photoURL: m.photoURL }))}
      />
      {/* Weekly signing is switched off (Jake, 2026-10-25: little use, adds
          noise). Flip SIGNING_ENABLED to bring the card back; data is kept. */}
      {SIGNING_ENABLED ? <SignWeekCard memberUids={memberUids} publicUsers={publicUsers} canSee={canSee} /> : null}
      <TargetReviewCard />
      {challenge && challengeInfo && !challenge.eventId ? (
        <PressableScale
          onPress={onOpenChallenge ?? (() => {})}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            marginBottom: 16,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.borderCard,
            borderRadius: 14,
            paddingHorizontal: 14,
            paddingVertical: 12,
          }}
        >
          <Icon source="flag-checkered" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '700' }}>{challenge.name}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 1 }}>
              {challengeInfo.phase === 'upcoming'
                ? `Starts ${new Date(`${challengeInfo.startDate}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`
                : challengeInfo.phase === 'ended'
                  ? 'Ended. See the standings.'
                  : `Week ${challengeInfo.week} of ${challengeInfo.total}`}
            </Text>
          </View>
          <Icon source="chevron-right" size={20} color={colors.textMuted} />
        </PressableScale>
      ) : null}

      <VacationCard uid={myUid} myLogDates={myLogs.map((l) => l.date)} />
      <LeaderboardPreviewCard rows={preview} onViewAll={onViewLeaderboard ?? (() => {})} />

      <TodayEntriesSheet
        item={entriesItem}
        onClose={() => setEntriesItem(null)}
        onEdit={(entry) => { setEntriesItem(null); onEditEntry?.(entry); }}
        onDelete={async (entry) => {
          const gid = entry.groupId ?? activeGroupId;
          if (gid) {
            try {
              await deleteGroupLogById(gid, entry.logId);
              notifyLogsChanged(); // re-settle banked FP without save-side effects (toast, reminder-clear)
            } catch { /* non-fatal */ }
          }
          setEntriesItem(null);
        }}
        onAdd={(type) => { setEntriesItem(null); onOpenLog?.(type); }}
      />
    </ScrollView>
    </View>
    <HypePickerSheet
      visible={!!hypeTarget}
      targetName={hypeTarget?.name}
      allowNudges={hypeTarget ? publicUsers[hypeTarget.uid]?.allowNudges === true : false}
      onPick={sendHype}
      onClose={() => setHypeTarget(null)}
    />
    <Snackbar visible={!!cheerSnack} onDismiss={() => setCheerSnack(null)} duration={2200}>
      {cheerSnack ?? ''}
    </Snackbar>
    </PromptSlotProvider>
  );
}
