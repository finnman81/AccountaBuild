import React from 'react';
import AppText from '../ui/AppText';
import type { MmrState } from '../../services/mmrState';
import type { MmrWeeklySummary } from '../../services/mmrWeekly';
import type { MmrProjection } from '../../services/mmrProjection';
import { demotionRisk } from '../../mmr/risk';
import { getWeekProgress } from '../../utils/dates';

type Props = {
  mmrState: MmrState | null;
  latestWeekly: MmrWeeklySummary | null;
  projection?: MmrProjection | null;
};

/** One plain line inside the week card, only when the rank could really drop. */
export default function RiskBanner({ mmrState, latestWeekly, projection }: Props) {
  const risk = React.useMemo(() => {
    if (!mmrState) return null;
    if (projection?.firstWeek) return null; // first week can't cost FP
    
    // Calculate week progress (0-1, where 1 = end of week)
    const weekProgress = getWeekProgress();
    
    // Calculate week completion from projection (most accurate) or default to 0
    // projection.A_total is the average adherence across all enabled goals (0-1)
    const weekCompletion = projection?.A_total ?? 0;
    
    return demotionRisk({
      mmr: mmrState.mmr,
      consecutiveMissedWeeks: mmrState.consecutiveMissedWeeks,
      tierShieldWeeksRemaining: mmrState.tierShieldWeeksRemaining,
      missedLastWeek: Boolean(latestWeekly?.missedWeek),
      weekProgress,
      weekCompletion,
    });
  }, [latestWeekly?.missedWeek, mmrState, projection?.A_total]);

  if (!risk || risk.level === 'none') return null;
  return <AppText variant="body" color="danger" style={{ lineHeight: 21 }}>{risk.message}</AppText>;
}
