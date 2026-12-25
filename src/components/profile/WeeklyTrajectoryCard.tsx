import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from 'react-native-paper';
import AppText from '../ui/AppText';
import Card from '../ui/Card';
import PressableScale from '../ui/PressableScale';
import AnimatedNumber from '../ui/AnimatedNumber';
import { colors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import type { MmrProjection } from '../../services/mmrProjection';
import { bandForMMR, bandOrderIndex } from '../../mmr/ranks';

type Props = {
  projection: MmrProjection | null;
  /** Current daily streak (days) — powers the bad-week salvage line. */
  dailyStreak?: number;
  onViewDetails?: () => void;
  /** Rows for the week's habits, above the link. */
  children?: React.ReactNode;
};

export default function WeeklyTrajectoryCard({ projection, dailyStreak = 0, onViewDetails, children }: Props) {
  const { status, statusColor, statusText, primaryParts, rankPhrase, hintLine } = useMemo(() => {
    if (!projection) {
      return {
        status: 'unknown' as const,
        statusColor: colors.textMuted,
        statusText: 'Your score shows up after your first log.',
        primaryParts: { sign: null as string | null, delta: null as number | null },
        rankPhrase: 'Log something to start the week',
        hintLine: null as string | null,
      };
    }

    const deltaMMR = projection.deltaMMRProjected;
    const sign = deltaMMR >= 0 ? '+' : '−';
    const currentBand = bandForMMR(projection.mmrBefore);
    const projectedBand = bandForMMR(projection.mmrProjected);

    // Determine status
    let status: 'promotion' | 'holding' | 'risk' = 'holding';
    let statusColor: string = colors.warning;
    let statusText = 'Holding';

    if (projection.firstWeek && !projection.completedIfEndedNow) {
      // First week can't cost FP (firstWeekGrace). "On pace to miss" on a
      // new member's first day read as a penalty they weren't going to pay.
      status = 'holding';
      statusColor = colors.success;
      statusText = 'First week: nothing to lose, every log counts';
    } else if (projection.weekJustStarted) {
      status = 'holding';
      statusColor = colors.textSecondary;
      statusText = 'Week just started. First log sets your pace';
    } else if (projection.missedIfEndedNow && projection.demotionPossible) {
      // Only when a demotion is genuinely reachable this week (worst case run
      // through the real rules, shield included).
      status = 'risk';
      statusColor = colors.danger;
      statusText = 'Demotion risk';
    } else if (projection.missedIfEndedNow) {
      // On pace to miss the week: a real penalty, but the rank is safe. Saying
      // "demotion risk" here was false and trained people to ignore the banner.
      status = 'risk';
      statusColor = colors.warning;
      statusText = 'On pace to miss the week';
    } else if (projectedBand.tier !== currentBand.tier || (projectedBand.division && currentBand.division && projectedBand.division > currentBand.division)) {
      status = 'promotion';
      statusColor = colors.success;
      statusText = 'Promotion likely';
    } else if (deltaMMR > 0) {
      status = 'holding';
      statusColor = colors.success;
      statusText = 'On track';
    }

    // Primary line
    const projectedTier = projection.projectedTier;
    const projectedDiv = projection.projectedDivision;
    const roman = projectedDiv === 1 ? 'I' : projectedDiv === 2 ? 'II' : projectedDiv === 3 ? 'III' : projectedDiv === 4 ? 'IV' : '';
    const projectedRankLabel = projectedDiv ? `${projectedTier} ${roman}` : projectedTier;
    // "On track FOR" only makes sense when the rank is somewhere you aren't yet.
    // The line was unconditional, so a steady week read "On track for Gold II"
    // to someone already sitting in Gold II — a destination they'd arrived at.
    const projectedIdx = bandOrderIndex({ tier: projectedTier, division: projectedDiv } as any);
    const currentIdx = bandOrderIndex(currentBand);
    const rankPhrase =
      projectedIdx > currentIdx
        ? `On track for ${projectedRankLabel}`
        : projectedIdx < currentIdx
          ? `Slipping to ${projectedRankLabel}`
          : `Holding ${projectedRankLabel}`;
    const primaryParts = projection.weekJustStarted
      ? { sign: null as string | null, delta: null as number | null }
      : { sign, delta: Math.abs(Math.round(deltaMMR)) };

    // Bad-Monday salvage: the math already forgives a slow start (adherence is
    // weekly totals) — say so. Behind but completable -> show the exact path.
    // Out of reach -> point at the daily streak, the game that's still alive.
    let hintLine: string | null = null;
    if (!projection.weekJustStarted && !projection.completedIfEndedNow && !projection.firstWeek) {
      const needW = projection.workoutsTarget > 0 ? Math.max(0, projection.workoutsTarget - projection.workoutsDone) : 0;
      const needC = projection.calorieDaysTarget > 0 ? Math.max(0, projection.calorieDaysTarget - projection.calorieDaysDone) : 0;
      const winnable = needW <= projection.daysLeft && needC <= projection.daysLeft;
      if (winnable && (needW > 0 || needC > 0)) {
        const parts = [
          needW > 0 ? `${needW} workout${needW === 1 ? '' : 's'}` : null,
          needC > 0 ? `${needC} calorie day${needC === 1 ? '' : 's'}` : null,
        ].filter(Boolean);
        hintLine = `Complete week still in reach: ${parts.join(' + ')} in ${projection.daysLeft} day${projection.daysLeft === 1 ? '' : 's'}.`;
      } else if (!winnable) {
        hintLine =
          dailyStreak > 0
            ? `This week's out of reach, but your ${dailyStreak}-day streak isn't. Keep logging.`
            : 'This week got away. Keep logging daily and Monday is a fresh start.';
      }
    }

    return {
      status,
      statusColor,
      statusText,
      primaryParts,
      rankPhrase,
      hintLine,
    };
  }, [projection, dailyStreak]);

  return (
    <Card tier="hero" style={{ gap: spacing.base }}>
      <View style={styles.head}>
        <AppText variant="cardTitle" color="primary">This week</AppText>
        {primaryParts.delta != null ? (
          <View style={styles.delta}>
            <AppText variant="numberMd" color="primary">{primaryParts.sign}</AppText>
            <AnimatedNumber value={primaryParts.delta} style={[typography.numberMd, { color: colors.textPrimary }]} />
            <AppText variant="numberMd" color="primary"> FP</AppText>
          </View>
        ) : null}
      </View>
      <View style={{ gap: 4 }}>
        <AppText variant="rowTitle" color="primary">{rankPhrase}</AppText>
        {/* Color only when something is wrong; a good week doesn't need it. */}
        <AppText variant="body" color="secondary" style={[styles.text, status === 'risk' ? { color: statusColor } : null]}>{statusText}</AppText>
        {hintLine ? <AppText variant="body" color="secondary" style={styles.text}>{hintLine}</AppText> : null}
        {projection && projection.whatIf.workout > 0 ? (
          <AppText variant="body" color="secondary" style={styles.text}>{`Your next workout is worth about ${projection.whatIf.workout} FP.`}</AppText>
        ) : null}
      </View>
      {children}
      {onViewDetails ? (
        <PressableScale onPress={onViewDetails} style={styles.link} accessibilityRole="button">
          <AppText variant="rowTitle" color="primary">See the math</AppText>
          <Icon source="chevron-right" size={20} color={colors.textMuted} />
        </PressableScale>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  delta: { flexDirection: 'row', alignItems: 'baseline' },
  text: { lineHeight: 21 },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.md, minHeight: 36 },
});
