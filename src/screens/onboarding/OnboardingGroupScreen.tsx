import React, { useContext, useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Icon } from 'react-native-paper';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthContext } from '../../store/AuthContext';
import { useActiveGroup } from '../../store/ActiveGroupContext';
import { OnboardingStackParamList } from '../../navigation/types';
import OnboardingHeader from '../../components/onboarding/OnboardingHeader';
import PrimaryButton from '../../components/ui/PrimaryButton';
import AppText from '../../components/ui/AppText';
import TextField from '../../components/ui/TextField';
import InviteSeats, { useInviteSeats } from '../../components/social/InviteSeats';
import { INVITE_SEATS, textInvite } from '../../services/invites';
import { createGroup, inviteCodeOf, joinGroupByCode } from '../../services/groups';
import { consumePendingJoinCode, fetchJoinPreview, type JoinPreview } from '../../services/inviteLinks';
import { friendlyNameFromDisplayName } from '../../utils/formatters';
import { colors, radius, spacing } from '../../theme';

type Props = NativeStackScreenProps<OnboardingStackParamList, 'Group'>;

type Mode = 'choose' | 'join' | 'create' | 'invite';

/**
 * Get the new user into a group so the app isn't a dead empty state on first
 * open. Join with a code, create one, or skip: every path goes on to Finish.
 */
