import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import AppText from '../ui/AppText';
import { INVITE_SEATS } from '../../services/invites';
import { colors, spacing } from '../../theme';
import { Big, Pop, Rise, useCompact } from './parts';
import { Title } from './QuestionScenes';

/** Five spots to fill. `children` is the row of seats. */
export default function InviteScene({ title, sub = "It's harder to quit when someone would notice.", filled, groupName, children }: { title: string; sub?: string; filled: number; groupName: string | null | undefined; children: React.ReactNode }) {
  const compact = useCompact();
  const scale = Math.max(0.68, Math.min(1, useWindowDimensions().height / 844));
  const spots = INVITE_SEATS - filled;
  return (
    <>
      <Title sub={sub}>{title}</Title>
      <Rise i={1} style={[styles.spots, compact && { marginTop: spacing.xs }]}>
        <Pop k={spots}><Big size={Math.round((compact ? 112 : 148) * scale)}>{spots}</Big></Pop>
        <View style={{ flex: 1, marginBottom: 16 * scale }}>
          <Big size={30} numberOfLines={2} style={{ color: colors.textSecondary }}>{`${spots === 1 ? 'spot' : 'spots'} left in ${groupName ?? 'your group'}`}</Big>
        </View>
      </Rise>
      <Rise i={2} style={{ marginTop: spacing.lg }}>{children}</Rise>
      <Rise i={3} style={[styles.reward, compact && { marginTop: spacing.md }]}>
        <AppText variant="rowTitle" color="primary">A streak freeze for you both</AppText>
        <AppText variant="body" color="secondary">You each get one when someone new joins from your invite.</AppText>
      </Rise>
    </>
  );
}

const styles = StyleSheet.create({
  spots: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, marginTop: spacing.lg },
  reward: { marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider, gap: 2 },
});
