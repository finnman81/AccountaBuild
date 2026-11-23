import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, TouchableOpacity, View } from 'react-native';
import { Icon } from 'react-native-paper';
import * as Haptics from 'expo-haptics';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';

import Screen from '../components/layout/Screen';
import Card from '../components/ui/Card';
import AppText from '../components/ui/AppText';
import NavList from '../components/ui/NavList';
import { AuthContext } from '../store/AuthContext';
import { subscribeMyProfile } from '../services/profile';
import { db } from '../firebase/firebase';
import { formatHeightInches, formatMinutesHM, formatWeightForUnits } from '../utils/formatters';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { subscribeGroupLogsSince, daysAgoYYYYMMDD, type GroupLog } from '../services/logs';
import type { RootStackParamList, ProfileStackParamList } from '../navigation/types';
import { DEFAULT_TZ, isoWeekIdInTz, yyyyMmDdInTz } from '../mmr/time';
import { displayStreak } from '../viewmodels/today';
import { shieldedWeekIds } from '../services/hibernation';
import { subscribePublicUsers, type PublicUser } from '../services/publicUsers';
import { formatYYYYMMDDLocal } from '../utils/dates';
import { subscribeMyMmrState, type MmrState } from '../services/mmrState';
import { getHydrated, setHydrated } from '../services/hydrationCache';
import { recomputeMyMmr } from '../services/mmrRecompute';
import { subscribeLatestMmrWeeklySummary, type MmrWeeklySummary } from '../services/mmrWeekly';
import { subscribeMyBadges, type EarnedBadge } from '../services/mmrBadges';
import { ensureGlobalSeasonDoc } from '../services/mmrGlobalSeasons';
import { subscribeMyMmrProjection, type MmrProjection } from '../services/mmrProjection';
import { subscribeMyMmrGoals } from '../services/mmrGoals';
import RankHeroCard from '../components/profile/RankHeroCard';
import WeeklyTrajectoryCard from '../components/profile/WeeklyTrajectoryCard';
import RiskBanner from '../components/profile/RiskBanner';
import ConsistencyStrip from '../components/profile/ConsistencyStrip';
import TrendPreviewSparkline from '../components/profile/TrendPreviewSparkline';
import RankDetailsModal from '../components/profile/RankDetailsModal';
import ProjectionDetailsModal from '../components/profile/ProjectionDetailsModal';
import { useEased } from '../hooks/useCached';
import { colors, spacing } from '../theme';

function weekStartMondayLocal() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const day = d.getDay(); // 0 = Sunday
  const offset = (day + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - offset);
  return d;
}

function parseYYYYMMDDLocal(dateYYYYMMDD: string) {
  return new Date(`${dateYYYYMMDD}T00:00:00`);
}

