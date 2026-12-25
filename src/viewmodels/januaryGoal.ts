/**
 * "Set your January goal": asked Jan 1 to 3, counts from Monday, Jan 4.
 *
 * Weekly targets are locked mid-week, and the daily streak judges this week by
 * the target on the profile. So the goal is saved for scoring right away (the
 * week in progress is scored from its own snapshot), and the profile copy
 * waits for Monday: `profileFromWeek` on the goal says when.
 */
export const JANUARY_GOAL = { fromYmd: '2027-01-01', untilYmd: '2027-01-03', startsWeek: '2027-W01', startLabel: 'Monday, Jan 4' } as const;

export function januaryGoalOpen(today: string): boolean {
  return today >= JANUARY_GOAL.fromYmd && today <= JANUARY_GOAL.untilYmd;
}

/** The target to copy to the profile now, or null when nothing is waiting. */
export function profileTargetDue(goal: any, weekId: string): number | null {
  const from = goal?.profileFromWeek;
  const n = Math.round(Number(goal?.targetWorkoutsPerWeek));
  if (typeof from !== 'string' || weekId < from || !(n >= 1 && n <= 7)) return null;
  return n;
}
