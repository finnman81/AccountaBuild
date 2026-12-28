import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Icon } from 'react-native-paper';

import AppText from '../ui/AppText';
import PressableScale from '../ui/PressableScale';
import { getInvitedInitials, getInvitesSent, INVITE_SEATS, onInvitesSent, subscribeMyRecruits, textInvite } from '../../services/invites';
import { subscribePublicUsers, type PublicUser } from '../../services/publicUsers';
import { friendlyNameFromDisplayName } from '../../utils/formatters';
import { colors, radius } from '../../theme';

export function useInviteSeats(uid: string | null | undefined, groupId: string | null | undefined) {
  const [sent, setSent] = useState(0);
  const [joined, setJoined] = useState<string[]>([]);
  useEffect(() => {
    setSent(0);
    if (!uid || !groupId) return;
    let live = true;
    const load = () => void getInvitesSent(uid, groupId).then((n) => { if (live) setSent(n); });
    load();
    const off = onInvitesSent(load);
    return () => { live = false; off(); };
  }, [uid, groupId]);
  useEffect(() => {
    setJoined([]);
    if (!uid || !groupId) return;
    return subscribeMyRecruits(groupId, uid, setJoined);
  }, [uid, groupId]);
  // Someone can join through a code this phone never counted, so a join always fills a seat.
  const filled = Math.min(INVITE_SEATS, Math.max(sent, joined.length));
  return { filled, joined: joined.slice(0, INVITE_SEATS) };
}

type Props = { uid: string; groupId: string; groupName: string | null | undefined; code: string; filled: number; joined: string[]; /** Instead of texting. */ onEmpty?: () => void; /** Instead of the ones kept on this phone. */ names?: string[] };

/** Five seats: a face for each person who joined, a tick for each invite out, a plus for the rest. */
export default function InviteSeats({ uid, groupId, groupName, code, filled, joined, onEmpty, names }: Props) {
  const [people, setPeople] = useState<Record<string, PublicUser>>({});
  const joinedKey = joined.join(',');
  const [initials, setInitials] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void getInvitedInitials(uid, groupId).then((v) => { if (live) setInitials(v); });
    return () => { live = false; };
  }, [uid, groupId, filled]);
  useEffect(() => {
    if (!joinedKey) { setPeople({}); return; }
    return subscribePublicUsers(joinedKey.split(','), setPeople);
  }, [joinedKey]);

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {Array.from({ length: INVITE_SEATS }, (_, i) => {
          const who = joined[i];
          if (who) {
            const p = people[who];
            const name = friendlyNameFromDisplayName(p?.displayName ?? null, who);
            return (
              <View key={i} style={[styles.seat, styles.joined]} accessibilityLabel={`${name} joined`}>
                {p?.photoURL ? (
                  <Image source={{ uri: p.photoURL }} style={styles.photo} />
                ) : (
                  <AppText variant="rowTitle" color="primary">{p ? name.slice(0, 2).toUpperCase() : ''}</AppText>
                )}
              </View>
            );
          }
          if (i < filled) {
            return (
              <View key={i} style={[styles.seat, styles.sent]} accessibilityLabel="Invite sent">
                {(names ?? initials)[i] ? (
                  <AppText variant="rowTitle" color="success">{(names ?? initials)[i]}</AppText>
                ) : (
                  <Icon source="check" size={20} color={colors.success} />
                )}
              </View>
            );
          }
          return (
            <PressableScale
              key={i}
              scaleTo={0.92}
              style={[styles.seat, styles.empty]}
              onPress={() => (onEmpty ? onEmpty() : void textInvite({ uid, groupId, groupName, code }))}
              accessibilityRole="button"
              accessibilityLabel="Empty seat, text an invite"
            >
              <Icon source="plus" size={20} color={colors.textMuted} />
            </PressableScale>
          );
        })}
      </View>
      <AppText variant="stat" color="secondary">
        {joined.length ? `${joined.length} of ${INVITE_SEATS} joined` : `${filled} of ${INVITE_SEATS} sent`}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  seat: { flex: 1, maxWidth: 56, aspectRatio: 1, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  empty: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.dashedBorder },
  sent: { backgroundColor: colors.successTint },
  joined: { backgroundColor: colors.surface2, borderWidth: 2, borderColor: colors.success },
  photo: { width: '100%', height: '100%' },
});
