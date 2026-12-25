import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../ui/AppText';
import Card from '../ui/Card';
import MiniBars from '../ui/MiniBars';
import { colors, spacing } from '../../theme';
import { formatMinutesHM } from '../../utils/formatters';

export type CrewWeekStats = {
  /** One value per day, Monday first (viewmodels/weekBars). */
  bars: { workouts: number[]; minutes: number[]; lbDropped: number[] };
  todayIndex: number;
  workouts: number;
  minutes: number;
  /** Sum of per-member weight DROPPED this week (first→last weigh-in), lb. */
  lbDropped: number;
  longestSession: { name: string; minutes: number } | null;
  biggestDay: { label: string; minutes: number } | null;
  mostConsistent: { name: string; days: number } | null;
  deltas: { workouts: number | null; minutes: number | null };
  /** Same-point-last-week baselines — the small grey number under the value. */
  prev: { workouts: number | null; minutes: number | null };
};

/**
 * Big value, colored ▲▼, and the small grey baseline underneath saying what
 * it's being compared against. Hairlines between, no boxes inside the card.
 */
function Tile({ first, value, label, delta, prev, bars, todayIndex }: { first?: boolean; value: string; label: string; delta?: number | null; prev?: string | null; bars: number[]; todayIndex: number }) {
  return (
    <View style={[styles.tile, !first && styles.divided]}>
      <View style={styles.valueRow}>
        <AppText variant="numberMd" color="primary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {value}
        </AppText>
        {delta != null && delta !== 0 ? (
          <AppText variant="label" style={{ color: delta > 0 ? colors.success : colors.danger }}>
            {delta > 0 ? '▲' : '▼'}
          </AppText>
        ) : null}
      </View>
      <AppText variant="rowSubtitle" color="secondary" numberOfLines={1}>{label}</AppText>
      <MiniBars values={bars} todayIndex={todayIndex} />
      {prev ? <AppText variant="label" color="muted" numberOfLines={1}>{prev} last week</AppText> : null}
    </View>
  );
}

/**
 * TOTALS, not averages. "The crew logged 2,140 minutes" scales with effort and
 * feels collective; "average 47m" describes nobody (and averaged calories
 * across cutters and bulkers was actively misleading — deliberately absent).
 */
export default function CrewWeekCard({ stats }: { stats: CrewWeekStats }) {
  const records: string[] = [];
  if (stats.longestSession) records.push(`Longest session: ${stats.longestSession.name}, ${stats.longestSession.minutes}m`);
  if (stats.biggestDay) records.push(`Biggest day: ${stats.biggestDay.label}`);
  if (stats.mostConsistent) records.push(`Most days logged: ${stats.mostConsistent.name}, ${stats.mostConsistent.days}`);

  return (
    <Card tier="hero">
      <AppText variant="cardTitle" color="primary">Your group this week</AppText>
      <AppText variant="rowSubtitle" color="secondary" style={{ marginTop: 2, marginBottom: spacing.md }}>
        Compared with last week at this point
      </AppText>
      <View style={styles.tiles}>
        <Tile
          first
          value={String(stats.workouts)}
          label="Workouts"
          bars={stats.bars.workouts}
          todayIndex={stats.todayIndex}
          delta={stats.deltas.workouts}
          prev={stats.prev.workouts != null ? String(stats.prev.workouts) : null}
        />
        <Tile
          value={formatMinutesHM(stats.minutes)}
          label="Trained"
          bars={stats.bars.minutes}
          todayIndex={stats.todayIndex}
          delta={stats.deltas.minutes}
          prev={stats.prev.minutes != null ? formatMinutesHM(stats.prev.minutes) : null}
        />
        <Tile
          value={stats.lbDropped > 0 ? `${Math.round(stats.lbDropped * 10) / 10} lb` : '-'}
          label="Dropped"
          bars={stats.bars.lbDropped}
          todayIndex={stats.todayIndex}
        />
      </View>
      {records.length ? (
        <View style={styles.records}>
          {records.map((r) => (
            <AppText key={r} variant="rowSubtitle" color="secondary" style={styles.recordLine}>{r}</AppText>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row' },
  tile: { flex: 1, gap: 2, paddingRight: spacing.sm },
  divided: { borderLeftWidth: 1, borderLeftColor: colors.divider, paddingLeft: spacing.md },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  records: { marginTop: spacing.md, gap: 4 },
  recordLine: { lineHeight: 19 },
});
