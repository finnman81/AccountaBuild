import React, { useContext, useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, Linking, Platform } from 'react-native';
import { Icon } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import Constants from 'expo-constants';

import { AuthContext } from '../store/AuthContext';
import { getNotifLevelSettings } from '../services/appSettings';
import { canFindFriends } from '../services/friends';
import { isPreviewAccount } from '../services/newYear';
import { deleteMyAccount } from '../services/accountDeletion';
import { SUPPORT_EMAIL } from './LegalScreen';
import { APP_STORE_REVIEW_URL } from '../constants/links';
import AppText from '../components/ui/AppText';
import { colors, radius, spacing } from '../theme';

function NavRow({ title, value, onPress, divider = true }: { title: string; value?: string; onPress?: () => void; divider?: boolean }) {
  return (
    <>
      <TouchableOpacity style={styles.row} onPress={onPress} disabled={!onPress} activeOpacity={0.7}>
        <AppText variant="rowTitle" color="primary" style={{ flex: 1 }}>{title}</AppText>
        {value ? <AppText variant="rowSubtitle" color="muted" style={{ marginRight: spacing.sm }}>{value}</AppText> : null}
        {onPress ? <Icon source="chevron-right" size={20} color={colors.textMuted} /> : null}
      </TouchableOpacity>
      {divider ? <View style={styles.divider} /> : null}
    </>
  );
}

