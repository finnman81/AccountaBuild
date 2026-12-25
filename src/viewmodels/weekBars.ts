import type { GroupLog } from '../services/logs';

export type WeekBars = { workouts: number[]; minutes: number[]; lbDropped: number[] };

/**
 * One value per day, Monday first, for the small charts in the group's tiles.
 * `lbDropped` is the running total by that day, so its last bar matches the
 * tile's number. Days after `today` stay 0.
 */
export function buildWeekBars(logs: Pick<GroupLog, 'uid' | 'type' | 'date' | 'payload'>[], weekDates: string[], today: string): WeekBars {
  const workouts = weekDates.map(() => 0);
  const minutes = weekDates.map(() => 0);
  const weights: Record<string, Array<{ day: number; lb: number }>> = {};
  for (const l of logs) {
    const day = weekDates.indexOf(l.date);
    if (day < 0) continue;
    const p = (l.payload ?? {}) as Record<string, unknown>;
    if (l.type === 'workout') {
      workouts[day]! += 1;
      minutes[day]! += Number(p.durationMinutes) || 0;
    } else if (l.type === 'weight') {
      const lb = Number(p.weight);
      if (Number.isFinite(lb) && lb > 0) (weights[l.uid] ??= []).push({ day, lb });
    }
  }
  const lbDropped = weekDates.map((date, day) => {
    if (date > today) return 0;
    let sum = 0;
    for (const list of Object.values(weights)) {
      const seen = list.filter((w) => w.day <= day);
      if (seen.length > 1) sum += Math.max(0, seen[0]!.lb - seen[seen.length - 1]!.lb);
    }
    return sum;
  });
  return { workouts, minutes, lbDropped };
}