export default function ProfileScreen() {
  const { user, logout } = useContext(AuthContext);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList & ProfileStackParamList>>();
  const { activeGroupId } = useActiveGroup();

  const [profile, setProfile] = useState<any | null>(null);
  // MmrState is pure primitives and gates the rank hero card — cache it so the
  // Profile tab shows your rank/streak immediately instead of an empty hero
  // while the user doc loads (measured p95 ~4.2s before caching).
  const [mmrState, setMmrState] = useState<MmrState | null>(
    () => (user?.uid ? getHydrated<MmrState>(`mmrState:${user.uid}`) ?? null : null),
  );
  const [mmrError, setMmrError] = useState<string | null>(null);
  const [mmrBusy, setMmrBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [latestWeekly, setLatestWeekly] = useState<MmrWeeklySummary | null>(null);
  const [badges, setBadges] = useState<EarnedBadge[]>([]);
  const [projection, setProjection] = useState<MmrProjection | null>(null);

  const [weightEntries, setWeightEntries] = useState<{ date: string; weight: number; tsMs: number | null }[]>([]);
  const [weekWorkoutDays, setWeekWorkoutDays] = useState<number[]>(Array(7).fill(0)); // circles
  const [weekMinutes, setWeekMinutes] = useState(0);
  const [group, setGroup] = useState<{ streakRule?: 'workout' | 'any'; name?: string } | null>(null);
  const [groupLogs, setGroupLogs] = useState<GroupLog[]>([]);
  // My public mirror: carries the shielded weeks (vacation/hibernation) and
  // the accurate self-streak (streakMirror.ts) the 14-day feed can't see.
  const [myPub, setMyPub] = useState<PublicUser | null>(
    () => (user?.uid && activeGroupId ? getHydrated<Record<string, PublicUser>>(`publicUsers:${activeGroupId}`)?.[user.uid] ?? null : null),
  );
  const [rankDetailsVisible, setRankDetailsVisible] = useState(false);
  const [projectionDetailsVisible, setProjectionDetailsVisible] = useState(false);
  const [mmrGoals, setMmrGoals] = useState<Record<string, any>>({});

  useEffect(() => {
    if (!user) return;
    return subscribeMyProfile(user.uid, (p) => setProfile(p));
  }, [user]);

  useEffect(() => {
    if (!user?.uid) return;
    const uid = user.uid;
    return subscribePublicUsers([uid], (m) => setMyPub(m[uid] ?? null));
  }, [user?.uid]);

  const [mmrStateLoaded, setMmrStateLoaded] = useState(false);
  useEffect(() => {
    if (!user) return;
    return subscribeMyMmrState(user.uid, (s) => {
      if (s) setHydrated(`mmrState:${user.uid}`, s);
      setMmrState(s);
      setMmrStateLoaded(true);
    });
  }, [user]);

  useEffect(() => {
    if (!user) return;
    return subscribeLatestMmrWeeklySummary(user.uid, setLatestWeekly);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    return subscribeMyBadges(user.uid, setBadges);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    return subscribeMyMmrProjection(user.uid, setProjection);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    return subscribeMyMmrGoals(user.uid, setMmrGoals);
  }, [user]);

  useEffect(() => {
    if (!user?.uid) return;
    if (!mmrState?.currentSeasonId) return;
    // Best-effort initialize global season doc for countdown UI.
    void ensureGlobalSeasonDoc(user.uid, mmrState.currentSeasonId).catch(() => {});
  }, [mmrState?.currentSeasonId, user?.uid]);

  const didAutoCatchUpRef = useRef(false);
  useEffect(() => {
    // Wait for the FIRST mmrState snapshot before deciding anything — the old
    // version ran while state was still null-because-loading, so the catch-up
    // compute fired on EVERY Profile open and churned values under the user's
    // eyes (the "score flashes" complaint). Once loaded:
    //  - state current for this ISO week -> nothing to do (the server compute
    //    refreshes everyone every 6h; Profile doesn't need its own pass)
    //  - state missing (brand-new user) or behind -> run the idempotent
    //    catch-up, which also seeds STARTING_MMR for never-computed users.
    if (!user || !mmrStateLoaded) return;
    if (didAutoCatchUpRef.current) return;
    if (mmrBusy || refreshing) return;

    didAutoCatchUpRef.current = true;
    const currentWeekId = isoWeekIdInTz(new Date(), DEFAULT_TZ);
    if (mmrState && mmrState.lastWeekIdUpdated === currentWeekId) return;

    setMmrError(null);
    setMmrBusy(true);
    // Server-side since 2026-07-22: one callable does season rollover + the
    // idempotent catch-up walk (the on-device scorer is gone).
    void recomputeMyMmr('catchup')
      .catch((err) => {
        console.error('[MMR Auto-Update Error]', err);
        const errorMessage = err instanceof Error ? err.message : String(err);
        setMmrError(`Failed to update MMR: ${errorMessage}`);
      })
      .finally(() => setMmrBusy(false));
  }, [mmrBusy, mmrState, mmrStateLoaded, refreshing, user]);

  useEffect(() => {
    if (!user) return;
    const ref = query(collection(db, 'users', user.uid, 'weights'), orderBy('ts', 'desc'), limit(14));
    return onSnapshot(ref, (snap) => {
      const items = snap.docs
        .map((d) => {
          const data = d.data() as any;
          const w = Number(data?.weight);
          const date = String(data?.date ?? '');
          const ms = typeof data?.ts?.toMillis === 'function' ? data.ts.toMillis() : null;
          if (!Number.isFinite(w) || w <= 0 || !date) return null;
          return { date, weight: w, tsMs: ms as number | null };
        })
        .filter(Boolean) as { date: string; weight: number; tsMs: number | null }[];
      setWeightEntries(items.reverse()); // oldest -> newest for chart
    });
  }, [user]);

  const weekDates = useMemo(() => {
    const out: string[] = [];
    const start = weekStartMondayLocal();
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      out.push(formatYYYYMMDDLocal(d));
    }
    return out;
  }, []);

  const calorieTotalsByDate = useMemo(() => {
    if (!user) return {} as Record<string, number>;
    const weekStart = weekStartMondayLocal();
    const totals: Record<string, number> = {};
    
    // Check all group logs for calorie entries by this user
    for (const l of groupLogs) {
      if (l.uid !== user.uid || l.type !== 'calories') continue;
      const dt = parseYYYYMMDDLocal(l.date);
      if (Number.isNaN(dt.valueOf()) || dt < weekStart) continue;
      const cals = Number((l.payload as any)?.calories);
      if (!Number.isFinite(cals) || cals <= 0) continue;
      totals[l.date] = (totals[l.date] ?? 0) + cals;
    }
    return totals;
  }, [groupLogs, user]);

  useEffect(() => {
    if (!user || !activeGroupId) {
      setWeekWorkoutDays(Array(7).fill(0));
      setWeekMinutes(0);
      return;
    }
    const weekStart = weekStartMondayLocal();
    const seen = new Set<string>();
    let total = 0;
    
    // Count workouts from group logs only (workout type)
    for (const l of groupLogs) {
      if (l.uid !== user.uid || l.type !== 'workout') continue;
      const dt = parseYYYYMMDDLocal(l.date);
      if (Number.isNaN(dt.valueOf()) || dt < weekStart) continue;
      seen.add(l.date);
      const mins = Number((l.payload as any)?.durationMinutes);
      if (Number.isFinite(mins) && mins > 0) total += mins;
    }
    
    const days = Array(7).fill(0);
    for (const dateStr of seen.values()) {
      const dt = parseYYYYMMDDLocal(dateStr);
      const idx = dt.getDay();
      days[idx] = 1;
    }
    setWeekWorkoutDays(days);
    setWeekMinutes(Math.round(total));
  }, [user, activeGroupId, groupLogs]);

  useEffect(() => {
    if (!activeGroupId) {
      setGroup(null);
      return;
    }
    return onSnapshot(doc(db, 'groups', activeGroupId), (snap) => {
      setGroup(snap.exists() ? ((snap.data() as any) ?? null) : null);
    });
  }, [activeGroupId]);

  useEffect(() => {
    if (!activeGroupId) {
      setGroupLogs([]);
      return;
    }
    return subscribeGroupLogsSince(activeGroupId, daysAgoYYYYMMDD(14), (items) => setGroupLogs(items));
  }, [activeGroupId]);

  const streakRule = (group?.streakRule ?? 'any') as 'workout' | 'any';
  const dailyStreak = useMemo(() => {
    if (!user?.uid) return 0;
    // Same blend as the Today rail: the 14-day feed caps a long streak at ~15,
    // the self-reported mirror corrects it.
    return displayStreak({
      logs: groupLogs,
      uid: user.uid,
      today: yyyyMmDdInTz(new Date(), DEFAULT_TZ),
      streakRule,
      targets: {
        workout: Number(profile?.workoutsPerWeek ?? 0),
        calories: Number(profile?.logCaloriesDaysPerWeek ?? 0),
        weight: Number(profile?.logWeightDaysPerWeek ?? 0),
      },
      shieldedWeeks: shieldedWeekIds(myPub),
      goalLog: myPub?.goalLog,
      mirror: myPub?.streakDaysPublic,
      mirrorUpdatedAtMs: myPub?.streakDaysUpdatedAtMs,
    });
  }, [groupLogs, user?.uid, streakRule, profile?.workoutsPerWeek, profile?.logCaloriesDaysPerWeek, profile?.logWeightDaysPerWeek, myPub]);

  const weekStreak = useMemo(() => {
    if (!user) return Array(7).fill(0);
    if (!activeGroupId) return Array(7).fill(0);
    const weekStart = weekStartMondayLocal();
    const allowed = streakRule === 'any' ? new Set(['workout', 'calories', 'weight', 'photo']) : new Set(['workout']);
    const dateSet = new Set<string>();
    for (const l of groupLogs) {
      if (l.uid !== user.uid) continue;
      if (!allowed.has(l.type)) continue;
      const dt = parseYYYYMMDDLocal(l.date);
      if (Number.isNaN(dt.valueOf()) || dt < weekStart) continue;
      dateSet.add(l.date);
    }
    const days = Array(7).fill(0);
    for (const dateStr of dateSet.values()) {
      const dt = parseYYYYMMDDLocal(dateStr);
      days[dt.getDay()] = 1;
    }
    return days;
  }, [activeGroupId, groupLogs, streakRule, user]);

  const weekStreakCount = useMemo(() => weekStreak.reduce((a, b) => a + b, 0), [weekStreak]);

  // Weight chart should be "one point per day" (latest entry that day).
  // Users can log weight multiple times in a day; plotting duplicates makes the chart/labels confusing.
  const dailyWeightEntries = useMemo(() => {
    const byDate: Record<string, { date: string; weight: number; tsMs: number | null }> = {};
    for (const e of weightEntries) {
      const prev = byDate[e.date];
      // If the newest entry is still pending serverTimestamp, tsMs can be null.
      // Treat null as "newest" so same-day updates show immediately.
      const prevMs = prev?.tsMs ?? -1;
      const nextMs = e.tsMs ?? Number.MAX_SAFE_INTEGER;
      if (!prev || nextMs >= prevMs) byDate[e.date] = e;
    }
    return Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
  }, [weightEntries]);

  const weightSeries = useMemo(() => dailyWeightEntries.map((e) => e.weight), [dailyWeightEntries]);

  // Calculate weight delta for sparkline (first vs last of last 7 days)
  const weightDelta = useMemo(() => {
    if (dailyWeightEntries.length < 2) return null;
    const last7 = dailyWeightEntries.slice(-7);
    if (last7.length < 2) return null;
    const first = last7[0].weight;
    const last = last7[last7.length - 1].weight;
    return last - first;
  }, [dailyWeightEntries]);
  useEased(`${dailyStreak}|${weekStreakCount}|${weightSeries.length}|${JSON.stringify(weightDelta)}`);

  const dailyCalorieGoal = Number(profile?.dailyCalorieGoal ?? 0);
  const calorieDayDots = useMemo(() => {
    return weekDates.map((d) => {
      const total = calorieTotalsByDate[d] ?? 0;
      return total > 0 ? 1 : 0;
    });
  }, [calorieTotalsByDate, weekDates]);

  const calorieDaysLogged = useMemo(
    () => calorieDayDots.reduce((sum: number, v: number) => sum + (v ? 1 : 0), 0),
    [calorieDayDots],
  );

  if (!user) {
    return (
      <Screen>
        <AppText variant="body" color="primary">You must be signed in.</AppText>
      </Screen>
    );
  }

  const photoURL = String(profile?.photoURL ?? '').trim() || null;
  const name = String(profile?.displayName ?? user.displayName ?? user.email ?? 'You');

  // The goal weight comes from the goal in play, not from a copy on the profile.
  const activeWeightGoal = ['weightLoss', 'weightGain'].map((id) => mmrGoals[id]).find((g) => g?.status === 'active');
  const goalWeightLb = Number(activeWeightGoal?.goalWeight) > 0 ? Number(activeWeightGoal.goalWeight) : null;
  const statItems = [
    { key: 'weightCurrent', label: 'Current weight', value: profile?.weightCurrent == null ? '-' : formatWeightForUnits(profile.weightCurrent, profile?.units), focusField: 'weightCurrent' as const },
    { key: 'weightGoal', label: 'Goal weight', value: goalWeightLb == null ? '-' : formatWeightForUnits(goalWeightLb, profile?.units), focusField: 'weightGoal' as const },
    { key: 'height', label: 'Height', value: profile?.height == null ? '-' : formatHeightInches(profile.height), focusField: 'height' as const },
    { key: 'age', label: 'Age', value: profile?.age == null ? '-' : String(profile.age), focusField: 'age' as const },
  ];
  // Weight tiles only for people who track weight: an active weight goal, or
  // a weight on file. Otherwise they're two permanent dashes.
  const tracksWeight =
    ['weightLoss', 'weightGain'].some((id) => mmrGoals[id]?.status === 'active') || profile?.weightCurrent != null;
  const visibleStats = statItems.filter((s) => tracksWeight || (s.key !== 'weightCurrent' && s.key !== 'weightGoal'));
  const statRows = [visibleStats.slice(0, 2), visibleStats.slice(2, 4)].filter((r) => r.length);

  const prevWeekStreakRef = useRef<number[]>(Array(7).fill(0));
  const circleAnim = useRef(Array.from({ length: 7 }, () => new Animated.Value(1))).current;

  useEffect(() => {
    const prev = prevWeekStreakRef.current;
    const next = weekStreak;
    const newlyFilledIdx = next.findIndex((v, idx) => v === 1 && prev[idx] === 0);
    prevWeekStreakRef.current = next;
    if (newlyFilledIdx >= 0) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      Animated.sequence([
        Animated.timing(circleAnim[newlyFilledIdx], { toValue: 1.15, duration: 140, useNativeDriver: true }),
        Animated.timing(circleAnim[newlyFilledIdx], { toValue: 1, duration: 140, useNativeDriver: true }),
      ]).start();
    }
  }, [circleAnim, weekStreak]);

  return (
    <Screen
      scroll
      refreshing={refreshing}
      onRefresh={() => {
        if (!user) return;
        setMmrError(null);
        setRefreshing(true);
        void recomputeMyMmr('catchup')
          .catch((err) => {
            console.error('[MMR Refresh Error]', err);
            const errorMessage = err instanceof Error ? err.message : String(err);
            setMmrError(`Failed to refresh MMR: ${errorMessage}`);
          })
          .finally(() => setRefreshing(false));
      }}
    >
      <Card>
        <View style={{ alignItems: 'center' }}>
          <View
            style={{
              padding: 4,
              borderRadius: 24,
              borderWidth: 2,
              borderColor: colors.primary,
            }}
          >
            {photoURL ? (
              <Image
                source={{ uri: photoURL }}
                style={{ width: 112, height: 112, borderRadius: 20, backgroundColor: '#111' }}
                resizeMode="cover"
              />
            ) : (
              <View
                style={{
                  width: 112,
                  height: 112,
                  borderRadius: 20,
                  backgroundColor: colors.surface2,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <AppText variant="pageTitle" color="primary">{name.slice(0, 2).toUpperCase()}</AppText>
              </View>
            )}
            <TouchableOpacity
              style={{
                position: 'absolute',
                right: -6,
                bottom: -6,
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: colors.surface2,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              onPress={() => nav.navigate('EditProfile', undefined)}
            >
              <Icon source="pencil" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <View style={{ height: 12 }} />
          <AppText variant="pageTitle" color="primary">{name}</AppText>
        </View>
      </Card>

      <View style={{ height: spacing.base }} />

      {/* Section 1: Rank Header */}
      <RankHeroCard
        mmrState={mmrState}
        onPress={() => setRankDetailsVisible(true)}
        onViewLeaderboard={
          activeGroupId
            ? () => {
                nav.navigate('MainTabs' as any, {
                  screen: 'HomeTab',
                  params: { screen: 'Leaderboard', initial: false, params: { groupId: activeGroupId } },
                } as any);
              }
            : undefined
        }
      />

      {mmrError ? (
        <>
          <View style={{ height: spacing.sm }} />
          <Card>
            <AppText variant="body" color="danger">{mmrError}</AppText>
          </Card>
        </>
      ) : null}

      <View style={{ height: spacing.base }} />

      {/* Section 2: Weekly Trajectory */}
      <WeeklyTrajectoryCard
        projection={projection}
        dailyStreak={dailyStreak}
        onViewDetails={() => setProjectionDetailsVisible(true)}
      />

      <View style={{ height: spacing.base }} />

      {/* Section 3: Risk / Safety State */}
      <RiskBanner mmrState={mmrState} latestWeekly={latestWeekly} projection={projection} />

      <View style={{ height: spacing.base }} />

      {/* Section 4: Consistency */}
      <ConsistencyStrip
        title="Workouts"
        activeDays={weekWorkoutDays.reduce((sum, v) => sum + v, 0)}
        totalDays={7}
        streakDots={[weekWorkoutDays[1], weekWorkoutDays[2], weekWorkoutDays[3], weekWorkoutDays[4], weekWorkoutDays[5], weekWorkoutDays[6], weekWorkoutDays[0]]} // Reorder: Monday first
        countLabel="active days"
        footerText={`Total time this week: ${formatMinutesHM(weekMinutes)}`}
        onPress={() => {
          nav.navigate('MainTabs' as any, {
            screen: 'ProgressTab',
            params: { screen: 'Progress' },
          } as any);
        }}
      />

      <View style={{ height: spacing.base }} />

      {/* Section 5: Calorie Goals (only show if calories goal is enabled) */}
      {(mmrGoals.calorieDays?.status ?? 'active') === 'active' && (
        <>
          <ConsistencyStrip
            title="Calorie goals"
            activeDays={calorieDaysLogged}
            totalDays={7}
            streakDots={calorieDayDots}
            countLabel="days logged"
          />
          <View style={{ height: spacing.base }} />
        </>
      )}

      <View style={{ height: spacing.base }} />

      <Card>
        <AppText variant="rowTitle" color="primary" style={{ marginBottom: spacing.md }}>Stats</AppText>
        {statRows.map((row, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 12, marginTop: i ? 12 : 0 }}>
            {row.map((s) => (
              <TouchableOpacity
                key={s.key}
                style={{ flex: 1 }}
                onPress={() => (s.key === 'weightGoal' ? nav.navigate('WeightGoal') : nav.navigate('EditProfile', { focusField: s.focusField }))}
              >
                <View style={{ borderRadius: 16, padding: 14, backgroundColor: colors.surface2, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.04)' }}>
                  <AppText variant="label" color="secondary">
                    {s.label}
                  </AppText>
                  <AppText variant="numberMd" color="primary" style={{ marginTop: 4 }}>
                    {s.value}
                  </AppText>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ))}
      </Card>

      <View style={{ height: 16 }} />

      <Card>
        <AppText variant="rowTitle" color="primary" style={{ marginBottom: spacing.sm }}>Profile & progress</AppText>
        <View style={{ marginHorizontal: -spacing.base }}>
          <NavList
            items={[
              { title: 'My stats', icon: 'chart-line', onPress: () => (nav as any).navigate('MainTabs', { screen: 'ProgressTab', params: { screen: 'MyStats' } }) },
              { title: 'Goals', icon: 'target', onPress: () => nav.navigate('MMRGoals') },
              { title: 'Notifications', icon: 'bell-outline', onPress: () => (nav as any).navigate('Notifications') },
              { title: 'Season history', icon: 'trophy', onPress: () => (nav as any).navigate('SeasonHistory') },
              { title: 'FP history', icon: 'chart-line', onPress: () => (nav as any).navigate('MMRHistory') },
              { title: 'Health sync', icon: 'heart-pulse', onPress: () => (nav as any).navigate('HealthSettings') },
              { title: 'Settings', icon: 'cog', onPress: () => (nav as any).navigate('Settings') },
            ]}
          />
        </View>
      </Card>

      {/* Modals */}
      <RankDetailsModal
        visible={rankDetailsVisible}
        mmrState={mmrState}
        badges={badges}
        onDismiss={() => setRankDetailsVisible(false)}
      />
      <ProjectionDetailsModal
        visible={projectionDetailsVisible}
        projection={projection}
        onDismiss={() => setProjectionDetailsVisible(false)}
      />
    </Screen>
  );
}


