import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { answerRequest, subscribeJoinRequests, type JoinRequest } from '../../services/friends';
import { colors, radius, spacing } from '../../theme';
import AppText from '../ui/AppText';
import Avatar from '../ui/Avatar';
import PressableScale from '../ui/PressableScale';

type Props = {
  /** Groups you run. */
  groups: Array<{ groupId: string; name: string }>;
  onDone: (message: string) => void;
};

/** People asking to join a group you run. Draws nothing when nobody is waiting. */
export default function JoinRequests({ groups, onDone }: Props) {
  const [byGroup, setByGroup] = useState<Record<string, JoinRequest[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const ids = groups.map((g) => g.groupId).join(',');

  useEffect(() => {
    setByGroup({});
    const offs = ids.split(',').filter(Boolean).map((id) => subscribeJoinRequests(id, (list) => setByGroup((m) => ({ ...m, [id]: list }))));
    return () => offs.forEach((off) => off());
  }, [ids]);

  const waiting = groups.flatMap((g) => (byGroup[g.groupId] ?? []).map((r) => ({ ...r, group: g.name })));
  if (!waiting.length) return null;

  const answer = async (r: JoinRequest, yes: boolean) => {
    setBusy(`${r.groupId}/${r.uid}`);
    try {
      await answerRequest(r, yes);
      if (yes) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onDone(yes ? `${r.name} is in` : 'Request declined');
    } catch (e) {
      onDone(e instanceof Error ? e.message : "That didn't go through. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.card}>
      <AppText variant="cardTitle" color="primary">{waiting.length === 1 ? 'Someone wants in' : `${waiting.length} people want in`}</AppText>
      {waiting.map((r) => (
        <View key={`${r.groupId}/${r.uid}`} style={styles.item}>
          <View style={styles.who}>
            <Avatar photoURL={r.photoURL} name={r.name} size={44} />
            <View style={{ flex: 1 }}>
              <AppText variant="rowTitle" color="primary" numberOfLines={1}>{r.name}</AppText>
              <AppText variant="rowSubtitle" color="secondary" numberOfLines={2}>
                {`Asked to join ${r.group}${r.friend ? `. Knows ${r.friend}` : ''}`}
              </AppText>
            </View>
          </View>
          <View style={styles.actions}>
            <Choice label="Decline" onPress={() => void answer(r, false)} disabled={!!busy} />
            <Choice label="Let them in" strong onPress={() => void answer(r, true)} disabled={!!busy} />
          </View>
        </View>
      ))}
    </View>
  );
}

function Choice({ label, onPress, strong, disabled }: { label: string; onPress: () => void; strong?: boolean; disabled?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" style={[styles.choice, strong && styles.strong, disabled && { opacity: 0.5 }]}>
      <AppText variant="rowTitle" style={{ color: strong ? colors.onPrimary : colors.textPrimary }}>{label}</AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surfaceHero, borderRadius: radius.card, padding: spacing.base, gap: spacing.base, marginBottom: spacing.lg },
  item: { gap: spacing.md },
  who: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.sm },
  choice: { flex: 1, height: 44, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 },
  strong: { backgroundColor: colors.primary },
});
