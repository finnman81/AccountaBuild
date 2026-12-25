import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Text from '../ui/Text';
import { Icon } from 'react-native-paper';

import RankEmblem from '../ui/RankEmblem';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import type { Tier } from '../../mmr/types';
import PressableScale from '../ui/PressableScale';

const ROMAN = ['', 'I', 'II', 'III', 'IV'];

type Props = {
  /** One plain line that reads the day (viewmodels/verdict). */
  verdict?: string | null;
  groupName: string;
  groupLogoURL?: string | null;
  userName: string;
  dateLabel: string;
  greeting: string;
  unreadCount?: number;
  unreadChat?: number;
  rankTier?: Tier | null;
  rankDivision?: number | null;
  /** Current daily streak; the chip renders only when > 0. */
  streakDays?: number;
  /** Past the 6 PM cutoff without logging — chip turns red ("save it"). */
  streakAtRisk?: boolean;
  onSwitchGroup: () => void;
  onChat: () => void;
  onBell: () => void;
  /** Tap the rank chip to open the FP explainer. */
  onExplainFp?: () => void;
};

function GroupTile({ name, logoURL }: { name: string; logoURL?: string | null }) {
  if (logoURL) {
    return <Image source={{ uri: logoURL }} style={styles.tileImg} resizeMode="cover" />;
  }
  const initials = name.trim().slice(0, 2).toUpperCase();
  return (
    <View style={[styles.tileImg, styles.tilePlaceholder]}>
      <Text style={[typography.chip, { color: colors.textSecondary }]}>{initials}</Text>
    </View>
  );
}

function StreakChip({ days, atRisk }: { days: number; atRisk: boolean }) {
  return (
    <View
      style={[styles.streakChip, atRisk ? styles.streakChipRisk : styles.streakChipSafe]}
      accessibilityLabel={atRisk ? `${days} day streak, log today to keep it` : `${days} day streak`}
    >
      <Icon source="fire" size={15} color={atRisk ? colors.danger : colors.success} />
      <Text style={[styles.streakChipText, { color: atRisk ? colors.danger : colors.success }]}>{days}</Text>
    </View>
  );
}

function RankChip({ tier, division, onPress }: { tier: Tier; division?: number | null; onPress?: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      style={styles.rankChip}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? 'How Fitness Points work' : undefined}
    >
      <RankEmblem tier={tier} inline size={16} />
      <Text style={styles.rankChipText}>
        {tier}{division ? ` ${ROMAN[division]}` : ''}
      </Text>
      {/* The survey found 4 of 5 could not explain FP while naming it as the
          reason they open the app. The rank chip is where they look, so it is
          where the explanation lives. */}
      {onPress ? <Text style={styles.rankChipHint}>?</Text> : null}
    </PressableScale>
  );
}

export default function TodayHeader({
  groupName,
  groupLogoURL,
  userName,
  dateLabel,
  greeting,
  unreadCount = 0,
  unreadChat = 0,
  rankTier,
  rankDivision,
  streakDays = 0,
  streakAtRisk = false,
  onSwitchGroup,
  onChat,
  onBell,
  onExplainFp,
  verdict = null,
}: Props) {
  return (
    <View>
      <View style={styles.topRow}>
        <PressableScale onPress={onSwitchGroup} style={styles.groupChip} accessibilityRole="button">
          <GroupTile name={groupName} logoURL={groupLogoURL} />
          <Text style={styles.groupName} numberOfLines={1}>
            {groupName}
          </Text>
          <Icon source="chevron-down" size={18} color={colors.onWash} />
        </PressableScale>

        <View style={styles.actions}>
          {streakDays > 0 ? <StreakChip days={streakDays} atRisk={streakAtRisk} /> : null}
          {rankTier ? <RankChip tier={rankTier} division={rankDivision} onPress={onExplainFp} /> : null}
          <PressableScale
            onPress={onChat}
            style={[styles.iconBtn, unreadChat > 0 && styles.iconBtnHighlight]}
            accessibilityRole="button"
            accessibilityLabel={unreadChat > 0 ? 'Group chat, new messages' : 'Group chat'}
          >
            <Icon source={unreadChat > 0 ? 'chat' : 'chat-outline'} size={26} color={colors.primary} />
            {unreadChat > 0 && <View style={styles.dot} />}
          </PressableScale>
          <PressableScale onPress={onBell} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={unreadCount > 0 ? `Activity, ${unreadCount} new` : 'Activity'}>
            <Icon source={unreadCount > 0 ? 'bell' : 'bell-outline'} size={26} color={colors.primary} />
            {unreadCount > 0 && (
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </PressableScale>
        </View>
      </View>
      {/* One quiet line. The rank strip below it is the headline. */}
      <Text style={styles.dateEyebrow} numberOfLines={1}>
        {userName ? `${greeting}, ${userName}` : greeting}. {dateLabel}.
      </Text>
      {/* Holds its line while logs load, so nothing below it moves. */}
      <Text style={styles.verdict} numberOfLines={2}>{verdict ?? ' '}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // The name gives way (ellipsis) before the chips do: a fixed-width name
  // used to run under the streak chip once streak + rank + icons shared the row.
  groupChip: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, marginRight: 6 },
  tileImg: { width: 34, height: 34, borderRadius: 8, backgroundColor: colors.surface2 },
  tilePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  groupName: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, marginLeft: 10, flexShrink: 1, maxWidth: 140 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  rankChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface2,
    borderRadius: 6,
    paddingLeft: 5,
    paddingRight: 9,
    paddingVertical: 4,
    marginRight: 4,
  },
  rankChipHint: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    marginLeft: 1,
  },
  rankChipText: { ...typography.chip, color: colors.textPrimary },
  streakChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: 4,
  },
  streakChipSafe: { backgroundColor: colors.successTint },
  streakChipRisk: { backgroundColor: colors.dangerTint },
  streakChipText: { ...typography.chip },
  iconBtn: { width: 42, height: 42, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  iconBtnHighlight: { backgroundColor: colors.primaryTint },
  dot: { position: 'absolute', top: 7, right: 7, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary, borderWidth: 1.5, borderColor: colors.background },
  countBadge: {
    position: 'absolute', top: 4, right: 3, minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3, borderWidth: 1.5, borderColor: colors.background,
  },
  countBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  verdict: { ...typography.title, lineHeight: 24, color: colors.textPrimary, marginTop: 4 },
  dateEyebrow: { fontSize: 14, color: colors.onWash, marginTop: 16 },
});
