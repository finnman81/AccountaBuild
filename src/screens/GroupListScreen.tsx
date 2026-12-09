import React, { useContext, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Share } from 'react-native';
import { Button, Dialog, Portal, Snackbar, Icon } from 'react-native-paper';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';

import AppText from '../components/ui/AppText';
import PrimaryButton from '../components/ui/PrimaryButton';
import GroupCard from '../components/group/GroupCard';
import LoadingState from '../components/state/LoadingState';
import ErrorState from '../components/state/ErrorState';
import { GroupsStackParamList } from '../navigation/types';
import type { RootStackParamList } from '../navigation/types';
import { AuthContext } from '../store/AuthContext';
import { buildInviteMessage, inviteCodeOf, leaveGroup, subscribeMyGroups, UserGroupListItem } from '../services/groups';
import { useActiveGroup } from '../store/ActiveGroupContext';
import { useGroupsOverview } from '../hooks/useGroupsOverview';
import { getHydrated } from '../services/hydrationCache';
import { useEased } from '../hooks/useCached';
import { colors, radius, spacing } from '../theme';

type Props = NativeStackScreenProps<GroupsStackParamList, 'GroupList'>;

export default function GroupListScreen({ navigation }: Props) {
  const rootNav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, logout } = useContext(AuthContext);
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

  const shareInvite = async () => {
    if (!inviteGroup || !inviteCode) return;
    try {
      await Share.share({ message: buildInviteMessage(inviteGroup.name, inviteCode) });
    } catch {
      /* user dismissed the sheet */
    }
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
          <PrimaryButton onPress={() => navigation.navigate('CreateGroup')} style={styles.actionBtn} icon="plus">
            Create group
          </PrimaryButton>
          <PrimaryButton secondary onPress={() => navigation.navigate('JoinGroup')} style={styles.actionBtn} icon="account-multiple-plus-outline">
            Join with code
          </PrimaryButton>
        </View>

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
            <AppText variant="rowTitle" color="primary" style={{ textAlign: 'center' }}>Accountability works better together</AppText>
            <AppText variant="rowSubtitle" color="muted" style={styles.inviteSub}>
              {invitable.length > 1
                ? `Invite a friend to ${inviteGroup.name}. Streaks last longer when someone's watching.`
                : "Invite a friend with your join code. Streaks last longer when someone's watching."}
            </AppText>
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
            <TouchableOpacity onPress={copyCode} activeOpacity={0.8} style={styles.codePill}>
              <AppText variant="rowTitle" color="primary" style={styles.codeText}>{inviteCode}</AppText>
              <Icon source="content-copy" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={shareInvite} activeOpacity={0.85} style={styles.shareBtn}>
              <Icon source="share-variant" size={16} color={colors.onPrimary} />
              <AppText variant="rowSubtitle" style={{ color: colors.onPrimary, fontWeight: '700' }}>Share invite</AppText>
            </TouchableOpacity>
          </View>
        ) : null}

        <TouchableOpacity onPress={logout} style={styles.signOut}>
          <AppText variant="rowSubtitle" color="muted">Sign out</AppText>
        </TouchableOpacity>
      </ScrollView>

      <Snackbar visible={!!snack} onDismiss={() => setSnack(null)} duration={2000}>
        {snack ?? ''}
      </Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  title: { marginBottom: spacing.base },
  actions: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  actionBtn: { flex: 1 },
  stateWrap: { paddingVertical: spacing.lg },
  list: { gap: spacing.base },
  inviteCard: {
    marginTop: spacing.lg,
    borderWidth: 1.5,
    borderColor: colors.dashedBorder,
    borderStyle: 'dashed',
    borderRadius: radius.tile,
    padding: spacing.base,
    alignItems: 'center',
    gap: spacing.sm,
  },
  inviteSub: { textAlign: 'center', lineHeight: 18 },
  pickRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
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
    marginTop: spacing.xs,
  },
  codeText: { fontFamily: 'monospace', letterSpacing: 2 },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    alignSelf: 'stretch',
    backgroundColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: spacing.md,
    marginTop: spacing.sm,
  },
  signOut: { alignItems: 'center', marginTop: spacing.xl, paddingVertical: spacing.sm },
});
