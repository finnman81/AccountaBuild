import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

import AppText from '../ui/AppText';
import Card from '../ui/Card';
import ProgressBar from '../ui/ProgressBar';
import { colors, spacing } from '../../theme';

export type GoalChip = {
  key: 'workouts' | 'calories' | 'weight';
  /** Capped at goal: the board shows completion, not overtime. */
  done: number;
  goal: number;
};

export type GoalRow = {
  uid: string;
  name: string;
  isMe: boolean;
  chips: GoalChip[];
  done: number;
  goal: number;
};

type Status = 'done' | 'onPace' | 'offPace' | 'behind';

const NAME: Record<GoalChip['key'], string> = { workouts: 'workouts', calories: 'calorie days', weight: 'weigh-ins' };

const ORDER: Record<Status, number> = { behind: 0, offPace: 1, onPace: 2, done: 3 };
const LABEL: Record<Status, string> = { behind: 'Behind', offPace: 'Off pace', onPace: 'On pace', done: 'Done' };

/**
 * PACE-RELATIVE, same thresholds as the old group bars: on Monday everyone is
 * at ~1/7 by definition, which is on pace, not a crisis. Red needs a genuinely
 * bad pace AND enough week elapsed to mean it.
 */
export function goalStatus(done: number, goal: number, elapsedDays: number): Status {
  if (goal <= 0) return 'onPace';
  if (done >= goal) return 'done';
  const days = Math.max(1, Math.min(7, elapsedDays));
  const pct = done / goal;
  const pace = pct / (days / 7);
  if (pct >= 0.8 || pace >= 0.9) return 'onPace';
  if (pace < 0.5 && days >= 3) return 'behind';
  return 'offPace';
}

function statusColor(s: Status): string {
  if (s === 'done' || s === 'onPace') return colors.success;
  if (s === 'behind') return colors.danger;
  return colors.warning;
}

/**
 * Weekly goals, one row per member. Replaces the three group-total bars,
 * which described nobody: "workouts 31/58" names no one to cheer or nudge.
 * A row shows THAT someone logged a weigh-in or a calorie day, never the
 * number, so there is no privacy surface beyond the consistency matrix.
 *
 * Behind first: the point of the page is who needs a hand this week.
 */
export default function GoalBoard({
  rows,
  noGoals,
  elapsedDays,
  onPressMember,
  onPressMe,
}: {
  rows: GoalRow[];
  /** Names of active members with no weekly targets set. */
  noGoals: string[];
  elapsedDays: number;
  onPressMember: (uid: string) => void;
  onPressMe: () => void;
}) {
  const withStatus = rows
    .map((r) => ({ row: r, status: goalStatus(r.done, r.goal, elapsedDays) }))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.row.done / a.row.goal - b.row.done / b.row.goal || a.row.name.localeCompare(b.row.name));
  const onTrack = withStatus.filter((x) => x.status === 'done' || x.status === 'onPace').length;

  return (
    <Card>
      <View style={styles.head}>
        <AppText variant="cardTitle" color="primary">Goal board</AppText>
        {withStatus.length ? (
          <AppText variant="stat" color={onTrack === withStatus.length ? 'success' : 'secondary'}>
            {`${onTrack} of ${withStatus.length} on pace`}
          </AppText>
        ) : null}
      </View>
      {withStatus.length ? null : (
        <AppText variant="body" color="secondary" style={{ marginTop: 4 }}>No goals set yet. Members set weekly targets in Goals.</AppText>
      )}

      {withStatus.map(({ row, status }, i) => (
        <TouchableOpacity
          key={row.uid}
          activeOpacity={0.7}
          onPress={() => (row.isMe ? onPressMe() : onPressMember(row.uid))}
          style={[styles.row, i > 0 && styles.divided]}
          accessibilityRole="button"
          accessibilityLabel={`${row.isMe ? 'You' : row.name}, ${LABEL[status]}`}
        >
          <View style={styles.line}>
            <AppText variant="rowTitle" color="primary" numberOfLines={1} style={{ flexShrink: 1 }}>
              {row.isMe ? 'You' : row.name}
            </AppText>
            {/* On pace is the normal case, so only the exceptions get a word. */}
            {status === 'onPace' ? null : (
              <AppText variant="cardLabel" style={{ color: statusColor(status) }}>{LABEL[status]}</AppText>
            )}
          </View>
          <AppText variant="cardLabel" color="secondary" style={styles.detail} numberOfLines={1}>
            {row.chips.map((c) => `${c.done}/${c.goal} ${NAME[c.key]}`).join('   ')}
          </AppText>
          <ProgressBar progress={row.done / row.goal} height={4} color={statusColor(status)} />
        </TouchableOpacity>
      ))}

      {noGoals.length ? (
        <AppText variant="cardLabel" color="muted" style={styles.noGoals}>
          {`No goals yet: ${noGoals.join(', ')}`}
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.xs },
  row: { paddingVertical: spacing.md },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  detail: { fontVariant: ['tabular-nums'], marginTop: 2, marginBottom: spacing.sm },
  noGoals: { marginTop: spacing.sm, lineHeight: 18 },
});
