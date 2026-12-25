import React, { useContext, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, Share } from 'react-native';
import { Icon, Snackbar } from 'react-native-paper';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { doc, onSnapshot } from 'firebase/firestore';
import * as Haptics from 'expo-haptics';

import { GroupsStackParamList } from '../navigation/types';
import { db } from '../firebase/firebase';
import { AuthContext } from '../store/AuthContext';
import {
  challengeProgress,
  challengeWeekIds,
  weekIdForDate,
  setGroupChallenge,
  endGroupChallenge,
  clearGroupChallenge,
  type GroupChallenge,
} from '../services/challenges';
import { buildChallengeStandings } from '../viewmodels/challengeStandings';
import { inviteCodeOf, subscribeGroupMembers, type GroupMember } from '../services/groups';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { subscribePublicUsers, type PublicUser } from '../services/publicUsers';
import { subscribeMyCanSeeUids } from '../services/visibility';
import { subscribeGroupLogsSince, daysAgoYYYYMMDD, type GroupLog } from '../services/logs';
import { DEFAULT_TZ, isoWeekIdInTz, isoWeekRangeInTz, nextIsoWeekId, yyyyMmDdInTz } from '../mmr/time';
import ChallengeDial from '../components/challenge/ChallengeDial';
import { challengeDays } from '../viewmodels/challengeDays';
import { isValidYYYYMMDD } from '../utils/dates';
import AppText from '../components/ui/AppText';
import Avatar from '../components/ui/Avatar';
import PrimaryButton from '../components/ui/PrimaryButton';
import TextField from '../components/ui/TextField';
import { inviteUrl } from '../constants/links';
import { getHydrated, setHydrated } from '../services/hydrationCache';
import { slimLogs, useEased } from '../hooks/useCached';
import { colors, radius, spacing } from '../theme';

type Props = NativeStackScreenProps<GroupsStackParamList, 'Challenge'>;

const DURATIONS = [4, 8, 12, 16];

function prettyDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(d.valueOf())) return ymd;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function ChallengeScreen({ route, navigation }: Props) {
  const { groupId } = route.params;
  const { user } = useContext(AuthContext);
  const { groups: myGroups } = useActiveGroup();
  const myUid = user?.uid ?? '';

  // Cache-then-ease: the group doc, members, names and the standings feed
  // all paint from last-known values, then go live.
  const cachedGroup = getHydrated<{ challenge: GroupChallenge | null; createdBy: string | null; name: string | null; joinCode: string | null }>(`challengeGroup:${groupId}`);
  const [challenge, setChallenge] = useState<GroupChallenge | null>(cachedGroup?.challenge ?? null);
  const [createdBy, setCreatedBy] = useState<string | null>(cachedGroup?.createdBy ?? null);
  const [members, setMembers] = useState<GroupMember[]>(() => getHydrated<GroupMember[]>(`groupMembers:${groupId}`) ?? []);
  const [pub, setPub] = useState<Record<string, PublicUser>>({});
  const [canSee, setCanSee] = useState<Set<string>>(() => new Set(myUid ? getHydrated<string[]>(`canSee:${myUid}`) ?? [] : []));
  const [logs, setLogs] = useState<GroupLog[]>([]);
  const [snack, setSnack] = useState<string | null>(null);

  // Editor state
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [startWhen, setStartWhen] = useState<'this' | 'next'>('next');
  const [durationWeeks, setDurationWeeks] = useState(12);
  const [customEndDate, setCustomEndDate] = useState('');
  const [useCustomEnd, setUseCustomEnd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [groupInfo, setGroupInfo] = useState<{ name: string | null; joinCode: string | null }>({ name: cachedGroup?.name ?? null, joinCode: cachedGroup?.joinCode ?? null });

  useEffect(
    () =>
      onSnapshot(doc(db, 'groups', groupId), (s) => {
        const data = s.exists() ? (s.data() as any) : null;
        setChallenge(data?.challenge ?? null);
        setCreatedBy(data?.createdBy ?? null);
        setGroupInfo({ name: data?.name ?? null, joinCode: data?.joinCode ?? null });
        setHydrated(`challengeGroup:${groupId}`, { challenge: data?.challenge ?? null, createdBy: data?.createdBy ?? null, name: data?.name ?? null, joinCode: data?.joinCode ?? null });
      }),
    [groupId],
  );
  useEffect(
    () =>
      subscribeGroupMembers(groupId, (m) => {
        setMembers(m);
        setHydrated(`groupMembers:${groupId}`, m);
      }),
    [groupId],
  );
  // Standings need every week of the challenge, so the feed starts at the
  // challenge's own first Monday. A fixed 70-day window dropped week 1 of
  // anything longer (the editor allows up to 52) and emptied the final
  // standings a couple of weeks after an 8-week challenge ended.
  const feedFrom = challenge?.startWeekId ? isoWeekRangeInTz(challenge.startWeekId, DEFAULT_TZ).start : null;
  useEffect(() => {
    const key = `challengeLogs:${groupId}:${feedFrom ?? '70d'}`;
    setLogs(getHydrated<GroupLog[]>(key) ?? []);
    return subscribeGroupLogsSince(groupId, feedFrom ?? daysAgoYYYYMMDD(70), (l) => {
      setLogs(l);
      setHydrated(key, slimLogs(l));
    });
  }, [groupId, feedFrom]);
  useEffect(() => {
    if (!myUid) return;
    return subscribeMyCanSeeUids(myUid, (uids) => {
      setCanSee(new Set(uids));
      setHydrated(`canSee:${myUid}`, Array.from(uids));
    });
  }, [myUid]);

  const memberUids = useMemo(() => members.map((m) => m.uid), [members]);
  useEffect(() => {
    if (memberUids.length === 0) return;
    const key = `groupPub:${groupId}:${memberUids.join(',')}`;
    setPub(getHydrated<Record<string, PublicUser>>(key) ?? {});
    return subscribePublicUsers(memberUids, (m) => {
      setPub(m);
      setHydrated(key, m);
    });
  }, [memberUids.join(',')]);

  const myRole = members.find((m) => m.uid === myUid)?.role ?? 'member';
  const isOwner = createdBy === myUid || myRole === 'admin';

  useEased(`${challenge?.name ?? ''}|${members.length}|${logs.length}|${Object.keys(pub).length}`);

  const progress = useMemo(() => (challenge ? challengeProgress(challenge) : null), [challenge]);

  const standings = useMemo(() => {
    if (!challenge || !progress) return [];
    const elapsed = progress.phase === 'upcoming' ? [] : progress.weekIds.slice(0, progress.phase === 'ended' ? progress.total : progress.week);
    if (elapsed.length === 0) return [];
    return buildChallengeStandings({ elapsedWeekIds: elapsed, memberUids, publicUsers: pub, canSee, myUid, logs });
  }, [challenge, progress, memberUids, pub, canSee, myUid, logs]);

  // Day by day for a short challenge. Past six weeks the marks are too thin to
  // read, so longer ones keep the plain progress bar.
  const daysFor = (uid: string) =>
    challenge && progress && progress.total <= 6
      ? challengeDays({ startDate: progress.startDate, weeks: progress.total, today: yyyyMmDdInTz(new Date(), DEFAULT_TZ), ended: progress.phase === 'ended', logs: logs.filter((l) => l.uid === uid) })
      : null;
  const myDays = daysFor(myUid);

  const startEditor = (existing?: GroupChallenge | null) => {
    setName(existing?.name ?? 'Group Challenge');
    setDurationWeeks(existing?.durationWeeks ?? 12);
    setStartWhen('next');
    setUseCustomEnd(false);
    setCustomEndDate('');
    setEditing(true);
  };

  const startDatesFor = () => {
    const cur = isoWeekIdInTz(new Date(), DEFAULT_TZ);
    const thisMon = isoWeekRangeInTz(cur, DEFAULT_TZ).start;
    const nextMon = isoWeekRangeInTz(nextIsoWeekId(cur, DEFAULT_TZ), DEFAULT_TZ).start;
    return { thisMon, nextMon };
  };

  const selectedStartDate = () => {
    const { thisMon, nextMon } = startDatesFor();
    return startWhen === 'this' ? thisMon : nextMon;
  };

  // Weeks between the selected start date and a custom end date (inclusive,
  // rounded up so a partial final week still counts as a full week).
  const weeksFromCustomEnd = (): number | null => {
    if (!isValidYYYYMMDD(customEndDate)) return null;
    const start = new Date(`${selectedStartDate()}T00:00:00`);
    const end = new Date(`${customEndDate}T00:00:00`);
    const days = Math.round((end.getTime() - start.getTime()) / 86400000);
    if (days < 6) return null; // must be at least ~1 week out
    return Math.min(52, Math.ceil((days + 1) / 7));
  };

  const customWeeks = useCustomEnd ? weeksFromCustomEnd() : null;
  const customEndError = useCustomEnd && customEndDate.trim().length > 0 && customWeeks == null;

  const save = async () => {
    if (!user) return;
    const weeks = useCustomEnd ? customWeeks : durationWeeks;
    if (!weeks) {
      setSnack('Pick a valid end date (at least a week out).');
      return;
    }
    setSaving(true);
    try {
      await setGroupChallenge({
        groupId,
        uid: user.uid,
        name,
        startDate: selectedStartDate(),
        durationWeeks: weeks,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEditing(false);
      setSnack('Challenge saved');
      // A named challenge is the easiest reason to bring someone in.
      const code = inviteCodeOf(myGroups.find((g) => g.groupId === groupId)) ?? groupInfo.joinCode;
      if (code) {
        const msg = `Join our "${name.trim() || 'Challenge'}" challenge on AccountaBuild. ${weeks} weeks, everyone in.
${inviteUrl(code)}
Code: ${code}`;
        Alert.alert('Challenge is set', 'Invite people to join it?', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Share invite', onPress: () => void Share.share({ message: msg }).catch(() => {}) },
        ]);
      }
    } catch (e) {
      setSnack(e instanceof Error ? e.message : "Couldn't save the challenge. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const confirmEnd = () => {
    Alert.alert('End challenge?', 'Standings stay visible, but the challenge stops tracking new weeks.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End', style: 'destructive', onPress: async () => { try { await endGroupChallenge(groupId); setSnack('Challenge ended'); } catch (e) { setSnack(String(e)); } } },
    ]);
  };

  const confirmClear = () => {
    Alert.alert('Remove challenge?', 'This clears the challenge and its standings for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => { try { await clearGroupChallenge(groupId); setSnack('Challenge removed'); } catch (e) { setSnack(String(e)); } } },
    ]);
  };

  const handleBack = () => {
    // Editing? Back cancels the form first. Otherwise leave the screen — with a
    // hard fallback to GroupInfo when there's no stack entry beneath (e.g. when
    // this screen was deep-linked from the Today banner).
    if (editing) { setEditing(false); return; }
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('GroupInfo', { groupId });
  };

  const statusLine = () => {
    if (!progress) return '';
    if (progress.phase === 'upcoming') return `Starts ${prettyDate(progress.startDate)}`;
    if (progress.phase === 'ended') return `Ended after ${progress.total} weeks`;
    return `Week ${progress.week} of ${progress.total}`;
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack} style={styles.back} hitSlop={8}>
          <Icon source="chevron-left" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <AppText variant="rowTitle" color="primary" style={{ flex: 1 }}>Challenge</AppText>
        {isOwner && challenge && !editing ? (
          <TouchableOpacity onPress={() => startEditor(challenge)} style={styles.back} hitSlop={8} accessibilityLabel="Edit challenge">
            <Icon source="pencil-outline" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : <View style={styles.back} />}
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {editing ? (
          <View style={styles.group}>
            <AppText variant="rowTitle" color="primary" style={{ marginBottom: spacing.sm }}>{challenge ? 'Edit challenge' : 'Start a challenge'}</AppText>
            <TextField label="Name" value={name} onChangeText={setName} editable={!saving} />

            <AppText variant="eyebrow" color="muted" style={styles.editLabel}>Starts</AppText>
            <View style={styles.chipRow}>
              {(['this', 'next'] as const).map((w) => {
                const { thisMon, nextMon } = startDatesFor();
                const active = startWhen === w;
                return (
                  <TouchableOpacity key={w} onPress={() => setStartWhen(w)} style={[styles.chip, active && styles.chipActive]}>
                    <AppText variant="rowSubtitle" style={{ color: active ? colors.primaryOnDark : colors.textSecondary, fontWeight: '600' }}>
                      {w === 'this' ? `This week · ${prettyDate(thisMon)}` : `Next week · ${prettyDate(nextMon)}`}
                    </AppText>
                  </TouchableOpacity>
                );
              })}
            </View>

            <AppText variant="eyebrow" color="muted" style={styles.editLabel}>Duration</AppText>
            <View style={styles.chipRow}>
              {DURATIONS.map((d) => {
                const active = !useCustomEnd && durationWeeks === d;
                return (
                  <TouchableOpacity key={d} onPress={() => { setUseCustomEnd(false); setDurationWeeks(d); }} style={[styles.chip, styles.chipFlex, active && styles.chipActive]}>
                    <AppText variant="rowSubtitle" style={{ color: active ? colors.primaryOnDark : colors.textSecondary, fontWeight: '600' }}>{d} wk</AppText>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity onPress={() => setUseCustomEnd(true)} style={[styles.chip, styles.chipFlex, useCustomEnd && styles.chipActive]}>
                <AppText variant="rowSubtitle" style={{ color: useCustomEnd ? colors.primaryOnDark : colors.textSecondary, fontWeight: '600' }}>Custom</AppText>
              </TouchableOpacity>
            </View>

            {useCustomEnd ? (
              <View style={styles.customDateWrap}>
                <TextField
                  label="Custom end date"
                  value={customEndDate}
                  onChangeText={setCustomEndDate}
                  editable={!saving}
                  placeholder="YYYY-MM-DD"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {customEndError ? (
                  <AppText variant="rowSubtitle" color="danger" style={styles.customDateHint}>Pick a valid date at least a week after the start.</AppText>
                ) : customWeeks != null ? (
                  <AppText variant="rowSubtitle" color="muted" style={styles.customDateHint}>
                    That's {customWeeks} week{customWeeks === 1 ? '' : 's'}, ends {prettyDate(isoWeekRangeInTz(challengeWeekIds(weekIdForDate(selectedStartDate()), customWeeks)[customWeeks - 1], DEFAULT_TZ).end)}.
                  </AppText>
                ) : (
                  <AppText variant="rowSubtitle" color="muted" style={styles.customDateHint}>Enter the date you want the challenge to end.</AppText>
                )}
              </View>
            ) : null}

            <PrimaryButton onPress={save} loading={saving} disabled={saving || (useCustomEnd && !customWeeks)} style={{ marginTop: spacing.lg }}>Save challenge</PrimaryButton>
            <TouchableOpacity onPress={() => setEditing(false)} style={styles.cancelBtn}><AppText variant="rowSubtitle" color="muted">Cancel</AppText></TouchableOpacity>
          </View>
        ) : !challenge ? (
          <View style={styles.emptyWrap}>
            <Icon source="flag-checkered" size={30} color={colors.textMuted} />
            <AppText variant="rowTitle" color="primary" style={{ marginTop: spacing.sm }}>No active challenge</AppText>
            <AppText variant="rowSubtitle" color="muted" style={styles.emptyText}>
              A challenge puts the whole group on the same clock so you can compare week-for-week.
            </AppText>
            {isOwner ? (
              <PrimaryButton onPress={() => startEditor(null)} style={{ marginTop: spacing.base, alignSelf: 'stretch' }}>Start a challenge</PrimaryButton>
            ) : (
              <AppText variant="rowSubtitle" color="muted" style={{ marginTop: spacing.sm }}>Your group owner can start one.</AppText>
            )}
          </View>
        ) : (
          <>
            {/* Winner ceremony once the challenge is over */}
            {progress!.phase === 'ended' && standings.length > 0 ? (
              <View style={styles.winnerCard}>
                <Icon source="trophy" size={30} color={colors.rankGold} />
                <Avatar photoURL={standings[0]!.photoURL} name={standings[0]!.name} size={64} />
                <AppText variant="pageTitle" color="primary" style={{ marginTop: spacing.sm }}>
                  {standings[0]!.name} wins!
                </AppText>
                <AppText variant="rowSubtitle" color="secondary" style={{ marginTop: 2 }}>
                  {standings[0]!.points} pts · {standings[0]!.weeksCompleted}/{standings[0]!.weeksElapsed} weeks completed
                </AppText>
                {standings[1] ? (
                  <AppText variant="rowSubtitle" color="muted" style={{ marginTop: spacing.sm }}>
                    🥈 {standings[1]!.name}{standings[2] ? `   🥉 ${standings[2]!.name}` : ''}
                  </AppText>
                ) : null}
              </View>
            ) : null}

            {/* Challenge header card */}
            <View style={styles.heroCard}>
              <AppText variant="pageTitle" color="primary" numberOfLines={1}>{challenge.name}</AppText>
              {progress!.phase !== 'upcoming' ? <AppText variant="rowSubtitle" color="accent" style={{ marginTop: 2 }}>{statusLine()}</AppText> : null}
              <AppText variant="rowSubtitle" color="muted" style={{ marginTop: 2 }}>
                {prettyDate(progress!.startDate)} to {prettyDate(progress!.endDate)}
              </AppText>
              {myDays ? (
                <View style={styles.dialWrap}>
                  <ChallengeDial
                    size={248}
                    marks={myDays.marks}
                    big={String(myDays.phase === 'upcoming' ? myDays.toGo : myDays.logged)}
                    caption={myDays.phase === 'upcoming' ? (myDays.toGo === 1 ? 'day to go' : 'days to go') : `of ${myDays.total} days logged`}
                  />
                </View>
              ) : progress!.phase !== 'upcoming' ? (
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${Math.min(100, Math.round((progress!.week / progress!.total) * 100))}%` }]} />
                </View>
              ) : null}
            </View>

            {/* Standings */}
            <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>Standings</AppText>
            {standings.length === 0 ? (
              <View style={styles.group}>
                <AppText variant="rowSubtitle" color="muted">
                  {progress!.phase === 'upcoming' ? 'Standings appear once the challenge starts.' : 'No logged activity yet.'}
                </AppText>
              </View>
            ) : (
              <View style={styles.group}>
                {standings.map((r, i) => {
                  // Day marks only for people whose logs this member may see.
                  const days = r.isMe || canSee.has(r.uid) ? daysFor(r.uid) : null;
                  return (
                  <View key={r.uid} style={[styles.row, i < standings.length - 1 && styles.rowDivider]}>
                    <AppText variant="rowTitle" color={r.rank <= 3 ? 'accent' : 'muted'} style={styles.rankNum}>{r.rank}</AppText>
                    <Avatar photoURL={r.photoURL} name={r.name} size={36} />
                    <View style={{ flex: 1 }}>
                      <AppText variant="rowTitle" color="primary" numberOfLines={1}>{r.name}{r.isMe ? ' (You)' : ''}</AppText>
                      <AppText variant="rowSubtitle" color="muted">
                        {days ? `${days.logged} of ${days.day} days, ` : ''}{r.bankedPct != null ? `${r.bankedPct}% of this week` : `${r.avgCompliance}% of own goals`}
                      </AppText>
                      {days ? (
                        <View style={styles.weekBars}>
                          {Array.from({ length: days.total / 7 }, (_, w) => {
                            const hit = days.marks.slice(w * 7, w * 7 + 7).filter((m) => m === 'on').length;
                            return (
                              <View key={w} style={styles.weekBar}>
                                <View style={[styles.weekFill, { width: `${Math.round((hit / 7) * 100)}%` }]} />
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                    <AppText variant="numberMd" color="primary">{r.points}</AppText>
                  </View>
                  );
                })}
                <AppText variant="label" color="muted" style={styles.pointsNote}>Points add up each week from how much of their own goals a member hit.</AppText>
              </View>
            )}

            {isOwner ? (
              <View style={styles.ownerActions}>
                {progress!.phase !== 'ended' ? (
                  <TouchableOpacity onPress={confirmEnd} style={styles.ownerBtn}><AppText variant="rowSubtitle" color="secondary">End challenge</AppText></TouchableOpacity>
                ) : null}
                <TouchableOpacity onPress={confirmClear} style={styles.ownerBtn}><AppText variant="rowSubtitle" color="danger">Remove challenge</AppText></TouchableOpacity>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      <Snackbar visible={!!snack} onDismiss={() => setSnack(null)} duration={2000}>{snack ?? ''}</Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.base, paddingVertical: spacing.sm },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  group: { backgroundColor: colors.surface, borderRadius: radius.listGroup, borderWidth: 1, borderColor: colors.borderCard, padding: spacing.base },
  heroCard: { backgroundColor: colors.surfaceHero, borderRadius: 20, padding: spacing.base, marginTop: spacing.sm },
  winnerCard: {
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(233,181,66,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(233,181,66,0.4)',
    borderRadius: radius.tile,
    padding: spacing.lg,
    marginTop: spacing.sm,
  },
  dialWrap: { alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.sm },
  weekBars: { flexDirection: 'row', gap: 4, marginTop: 6 },
  weekBar: { width: 28, height: 4, borderRadius: 2, backgroundColor: '#343B4B', overflow: 'hidden' },
  weekFill: { height: 4, backgroundColor: colors.primary },
  progressTrack: { height: 6, borderRadius: 999, backgroundColor: colors.surface2, marginTop: spacing.md, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 999, backgroundColor: colors.primary },
  sectionLabel: { marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 52 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  rankNum: { width: 22, textAlign: 'center' },
  pointsNote: { marginTop: spacing.md, lineHeight: 15 },
  emptyWrap: { alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.base },
  emptyText: { textAlign: 'center', marginTop: spacing.xs, lineHeight: 18 },
  editLabel: { marginTop: spacing.base, marginBottom: spacing.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.base, paddingVertical: spacing.sm, borderRadius: radius.chip, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.borderCard },
  chipFlex: { flex: 1, alignItems: 'center', minWidth: 56 },
  chipActive: { backgroundColor: colors.primaryTint, borderColor: 'rgba(242,237,228,0.5)' },
  customDateWrap: { marginTop: spacing.md },
  customDateHint: { marginTop: spacing.xs, lineHeight: 16 },
  cancelBtn: { alignItems: 'center', paddingVertical: spacing.md, marginTop: spacing.xs },
  ownerActions: { marginTop: spacing.lg, gap: spacing.sm },
  ownerBtn: { alignItems: 'center', paddingVertical: spacing.md, backgroundColor: colors.surface, borderRadius: radius.tile, borderWidth: 1, borderColor: colors.borderCard },
});
