import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { StyleSheet, View } from 'react-native';
import { Icon } from 'react-native-paper';

import ChallengeDial, { type ChallengeDialHandle } from '../challenge/ChallengeDial';
import PressableScale from '../ui/PressableScale';
import Text from '../ui/Text';
import { setGroupChallenge, type ChallengeProgress, type GroupChallenge } from '../../services/challenges';
import type { FeaturedChallenge } from '../../services/featuredChallenge';
import { subscribeMemberLogsSince, type GroupLog } from '../../services/logs';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { todayYYYYMMDD } from '../../utils/dates';
import { usePromptSlot } from './PromptSlot';
import { challengeDays } from '../../viewmodels/challengeDays';

const SNOOZE_DAYS = 3; // the join window is short, so "Not now" comes back soon

function pretty(ymd: string): string {
  return new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

type Props = {
  /** The app-wide challenge while its join window is open and this group is free to join. */
  offer: FeaturedChallenge | null;
  /** The group's own challenge, when it is a featured one. */
  challenge: GroupChallenge | null;
  progress: ChallengeProgress | null;
  isAdmin: boolean;
  groupId: string;
  groupName: string;
  uid: string;
  onOpen: () => void;
  onAskChat: () => void;
};

/**
 * January Lockdown on Today. One component for both halves of its life, so
 * the lock can finish closing after the write lands instead of the card being
 * swapped out mid-animation.
 *
 *  - Not in yet: the full dial counting down. Admins get "We're in"; members
 *    get a way to ask, since only an admin can start one.
 *  - In: a compact row with the member's own dial, which opens the standings.
 */
export default function LockdownCard({ offer, challenge, progress, isAdmin, groupId, groupName, uid, onOpen, onAskChat }: Props) {
  const dial = useRef<ChallengeDialHandle>(null);
  const [joining, setJoining] = useState<FeaturedChallenge | null>(null);
  const [locked, setLocked] = useState(false);
  const [failed, setFailed] = useState(false);
  const [snoozed, setSnoozed] = useState<boolean | null>(null);
  const today = todayYYYYMMDD();

  const key = offer ? `featuredSnoozedUntil:${offer.id}:${groupId}` : null;
  useEffect(() => {
    if (!key) return;
    let alive = true;
    AsyncStorage.getItem(key)
      .then((v) => alive && setSnoozed(!!v && Date.now() < Number(v)))
      .catch(() => alive && setSnoozed(false));
    return () => { alive = false; };
  }, [key]);

  // My logs across the whole challenge. Today's own feed only goes back 14 days.
  const [logs, setLogs] = useState<GroupLog[]>([]);
  const startDate = progress?.startDate ?? null;
  const started = !!progress && progress.phase !== 'upcoming';
  useEffect(() => {
    setLogs([]);
    if (!started || !startDate) return;
    return subscribeMemberLogsSince(groupId, uid, startDate, setLogs, () => {});
  }, [groupId, uid, startDate, started]);

  const mine = useMemo(
    () => (challenge && progress
      ? challengeDays({ startDate: progress.startDate, weeks: progress.total, today, ended: progress.phase === 'ended', logs })
      : null),
    [challenge, progress, today, logs],
  );

  const view = joining ?? offer;
  const show = usePromptSlot('lockdown', 1, !!view && (!!joining || (snoozed === false && !challenge)));
  if (show && view) {
    const d = challengeDays({ startDate: view.startYmd, weeks: view.durationWeeks, today, logs: [] });
    const join = async () => {
      if (joining) return;
      setFailed(false);
      setJoining(view);
      void Haptics.selectionAsync().catch(() => {});
      const write = setGroupChallenge({ groupId, uid, name: view.name, startDate: view.startYmd, durationWeeks: view.durationWeeks, eventId: view.id })
        .then(() => true)
        .catch(() => false);
      await dial.current?.lock();
      // Offline, the write stays queued and never settles: don't hold the card.
      const ok = await Promise.race([write, new Promise<boolean>((r) => setTimeout(() => r(true), 4000))]);
      if (ok) {
        setLocked(true);
        await new Promise((r) => setTimeout(r, 900));
      } else setFailed(true);
      setLocked(false);
      setJoining(null);
    };
    const later = () => {
      setSnoozed(true);
      if (key) void AsyncStorage.setItem(key, String(Date.now() + SNOOZE_DAYS * 24 * 60 * 60 * 1000)).catch(() => {});
    };
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{view.name}</Text>
        <Text style={styles.sub}>
          {d.toGo > 0 ? `${d.total} days. Every group starts ${pretty(view.startYmd)}.` : `${d.total} days. It's on, and there's still time to join.`}
        </Text>
        <View style={styles.dial}>
          <ChallengeDial
            ref={dial}
            size={232}
            marks={d.marks}
            big={String(d.toGo > 0 ? d.toGo : d.day)}
            caption={d.toGo > 0 ? (d.toGo === 1 ? 'day to go' : 'days to go') : `of ${d.total} days`}
          />
        </View>
        {failed ? <Text style={styles.err}>That didn't save. Check your connection and try again.</Text> : null}
        {isAdmin ? (
          <PressableScale onPress={() => void join()} disabled={!!joining} style={[styles.btn, joining && styles.btnQuiet]} accessibilityRole="button" accessibilityLabel={`Put ${groupName} in ${view.name}`}>
            <Text style={[styles.btnText, joining && styles.btnTextQuiet]}>{locked ? "You're locked in" : joining ? 'Locking in' : `Put ${groupName} in`}</Text>
          </PressableScale>
        ) : (
          <>
            <Text style={styles.note}>{groupName} isn't in yet. Only a group admin can add it.</Text>
            <PressableScale onPress={onAskChat} style={styles.btn} accessibilityRole="button">
              <Text style={styles.btnText}>Ask in chat</Text>
            </PressableScale>
          </>
        )}
        {/* Hidden, not removed, while joining: the card must not shrink mid-lock. */}
        <PressableScale onPress={later} disabled={!!joining} style={[styles.later, joining && { opacity: 0 }]} accessibilityRole="button">
          <Text style={styles.laterText}>Not now</Text>
        </PressableScale>
      </View>
    );
  }

  if (!challenge || !progress || !mine) return null;
  const line = mine.phase === 'upcoming'
    ? `Your group is in. Starts ${pretty(progress.startDate)}.`
    : mine.phase === 'ended'
      ? `You logged ${mine.logged} of ${mine.total} days. See the standings.`
      : `Day ${mine.day} of ${mine.total}. You logged ${mine.logged}.`;
  return (
    <PressableScale onPress={onOpen} style={styles.row} accessibilityRole="button" accessibilityLabel={`${challenge.name}. ${line}`}>
      <ChallengeDial size={72} marks={mine.marks} big={String(mine.phase === 'upcoming' ? mine.toGo : mine.phase === 'ended' ? mine.logged : mine.day)} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={styles.rowTitle}>{challenge.name}</Text>
        <Text style={styles.rowSub}>{line}</Text>
      </View>
      <Icon source="chevron-right" size={20} color={colors.textMuted} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surfaceHero, borderRadius: 20, padding: 20, marginBottom: 16 },
  title: { ...typography.cardTitle, fontSize: 32, lineHeight: 34, color: colors.textPrimary },
  sub: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, marginTop: 4 },
  dial: { alignItems: 'center', marginVertical: 20 },
  note: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, marginBottom: 12, textAlign: 'center' },
  err: { color: colors.danger, fontSize: 13, marginBottom: 10, textAlign: 'center' },
  btn: { height: 50, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1.5, borderColor: colors.primary },
  btnText: { ...typography.button, color: colors.onPrimary },
  btnQuiet: { backgroundColor: 'transparent', borderColor: colors.dashedBorder },
  btnTextQuiet: { color: colors.textPrimary },
  later: { alignItems: 'center', paddingTop: 16, paddingBottom: 2 },
  laterText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderCard, borderRadius: 14, padding: 14, marginBottom: 16 },
  rowTitle: { ...typography.cardTitle, color: colors.textPrimary },
  rowSub: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 2 },
});
