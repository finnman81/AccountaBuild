import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Icon } from 'react-native-paper';

import Text from '../ui/Text';
import { colors } from '../../theme/colors';
import { setGroupChallenge } from '../../services/challenges';
import type { FeaturedChallenge } from '../../services/featuredChallenge';

const SNOOZE_DAYS = 3; // the join window is short, so "Not now" comes back soon

function prettyStart(ymd: string): string {
  return new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * The app-wide challenge (January Lockdown) offered to a group admin. One tap
 * sets the group's challenge to it; from then on the normal challenge row
 * takes over. Members who aren't admins never see it: they can't start one.
 */
export default function FeaturedChallengeCard({ featured, groupId, groupName, uid }: { featured: FeaturedChallenge; groupId: string; groupName: string; uid: string }) {
  const key = `featuredSnoozedUntil:${featured.id}:${groupId}`;
  const [snoozed, setSnoozed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((v) => setSnoozed(!!v && Date.now() < Number(v)))
      .catch(() => setSnoozed(false));
  }, [key]);
  if (snoozed !== false) return null;

  const later = () => {
    setSnoozed(true);
    void AsyncStorage.setItem(key, String(Date.now() + SNOOZE_DAYS * 24 * 60 * 60 * 1000)).catch(() => {});
  };
  const join = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await setGroupChallenge({ groupId, uid, name: featured.name, startDate: featured.startYmd, durationWeeks: featured.durationWeeks, eventId: featured.id });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };

  const weeks = `${featured.durationWeeks} ${featured.durationWeeks === 1 ? 'week' : 'weeks'}`;
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={styles.iconWrap}>
          <Icon source="lock-outline" size={22} color={colors.rankGold} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>{`${weeks} · starts ${prettyStart(featured.startYmd)}`}</Text>
          <Text style={styles.title}>{featured.name}</Text>
          <Text style={styles.sub}>
            {featured.blurb || 'Every group on AccountaBuild starts the same Monday.'} {`Put ${groupName} in?`}
          </Text>
          {failed ? <Text style={styles.err}>That didn't save. Try again.</Text> : null}
        </View>
      </View>
      <View style={styles.actions}>
        <TouchableOpacity onPress={later} style={styles.later} activeOpacity={0.8} accessibilityRole="button">
          <Text style={styles.laterText}>Not now</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => void join()} style={styles.btn} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Put ${groupName} in ${featured.name}`}>
          {busy ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Text style={styles.btnText}>We're in</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.borderCard, padding: 16, marginTop: 16, marginBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  iconWrap: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(233,181,66,0.14)', alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: colors.rankGold, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginTop: 2 },
  sub: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 4 },
  err: { color: colors.danger, fontSize: 12, marginTop: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginTop: 14 },
  btn: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 9, minWidth: 96, alignItems: 'center' },
  btnText: { color: colors.onPrimary, fontSize: 14, fontWeight: '700' },
  later: { paddingHorizontal: 12, paddingVertical: 9 },
  laterText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
});
