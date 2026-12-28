import React, { useContext, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Button, Dialog, Portal, Snackbar, Icon } from 'react-native-paper';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';

import InviteSeats, { useInviteSeats } from '../components/social/InviteSeats';
import { sendInvite, textInvite } from '../services/invites';
import JoinRequests from '../components/friends/JoinRequests';
import PressableScale from '../components/ui/PressableScale';
import { canFindFriends } from '../services/friends';
import AppText from '../components/ui/AppText';
import PrimaryButton from '../components/ui/PrimaryButton';
import GroupCard from '../components/group/GroupCard';
import LoadingState from '../components/state/LoadingState';
import ErrorState from '../components/state/ErrorState';
import { GroupsStackParamList } from '../navigation/types';
import type { RootStackParamList } from '../navigation/types';
import { AuthContext } from '../store/AuthContext';
import { inviteCodeOf, leaveGroup, subscribeMyGroups, UserGroupListItem } from '../services/groups';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { useGroupsOverview } from '../hooks/useGroupsOverview';
import { getHydrated } from '../services/hydrationCache';
import { useEased } from '../hooks/useCached';
import { colors, radius, spacing } from '../theme';

type Props = NativeStackScreenProps<GroupsStackParamList, 'GroupList'>;

export default function GroupListScreen({ navigation }: Props) {
  const rootNav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user } = useContext(AuthContext);
  const { activeGroupId, setActiveGroupId } = useActiveGroup();
  // Seeded from the same cache ActiveGroupContext keeps, so the tab never
  // shows skeletons for groups it already knows.
  const [groups, setGroups] = useState<UserGroupListItem[]>(() => (user?.uid ? getHydrated<UserGroupListItem[]>(`myGroups:${user.uid}`) ?? [] : []));
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(() => !(user?.uid && getHydrated<UserGroupListItem[]>(`myGroups:${user.uid}`)));
  const [retryKey, setRetryKey] = useState(0);
  const [leaveDialogVisible, setLeaveDialogVisible] = useState(false);
  const [leavingGroupId, setLeavingGroupId] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [snack, setSnack] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    if (!groups.length) setIsLoading(true);
    return subscribeMyGroups(
      user.uid,
      (items) => {
        setGroups(items);
        setError(null);
        setIsLoading(false);
      },
      () => {
        setError('Failed to load groups.');
        setIsLoading(false);
      },
    );
  }, [retryKey, user]);

  const groupIds = useMemo(() => groups.map((g) => g.groupId), [groups]);
  const overviews = useGroupsOverview(groupIds, user?.uid);
  useEased(JSON.stringify(overviews));

  // Which group the invite is FOR. Defaults to the open group, but with
  // several groups the card used to share that code without ever naming the
  // group, so a BPM code went out meant for the family group.
  const invitable = useMemo(() => groups.filter((g) => !!g.joinCode), [groups]);
  const [inviteGroupId, setInviteGroupId] = useState<string | null>(null);
  const inviteGroup = useMemo(
    () =>
      invitable.find((g) => g.groupId === inviteGroupId) ??
      invitable.find((g) => g.groupId === activeGroupId) ??
      invitable[0] ??
      null,
    [invitable, inviteGroupId, activeGroupId],
  );
  // The member's own code when they have one, so the join is credited to them.
  const inviteCode = inviteCodeOf(inviteGroup);
  const seats = useInviteSeats(user?.uid, inviteGroup?.groupId);

  const openGroup = (g: UserGroupListItem) => {
    void setActiveGroupId(g.groupId);
    rootNav.navigate('MainTabs', { screen: 'HomeTab' } as any);
  };

  const confirmLeaveGroup = async () => {
    if (!user || !leavingGroupId) return;
    setIsLeaving(true);
    try {
      await leaveGroup({ uid: user.uid, groupId: leavingGroupId });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSnack('Left group');
      setLeaveDialogVisible(false);
      if (activeGroupId === leavingGroupId) void setActiveGroupId(null);
      setLeavingGroupId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't leave the group. Try again.");
    } finally {
      setIsLeaving(false);
    }
  };

  const copyCode = async () => {
    if (!inviteGroup || !inviteCode) return;
    await Clipboard.setStringAsync(inviteCode);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSnack(invitable.length > 1 ? `${inviteGroup.name} code copied` : 'Join code copied');
  };

  const invite = async (send: typeof sendInvite) => {
    if (!user || !inviteGroup || !inviteCode) return;
    await send({ uid: user.uid, groupId: inviteGroup.groupId, groupName: inviteGroup.name, code: inviteCode });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Portal>
        <Dialog visible={leaveDialogVisible} onDismiss={() => !isLeaving && setLeaveDialogVisible(false)}>
          <Dialog.Title>Leave group?</Dialog.Title>
          <Dialog.Content>
            <AppText variant="body" color="secondary">
              You'll lose access to this group and its members. You can rejoin later with the join code.
            </AppText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setLeaveDialogVisible(false)} disabled={isLeaving}>Cancel</Button>
            <Button onPress={confirmLeaveGroup} loading={isLeaving} disabled={isLeaving} textColor={colors.danger}>Leave</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <AppText variant="pageTitle" color="primary" style={styles.title}>Groups</AppText>

        <View style={styles.actions}>
          <PrimaryButton secondary mode={groups.length ? 'outlined' : 'contained'} onPress={() => navigation.navigate('CreateGroup')} style={styles.actionBtn} icon="plus">
            Create group
          </PrimaryButton>
          <PrimaryButton secondary mode="outlined" onPress={() => navigation.navigate('JoinGroup')} style={styles.actionBtn} icon="account-multiple-plus-outline">
            Join with code
          </PrimaryButton>
        </View>

        {canFindFriends() ? (
          <PressableScale style={styles.find} onPress={() => navigation.navigate('FindFriends')} accessibilityRole="button">
            <Icon source="account-search-outline" size={24} color={colors.textPrimary} />
            <View style={{ flex: 1 }}>
              <AppText variant="rowTitle" color="primary">Find friends</AppText>
              <AppText variant="rowSubtitle" color="muted" style={{ marginTop: 2 }}>See who in your contacts is already here</AppText>
            </View>
            <Icon source="chevron-right" size={20} color={colors.textMuted} />
          </PressableScale>
        ) : null}

        <JoinRequests groups={groups.filter((g) => g.role === 'admin')} onDone={setSnack} />

        {isLoading ? (
          <View style={styles.stateWrap}><LoadingState skeletonCount={2} /></View>
        ) : error ? (
          <View style={styles.stateWrap}><ErrorState onRetry={() => setRetryKey((k) => k + 1)} message={error} /></View>
        ) : groups.length === 0 ? (
          <View style={styles.stateWrap}>
            <AppText variant="body" color="secondary" style={{ textAlign: 'center' }}>
              No groups yet. Create one or join with a code.
            </AppText>
          </View>
        ) : (
          <View style={styles.list}>
            {groups.map((g) => (
              <GroupCard
                key={g.groupId}
                group={g}
                overview={overviews[g.groupId]}
                isActive={g.groupId === activeGroupId}
                onPress={() => openGroup(g)}
                onInfo={() => navigation.navigate('GroupInfo', { groupId: g.groupId })}
              />
            ))}
          </View>
        )}

        {inviteGroup?.joinCode ? (
          <View style={styles.inviteCard}>
            <View>
              <AppText variant="cardTitle" color="primary">Bring your five</AppText>
              <AppText variant="body" color="secondary" style={styles.inviteSub}>
                {`Fill your seats in ${inviteGroup.name}. When someone joins, you both get a streak freeze.`}
              </AppText>
            </View>
            {invitable.length > 1 ? (
              <View style={styles.pickRow}>
                {invitable.map((g) => {
                  const on = g.groupId === inviteGroup.groupId;
                  return (
                    <TouchableOpacity
                      key={g.groupId}
                      onPress={() => setInviteGroupId(g.groupId)}
                      style={[styles.pick, on && styles.pickOn]}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                    >
                      <AppText variant="rowSubtitle" color={on ? 'accent' : 'secondary'} numberOfLines={1} style={{ fontWeight: '700' }}>
                        {g.name}
                      </AppText>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
            {user && inviteCode ? (
              <InviteSeats uid={user.uid} groupId={inviteGroup.groupId} groupName={inviteGroup.name} code={inviteCode} filled={seats.filled} joined={seats.joined} />
            ) : null}
            <TouchableOpacity onPress={copyCode} activeOpacity={0.8} style={styles.codePill}>
              <AppText variant="rowTitle" color="primary" style={styles.codeText}>{inviteCode}</AppText>
              <Icon source="content-copy" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
            <PrimaryButton onPress={() => void invite(textInvite)} style={styles.shareBtn}>Text a friend</PrimaryButton>
            <TouchableOpacity onPress={() => void invite(sendInvite)} style={styles.linkBtn} accessibilityRole="button">
              <AppText variant="cardLabel" color="secondary">Share the link another way</AppText>
            </TouchableOpacity>
          </View>
        ) : null}

      </ScrollView>

      <Snackbar visible={!!snack} onDismiss={() => setSnack(null)} duration={2000}>
        {snack ?? ''}
      </Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  linkBtn: { alignItems: 'center', paddingVertical: spacing.sm },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  title: { marginBottom: spacing.base },
  actions: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  actionBtn: { flex: 1 },
  find: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.tile, borderWidth: 1, borderColor: colors.borderCard, padding: spacing.base, marginBottom: spacing.lg },
  stateWrap: { paddingVertical: spacing.lg },
  list: { gap: spacing.base },
  inviteCard: {
    marginTop: spacing.lg,
    backgroundColor: colors.surfaceHero,
    borderRadius: radius.card,
    padding: spacing.base,
    gap: spacing.base,
  },
  inviteSub: { lineHeight: 21, marginTop: 4 },
  pickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pick: {
    maxWidth: '100%',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface2,
  },
  pickOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  codePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface2,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    alignSelf: 'flex-start',
  },
  codeText: { fontFamily: 'monospace', letterSpacing: 2 },
  shareBtn: { alignSelf: 'stretch' },
});