export default function SettingsScreen() {
  const { user, logout } = useContext(AuthContext);
  const [deleting, setDeleting] = useState(false);
  const nav = useNavigation<any>();
  const [levelLabel, setLevelLabel] = useState('');
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (user?.uid) void isPreviewAccount(user.uid).then(setPreview);
  }, [user?.uid]);

  // Re-read on focus: the level changes on the screen this row opens.
  useEffect(() => {
    const read = () =>
      void getNotifLevelSettings(user?.uid).then((s) =>
        setLevelLabel(s.level === 'quiet' ? 'Quiet' : s.level === 'standard' ? 'Standard' : s.level === 'allin' ? 'All in' : s.level === 'custom' ? 'Custom' : 'Choose a level'),
      );
    read();
    return nav.addListener('focus', read);
  }, [nav, user?.uid]);

  const version = Constants.expoConfig?.version ?? '';

  const confirmSignOut = () =>
    Alert.alert('Sign out', 'Sign out of AccountaBuild?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void logout() },
    ]);

  /**
   * Two-step confirm, because this is irreversible. Apple requires account
   * deletion to be reachable in-app (Guideline 5.1.1(v)); the second prompt is
   * ours — an accidental tap shouldn't end someone's streak history.
   */
  const runDelete = async () => {
    setDeleting(true);
    try {
      await deleteMyAccount();
      // The auth record is gone; onAuthStateChanged drops the app back to the
      // signed-out stack on its own.
      await logout().catch(() => {});
    } catch {
      setDeleting(false);
      Alert.alert(
        'Could not delete',
        'Something went wrong and nothing was deleted. Please try again, or email support if it keeps happening.',
      );
    }
  };

  const confirmDelete = () =>
    Alert.alert(
      'Delete account',
      [
        'This permanently deletes your account, goals, logs, weigh-ins, FP history and badges, and removes you from your groups.',
        '',
        'Your chat messages stay in the conversation but are detached from your name.',
        '',
        'This cannot be undone.',
      ].join('\n'),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Are you sure?', 'Last chance. This is permanent.', [
              { text: 'Keep my account', style: 'cancel' },
              { text: 'Delete forever', style: 'destructive', onPress: () => void runDelete() },
            ]),
        },
      ],
    );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => nav.goBack()} style={styles.back} hitSlop={8}>
          <Icon source="chevron-left" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <AppText variant="pageTitle" color="primary" style={styles.title}>Settings</AppText>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Only accounts in config/app.previewUids. Saves and sends nothing. */}
        {preview ? (
          <>
            <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>Preview</AppText>
            <View style={styles.group}>
              <NavRow title="January 4 flow" value="Saves nothing" onPress={() => nav.navigate('NewYear', { version: 'full', preview: true })} />
              <NavRow title="Short version" value="Joined after Dec 14" onPress={() => nav.navigate('NewYear', { version: 'short', preview: true })} />
              <NavRow title="New member setup" value="Saves nothing" onPress={() => nav.navigate('OnboardingPreview')} />
              <NavRow title="New member, invited" value="By your group" onPress={() => nav.navigate('OnboardingPreview', { invited: true })} divider={false} />
            </View>
          </>
        ) : null}
        <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>Notifications</AppText>
        <View style={styles.group}>
          <NavRow title="Notifications" value={levelLabel} onPress={() => nav.navigate('Notifications')} divider={false} />
        </View>

        <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>Health</AppText>
        <View style={styles.group}>
          <NavRow title="Health, Garmin, Strava, WHOOP" value="Manage" onPress={() => nav.navigate('HealthSettings')} />
          <NavRow title="Auto-log rules" value="Workouts ≥ 15 min" onPress={() => nav.navigate('HealthSettings')} divider={false} />
        </View>

        <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>Account</AppText>
        <View style={styles.group}>
          <NavRow title="Edit profile" onPress={() => nav.navigate('EditProfile')} />
          <NavRow title="Vacation weeks" value="Up to 2 weeks" onPress={() => nav.navigate('Vacation')} />
          <NavRow title="Hibernation" value="Away a month or more" onPress={() => nav.navigate('Hibernation')} />
          {canFindFriends() ? <NavRow title="Friends and contacts" onPress={() => nav.navigate('FindFriends')} /> : null}
          <NavRow title="Blocked users" onPress={() => nav.navigate('BlockedUsers')} />
          <NavRow title="Email" value={user?.email ?? ''} divider={false} />
        </View>

        <AppText variant="eyebrow" color="muted" style={styles.sectionLabel}>Support</AppText>
        <View style={styles.group}>
          <NavRow
            title="Contact support"
            value={SUPPORT_EMAIL}
            onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {})}
          />
          {Platform.OS === 'ios' ? (
            <NavRow title="Rate AccountaBuild" onPress={() => void Linking.openURL(APP_STORE_REVIEW_URL).catch(() => {})} />
          ) : null}
          <NavRow title="Terms & Privacy" onPress={() => nav.navigate('Legal')} divider={false} />
        </View>

        <TouchableOpacity style={styles.signOutCard} onPress={confirmSignOut} activeOpacity={0.8}>
          <AppText variant="rowTitle" color="danger">Sign out</AppText>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.deleteRow}
          onPress={confirmDelete}
          activeOpacity={0.7}
          disabled={deleting}
          accessibilityRole="button"
          accessibilityLabel="Delete account"
        >
          <AppText variant="rowSubtitle" color="muted">
            {deleting ? 'Deleting your account…' : 'Delete account'}
          </AppText>
        </TouchableOpacity>

        <AppText variant="label" color="muted" style={styles.version}>AccountaBuild {version}</AppText>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  title: {},
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  sectionLabel: { marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: spacing.xs },
  group: { backgroundColor: colors.surface, borderRadius: radius.listGroup, borderWidth: 1, borderColor: colors.borderCard, paddingHorizontal: spacing.base },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, gap: spacing.md, minHeight: 52 },
  divider: { height: 1, backgroundColor: colors.divider },
  deleteRow: { marginTop: spacing.md, alignItems: 'center', paddingVertical: spacing.md },
  signOutCard: { marginTop: spacing.xl, backgroundColor: colors.surface, borderRadius: radius.tile, borderWidth: 1, borderColor: colors.borderCard, paddingVertical: spacing.base, alignItems: 'center' },
  version: { textAlign: 'center', marginTop: spacing.lg },
});
