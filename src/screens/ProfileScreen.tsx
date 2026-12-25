import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { doc, onSnapshot } from 'firebase/firestore';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';

import Screen from '../components/layout/Screen';
import Card from '../components/ui/Card';
import AppText from '../components/ui/AppText';
import PressableScale from '../components/ui/PressableScale';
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
import RankWash from '../components/rank/RankWash';
import RankHeroCard from '../components/profile/RankHeroCard';
import WeeklyTrajectoryCard from '../components/profile/WeeklyTrajectoryCard';
import RiskBanner from '../components/profile/RiskBanner';
import ConsistencyStrip from '../components/profile/ConsistencyStrip';
import RankDetailsModal from '../components/profile/RankDetailsModal';
import ProjectionDetailsModal from '../components/profile/ProjectionDetailsModal';
import { useEased } from '../hooks/useCached';
import { colors, radius, spacing } from '../theme';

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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function ProfileScreen() {
  const { user } = useContext(AuthContext);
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

  useEased(`${dailyStreak}`);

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
  const workoutDayCount = weekWorkoutDays.reduce((sum, v) => sum + v, 0);

  return (
    <Screen
      scroll
      backdrop={<RankWash tier={mmrState?.rankTier} />}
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
      <PressableScale onPress={() => nav.navigate('EditProfile', undefined)} style={styles.who} accessibilityRole="button" accessibilityLabel="Edit profile">
        {photoURL ? (
          <Image source={{ uri: photoURL }} style={styles.photo} resizeMode="cover" />
        ) : (
          <View style={[styles.photo, styles.noPhoto]}>
            <AppText variant="cardTitle" color="primary">{name.slice(0, 2).toUpperCase()}</AppText>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <AppText variant="pageTitle" color="primary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{name}</AppText>
          <AppText variant="cardLabel" style={{ color: colors.onWash }}>Edit profile</AppText>
        </View>
      </PressableScale>

      <RankHeroCard mmrState={mmrState} onPress={() => setRankDetailsVisible(true)} />

      {mmrError ? (
        <>
          <View style={{ height: spacing.sm }} />
          <Card>
            <AppText variant="body" color="danger">{mmrError}</AppText>
          </Card>
        </>
      ) : null}

      <View style={{ height: spacing.base }} />

      <WeeklyTrajectoryCard projection={projection} dailyStreak={dailyStreak} onViewDetails={() => setProjectionDetailsVisible(true)}>
        <RiskBanner mmrState={mmrState} latestWeekly={latestWeekly} projection={projection} />
        {/* weekWorkoutDays starts on Sunday; the row starts on Monday. */}
        <ConsistencyStrip
          title="Workouts"
          value={`${plural(workoutDayCount, 'day')}${weekMinutes > 0 ? `, ${formatMinutesHM(weekMinutes)}` : ''}`}
          days={[...weekWorkoutDays.slice(1), weekWorkoutDays[0] ?? 0]}
        />
        {(mmrGoals.calorieDays?.status ?? 'active') === 'active' ? (
          <ConsistencyStrip title="Calories" value={plural(calorieDaysLogged, 'day')} days={calorieDayDots} />
        ) : null}
      </WeeklyTrajectoryCard>

      <View style={{ height: spacing.base }} />

      <Card>
        {visibleStats.map((s, i) => (
          <PressableScale
            key={s.key}
            style={[styles.stat, i > 0 && styles.divided]}
            onPress={() => (s.key === 'weightGoal' ? nav.navigate('WeightGoal') : nav.navigate('EditProfile', { focusField: s.focusField }))}
            accessibilityRole="button"
          >
            <AppText variant="body" color="secondary">{s.label}</AppText>
            <AppText variant="stat" color="primary">{s.value}</AppText>
          </PressableScale>
        ))}
      </Card>

      <View style={{ height: spacing.base }} />

      <Card>
        <View style={{ marginHorizontal: -spacing.base, marginVertical: -spacing.sm }}>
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



const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: spacing.base, marginBottom: spacing.xl },
  photo: { width: 64, height: 64, borderRadius: radius.card, backgroundColor: colors.surface2 },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  stat: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
});
