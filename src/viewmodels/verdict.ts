import type { ChecklistType } from './today';

export type VerdictInput = {
  /** Only the things this member tracks: buildTodayChecklist drops the rest. */
  items: Array<{ type: ChecklistType; logged: boolean }>;
  resting: boolean;
  /** Days with a workout this week, today included. */
  workoutsDone: number;
  /** Weekly workout goal. 0 = no goal. */
  workoutsTarget: number;
  /** Days left in the week, today included. */
  daysLeft: number;
};

const NAME: Record<ChecklistType, string> = { calories: 'Calories', workout: 'Workout', weight: 'Weight' };
const LOWER: Record<ChecklistType, string> = { calories: 'calories', workout: 'workout', weight: 'weight' };

const workouts = (n: number) => `${n} workout${n === 1 ? '' : 's'}`;
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const listOf = (types: ChecklistType[]) => {
  const words = types.map((t, i) => (i === 0 ? NAME[t] : LOWER[t]));
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
};

/**
 * One plain line that reads the day. It only ever mentions what the member
 * tracks, so someone who logs workouts alone never hears about calories.
 */
export function todayVerdict({ items, resting, workoutsDone, workoutsTarget, daysLeft }: VerdictInput): string | null {
  if (!items.length) return null;
  const loggedTypes = items.filter((i) => i.logged).map((i) => i.type);
  const missing = items.filter((i) => !i.logged).map((i) => i.type);
  const trained = loggedTypes.includes('workout');
  const left = Math.max(0, workoutsTarget - workoutsDone);
  const hitWeek = workoutsTarget > 0 && left === 0;

  if (resting && !trained) {
    return left > 0 && daysLeft > 1 ? `Rest day. ${workouts(left)} left this week.` : 'Rest day. Back at it tomorrow.';
  }

  if (!missing.length) {
    if (hitWeek) return workoutsDone > workoutsTarget ? 'Day done, and past your weekly goal.' : 'Day done. That closes your workouts this week.';
    if (left > 0 && daysLeft > 1) return `Day done. ${workouts(left)} left this week.`;
    return 'Day done.';
  }

  if (trained) return `Workout's in. ${listOf(missing)} left today.`;

  const lead = loggedTypes.length ? `${listOf(loggedTypes)} in. ` : '';
  if (hitWeek) {
    const rest = missing.filter((t) => t !== 'workout');
    return rest.length ? `${lead}Workouts are done for the week. ${listOf(rest)} left today.` : `${lead}Workouts are done for the week.`;
  }
  if (workoutsTarget <= 0) return lead ? `${lead}${listOf(missing)} left today.` : 'Nothing logged yet today.';
  if (left > daysLeft) return `${lead}The weekly goal is out of reach. A workout today still counts.`;
  if (left === daysLeft) {
    return left === 1 ? `${lead}Last day. One workout closes the week.` : `${lead}${workouts(left)}, ${days(daysLeft)}. Today counts.`;
  }
  return `${lead}${workouts(left)} left, ${days(daysLeft)} to do it.`;
}
