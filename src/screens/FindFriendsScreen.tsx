import React, { useCallback, useContext, useEffect, useState } from 'react';
import { AppState, Image, Linking, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { ActivityIndicator, Icon } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';

import FindableCard from '../components/friends/FindableCard';
import AppText from '../components/ui/AppText';
import Avatar from '../components/ui/Avatar';
import PressableScale from '../components/ui/PressableScale';
import PrimaryButton from '../components/ui/PrimaryButton';
import { askForContacts, askToJoin, contactsAccess, findFriends, type Access, type Found, type FriendGroup } from '../services/friends';
import { inviteCodeOf } from '../services/groups';
import { textInvite } from '../services/invites';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { AuthContext } from '../store/AuthContext';
import { colors, radius, spacing } from '../theme';
import { andNames } from '../viewmodels/friends';

const first = (name: string) => name.split(/\s+/)[0];

/** Friends from contacts: who is already a member, and the groups they are in. */
export default function FindFriendsScreen() {
  const nav = useNavigation<any>();
  const { user } = useContext(AuthContext);
  const { groups: mine, activeGroupId } = useActiveGroup();
  const uid = user?.uid;
  const [access, setAccess] = useState<Access | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(async (again = false) => {
    if (!uid) return;
    setBusy(true);
    setError(null);
    try {
      setFound(await findFriends(uid, again));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The search didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }, [uid]);

  // Re-read on return: the member may have come back from the phone's settings.
  useEffect(() => {
    const read = () => void contactsAccess().then(setAccess).catch(() => setAccess('no'));
    read();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') read(); });
    return () => sub.remove();
  }, []);
  useEffect(() => { if (access === 'yes') void search(); }, [access, search]);

  const ask = async (g: FriendGroup) => {
    setAsking(g.groupId);
    setError(null);
    try {
      await askToJoin(g.groupId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setFound((f) => f && { ...f, groups: f.groups.map((x) => (x.groupId === g.groupId ? { ...x, asked: true } : x)) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through. Try again.");
    } finally {
      setAsking(null);
    }
  };

  const inviteTo = mine.find((g) => g.groupId === activeGroupId) ?? mine[0];
  const code = inviteCodeOf(inviteTo);
  const names = new Map((found?.friends ?? []).map((f) => [f.uid, first(f.name)]));

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => nav.goBack()} style={styles.back} hitSlop={8} accessibilityLabel="Back">
          <Icon source="chevron-left" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <AppText variant="pageTitle" color="primary" style={{ flex: 1 }}>Find friends</AppText>
        {access === 'yes' && found && !busy ? (
          <TouchableOpacity onPress={() => void search(true)} style={styles.back} hitSlop={8} accessibilityLabel="Search again">
            <Icon source="refresh" size={22} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        {access === 'ask' || access === 'no' ? (
          <View style={styles.hero}>
            <AppText variant="cardTitle" color="primary">See who's already here</AppText>
            <AppText variant="body" color="secondary" style={styles.heroText}>
              {access === 'ask'
                ? 'We check your contacts for members, show you the groups they are in, and let you ask to join.'
                : 'Contacts are off for AccountaBuild. Turn them on in Settings to find your friends.'}
            </AppText>
            {access === 'ask' ? (
              <AppText variant="rowSubtitle" color="muted" style={styles.heroText}>
                Numbers and emails are scrambled on your phone before we check them. We don't keep your contacts or message anyone.
              </AppText>
            ) : null}
            <PrimaryButton onPress={() => void (access === 'ask' ? askForContacts().then(setAccess).catch(() => setAccess('no')) : Linking.openSettings())}>
              {access === 'ask' ? 'Continue' : 'Open Settings'}
            </PrimaryButton>
          </View>
        ) : null}

        {busy && !found ? (
          <View style={styles.wait}>
            <ActivityIndicator size={20} color={colors.textSecondary} />
            <AppText variant="body" color="secondary">Checking your contacts</AppText>
          </View>
        ) : null}
        {error ? (
          <View style={styles.wait}>
            <AppText variant="body" color="danger" style={{ flex: 1 }}>{error}</AppText>
            {!found ? (
              <TouchableOpacity onPress={() => void search(true)} hitSlop={10} accessibilityRole="button">
                <AppText variant="cardLabel" color="primary">Try again</AppText>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {found?.groups.length ? (
          <View>
            <AppText variant="eyebrow" color="muted" style={styles.label}>Groups your friends are in</AppText>
            <View style={styles.cards}>
              {found.groups.map((g) => (
                <View key={g.groupId} style={styles.group}>
                  <View style={styles.row}>
                    {g.logoUrl ? <Image source={{ uri: g.logoUrl }} style={styles.logo} /> : (
                      <View style={[styles.logo, styles.logoBlank]}>
                        <AppText variant="cardTitle" color="secondary">{g.name.trim().slice(0, 1).toUpperCase()}</AppText>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <AppText variant="cardTitle" color="primary" numberOfLines={1}>{g.name}</AppText>
                      <AppText variant="rowSubtitle" color="secondary" style={{ marginTop: 2 }}>
                        {`${andNames(g.friends.map((f) => names.get(f) ?? 'A friend'))} · ${g.count} ${g.count === 1 ? 'member' : 'members'}`}
                      </AppText>
                    </View>
                  </View>
                  {g.asked ? (
                    <View style={styles.asked}>
                      <Icon source="check" size={18} color={colors.success} />
                      <AppText variant="rowTitle" color="success">Requested</AppText>
                    </View>
                  ) : (
                    <PressableScale style={styles.ask} onPress={() => void ask(g)} disabled={!!asking} accessibilityRole="button" accessibilityLabel={`Ask to join ${g.name}`}>
                      {asking === g.groupId ? <ActivityIndicator size={18} color={colors.onPrimary} /> : <AppText variant="rowTitle" style={{ color: colors.onPrimary }}>Ask to join</AppText>}
                    </PressableScale>
                  )}
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.findable}><FindableCard /></View>

        {found?.friends.length ? (
          <View>
            <AppText variant="eyebrow" color="muted" style={styles.label}>Friends here</AppText>
            <View style={styles.list}>
              {found.friends.map((f, i) => (
                <View key={f.uid} style={[styles.row, styles.friend, i > 0 && styles.line]}>
                  <Avatar photoURL={f.photoURL} name={f.name} size={40} />
                  <View style={{ flex: 1 }}>
                    <AppText variant="rowTitle" color="primary" numberOfLines={1}>{f.name}</AppText>
                    {f.contact && f.contact !== f.name ? <AppText variant="rowSubtitle" color="muted" numberOfLines={1}>{`${f.contact} in your contacts`}</AppText> : null}
                  </View>
                  {f.together ? <AppText variant="rowSubtitle" color="secondary">In your group</AppText> : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {found ? (
          <View style={styles.hero}>
            <AppText variant="cardTitle" color="primary">{found.friends.length ? 'Missing someone?' : 'Nobody yet'}</AppText>
            <AppText variant="body" color="secondary" style={styles.heroText}>
              Friends show up here once they switch on "Let friends find you". You can also text them an invite.
            </AppText>
            {uid && inviteTo && code ? (
              <PrimaryButton secondary onPress={() => void textInvite({ uid, groupId: inviteTo.groupId, groupName: inviteTo.name, code })}>Text a friend</PrimaryButton>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.base, paddingVertical: spacing.md },
  back: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  hero: { backgroundColor: colors.surfaceHero, borderRadius: radius.card, padding: spacing.lg, gap: spacing.md, marginTop: spacing.lg },
  heroText: { lineHeight: 21 },
  wait: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xl },
  label: { marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: spacing.xs },
  cards: { gap: spacing.md },
  group: { backgroundColor: colors.surfaceHero, borderRadius: radius.card, padding: spacing.base, gap: spacing.base },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logo: { width: 48, height: 48, borderRadius: radius.tile, backgroundColor: colors.surface2 },
  logoBlank: { alignItems: 'center', justifyContent: 'center' },
  ask: { height: 46, borderRadius: radius.button, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  asked: { height: 46, borderRadius: radius.button, backgroundColor: colors.successTint, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  list: { backgroundColor: colors.surface, borderRadius: radius.listGroup, borderWidth: 1, borderColor: colors.borderCard, paddingHorizontal: spacing.base },
  friend: { paddingVertical: spacing.md },
  line: { borderTopWidth: 1, borderTopColor: colors.divider },
  findable: { marginTop: spacing.lg },
});