export default function OnboardingGroupScreen({ navigation }: Props) {
  const { user } = useContext(AuthContext);
  const { groups, setActiveGroupId } = useActiveGroup();

  const [mode, setMode] = useState<Mode>('choose');
  const [joinCode, setJoinCode] = useState('');
  const [groupName, setGroupName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<JoinPreview | null>(null);
  const [mine, setMine] = useState<{ groupId: string; joinCode: string; name: string } | null>(null);
  const seats = useInviteSeats(user?.uid, mine?.groupId);
  // The server makes the member's own code a moment after they join. Until it
  // lands, the group's code works too (it just can't credit them).
  const mineLive = groups.find((g) => g.groupId === mine?.groupId);
  const code = inviteCodeOf(mineLive) ?? mine?.joinCode ?? '';
  const mineName = mineLive?.name ?? mine?.name;

  // A new user who tapped an invite link before (or during) signup lands here
  // with the code waiting: jump straight to join mode, prefilled. They still
  // press the button themselves.
  useEffect(() => {
    consumePendingJoinCode().then((code) => {
      if (code) { setJoinCode(code); setMode('join'); }
    });
  }, []);

  useEffect(() => {
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 6) { setPreview(null); return; }
    let cancelled = false;
    fetchJoinPreview(code).then((p) => { if (!cancelled) setPreview(p); });
    return () => { cancelled = true; };
  }, [joinCode]);

  const finish = async (groupId?: string) => {
    if (!user?.uid) return;
    try {
      if (groupId) await setActiveGroupId(groupId);
    } catch (e) {
      console.warn('[Onboarding] setting the active group failed', e);
    }
    // On to the last step. Onboarding completes there, not here: marking it
    // complete swaps the whole app to the main tabs at once.
    setBusy(false);
    navigation.navigate('Finish');
  };

  const onJoin = async () => {
    if (!user?.uid) return;
    setError(null);
    setBusy(true);
    try {
      const displayName = user.displayName ?? friendlyNameFromDisplayName(user.email ?? null, user.uid);
      const res = await joinGroupByCode({ uid: user.uid, displayName, joinCode });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setMine({ groupId: res.groupId, joinCode: joinCode.trim().toUpperCase(), name: preview?.name ?? 'your group' });
      setMode('invite');
      setBusy(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not join. Check the code.');
      setBusy(false);
    }
  };

  const onCreate = async () => {
    if (!user?.uid) return;
    if (!groupName.trim()) { setError('Give your group a name.'); return; }
    setError(null);
    setBusy(true);
    try {
      const displayName = user.displayName ?? friendlyNameFromDisplayName(user.email ?? null, user.uid);
      const res = await createGroup({ uid: user.uid, displayName, name: groupName.trim() });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // A group of one is a dead end, so ask for the first invite now, while
      // the new group is the only thing on the screen.
      setMine({ groupId: res.groupId, joinCode: res.joinCode, name: groupName.trim() });
      setMode('invite');
      setBusy(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create group.');
      setBusy(false);
    }
  };

  const onSkip = async () => {
    setBusy(true);
    await finish(mine?.groupId);
  };

  const onInvite = async () => {
    if (!mine || !user?.uid || !code) return;
    if (await textInvite({ uid: user.uid, groupId: mine.groupId, groupName: mineName, code })) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };

  const full = seats.filled >= INVITE_SEATS;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <OnboardingHeader currentStep={6} totalSteps={7} showBack={mode !== 'invite'} onBack={() => (mode === 'choose' ? navigation.goBack() : setMode('choose'))} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <AppText variant="pageTitle" color="primary" style={styles.headline}>
            {mode === 'invite' ? (full ? 'Full house' : 'Bring your five') : mode === 'join' && preview ? `Join ${preview.name}` : 'Find your people'}
          </AppText>
          <AppText variant="body" color="secondary" style={styles.subtext}>
            {mode === 'invite'
              ? full
                ? 'Five invites out. Nobody left behind.'
                : 'Who would notice if you quit? Ask them in. When someone joins, you both get a streak freeze.'
              : mode === 'join' && preview
              ? 'Your invite is ready. One tap and you are in.'
              : 'Join with a code from a friend, or start a group and bring them in.'}
          </AppText>

          {mode === 'invite' && mine && user ? (
            <View style={styles.form}>
              <InviteSeats uid={user.uid} groupId={mine.groupId} groupName={mineName} code={code} filled={seats.filled} joined={seats.joined} />
            </View>
          ) : mode === 'choose' ? (
            <View style={styles.choices}>
              <TouchableOpacity style={styles.choice} onPress={() => setMode('join')} activeOpacity={0.85}>
                <View style={styles.choiceIcon}><Icon source="account-multiple-plus-outline" size={22} color={colors.primary} /></View>
                <View style={{ flex: 1 }}>
                  <AppText variant="rowTitle" color="primary">Join with a code</AppText>
                  <AppText variant="rowSubtitle" color="muted">Someone shared a 6-character code</AppText>
                </View>
                <Icon source="chevron-right" size={22} color={colors.textMuted} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.choice} onPress={() => setMode('create')} activeOpacity={0.85}>
                <View style={styles.choiceIcon}><Icon source="plus" size={22} color={colors.primary} /></View>
                <View style={{ flex: 1 }}>
                  <AppText variant="rowTitle" color="primary">Create a group</AppText>
                  <AppText variant="rowSubtitle" color="muted">Start one and bring your people in</AppText>
                </View>
                <Icon source="chevron-right" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          ) : mode === 'join' ? (
            <View style={styles.form}>
              <TextField label="Join code" autoCapitalize="characters" autoCorrect={false} value={joinCode} onChangeText={setJoinCode} editable={!busy} placeholder="ABC123" />
              {preview ? (
                <AppText variant="rowSubtitle" color="secondary">
                  You're joining <AppText variant="rowSubtitle" color="primary">{preview.name}</AppText>
                </AppText>
              ) : null}
              {error ? <AppText variant="rowSubtitle" color="danger" style={styles.error}>{error}</AppText> : null}
              <PrimaryButton onPress={onJoin} loading={busy} disabled={busy || joinCode.trim().length < 6} style={styles.cta}>
                {preview ? `Join ${preview.name}` : 'Join group'}
              </PrimaryButton>
            </View>
          ) : (
            <View style={styles.form}>
              <TextField label="Group name" value={groupName} onChangeText={setGroupName} editable={!busy} placeholder="Iron Circle" />
              {error ? <AppText variant="rowSubtitle" color="danger" style={styles.error}>{error}</AppText> : null}
              <PrimaryButton onPress={onCreate} loading={busy} disabled={busy || !groupName.trim()} style={styles.cta}>Create group</PrimaryButton>
            </View>
          )}
        </ScrollView>

        <View style={styles.footer}>
          {mode === 'invite' ? (
            <>
              <PrimaryButton onPress={() => (full ? void onSkip() : void onInvite())} loading={busy} disabled={busy}>
                {full ? 'Continue' : seats.filled ? 'Text another friend' : 'Text a friend'}
              </PrimaryButton>
              {/* Always a way through: this asks, it never locks anyone out. */}
              {full ? null : (
                <TouchableOpacity onPress={onSkip} disabled={busy} style={styles.skip} accessibilityRole="button">
                  <AppText variant="cardLabel" color="secondary">{seats.filled ? 'Continue' : "I'll do this later"}</AppText>
                </TouchableOpacity>
              )}
            </>
          ) : (
            <TouchableOpacity onPress={onSkip} disabled={busy} style={styles.skip}>
              <AppText variant="rowSubtitle" color="muted">Skip for now</AppText>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 24 },
  headline: {},
  subtext: { marginTop: spacing.sm, lineHeight: 22 },
  choices: { marginTop: spacing.xl, gap: spacing.md },
  choice: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.base,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderCard,
    borderRadius: radius.tile, padding: spacing.base,
  },
  choiceIcon: { width: 40, height: 40, borderRadius: radius.tile, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  form: { marginTop: spacing.xl, gap: spacing.md },
  error: { marginTop: spacing.xs },
  cta: { marginTop: spacing.sm },
  footer: { paddingHorizontal: 24, paddingBottom: 16 },
  skip: { alignItems: 'center', paddingVertical: spacing.md },
});
