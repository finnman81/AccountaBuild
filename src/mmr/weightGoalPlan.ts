/**
 * Weight-goal PLAN (pure, no Firebase).
 *
 * A member gives two numbers and a speed. Everything else follows:
 *   - the start is their weight today, the start date is today
 *   - loss or gain comes from the two numbers
 *   - the end date comes from the speed, and lands on a Sunday
 *
 * The old form asked for all of it by hand (start weight prefilled from the
 * LAST goal, two typed YYYY-MM-DD dates, a loss/gain switch) and only checked
 * the answers on save. Prod 2026-11-22: a member re-planning a missed goal saw
 * a start weight 17 lb out of date, and the save failed after half the page
 * had been written.
 */
import { endDateForPace, goalWeeks, impliedPace, paceOptions, type PaceId } from './goalPace';

export type PlanChoice = { kind: 'pace'; id: PaceId } | { kind: 'weeks'; weeks: number };

export type WeightGoalPlan = {
  type: 'weightLoss' | 'weightGain';
  startWeight: number;
  goalWeight: number;
  startDate: string;
  targetEndDate: string;
  /** Pounds between start and goal, always positive. */
  lbs: number;
  /** Weeks the scorer sees (never under 4). */
  weeks: number;
  /** Pounds a week the scorer asks for. */
  lbPerWeek: number;
};

export const MIN_WEEKS = 4;
export const MAX_WEEKS = 104;
const MIN_LB = 50;
const MAX_LB = 700;

const noon = (ymd: string) => new Date(`${ymd}T12:00:00`);
const fmt = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The Sunday that closes week number `weeks` from the start. Snaps BACK, so
 * the scorer counts exactly `weeks` (snapping forward would add a week).
 */
export function endDateForWeeks(startYmd: string, weeks: number): string {
  const w = Math.max(MIN_WEEKS, Math.min(MAX_WEEKS, Math.round(weeks)));
  const d = noon(startYmd);
  d.setDate(d.getDate() + w * 7);
  d.setDate(d.getDate() - d.getDay());
  return fmt(d);
}

export type PlanResult = { plan: WeightGoalPlan | null; startError: string | null; goalError: string | null };

/** Check the two numbers and build the plan. Errors are per field, in plain words. */
export function planWeightGoal(input: {
  startLb: number | null;
  goalLb: number | null;
  choice: PlanChoice;
  today: string;
}): PlanResult {
  const { startLb, goalLb, choice, today } = input;
  let startError: string | null = null;
  let goalError: string | null = null;

  if (startLb == null || !Number.isFinite(startLb)) startError = 'Enter your weight today.';
  else if (startLb < MIN_LB || startLb > MAX_LB) startError = 'Check that number.';

  if (goalLb == null || !Number.isFinite(goalLb)) goalError = 'Enter the weight you want to reach.';
  else if (goalLb < MIN_LB || goalLb > MAX_LB) goalError = 'Check that number.';
  else if (!startError && startLb != null) {
    const diff = Math.abs(goalLb - startLb);
    if (diff < 1) goalError = 'Your goal has to differ from your weight today.';
    else if (diff > startLb * 0.5) goalError = 'That is more than half your weight. Check that number.';
  }

  if (startError || goalError || startLb == null || goalLb == null) return { plan: null, startError, goalError };

  const isGain = goalLb > startLb;
  const lbs = Math.abs(goalLb - startLb);
  let targetEndDate: string;
  if (choice.kind === 'weeks') {
    targetEndDate = endDateForWeeks(today, choice.weeks);
  } else {
    const opt = paceOptions(startLb, isGain).find((o) => o.id === choice.id) ?? paceOptions(startLb, isGain)[1]!;
    targetEndDate = endDateForPace(today, lbs, opt.lbPerWeek);
  }
  const weeks = goalWeeks(today, targetEndDate);
  return {
    plan: {
      type: isGain ? 'weightGain' : 'weightLoss',
      startWeight: round1(startLb),
      goalWeight: round1(goalLb),
      startDate: today,
      targetEndDate,
      lbs,
      weeks,
      lbPerWeek: impliedPace(today, targetEndDate, lbs) ?? lbs / weeks,
    },
    startError: null,
    goalError: null,
  };
}

type GoalLike = { type?: string; startWeight?: unknown; goalWeight?: unknown; targetEndDate?: unknown; status?: unknown } | null | undefined;

/** How far a goal got: "17 of 31 lb". Null when the goal has no usable numbers. */
export function goalProgress(goal: GoalLike, currentLb: number | null): { doneLb: number; totalLb: number; isGain: boolean } | null {
  const w0 = Number(goal?.startWeight);
  const wg = Number(goal?.goalWeight);
  if (!Number.isFinite(w0) || !Number.isFinite(wg) || w0 === wg) return null;
  const isGain = wg > w0;
  const totalLb = Math.abs(wg - w0);
  const moved = currentLb != null && Number.isFinite(currentLb) ? (isGain ? currentLb - w0 : w0 - currentLb) : 0;
  return { doneLb: round1(Math.max(0, Math.min(totalLb, moved))), totalLb: round1(totalLb), isGain };
}

/**
 * The one-tap way on from a goal that ran out of time: same goal weight, from
 * today's weight, at the standard pace. Null when there is nothing left to do
 * (no weigh-in, or the member is already at or past the goal).
 */
export function continuePlan(goal: GoalLike, currentLb: number | null, today: string): WeightGoalPlan | null {
  const wg = Number(goal?.goalWeight);
  const w0 = Number(goal?.startWeight);
  if (currentLb == null || !Number.isFinite(currentLb) || !Number.isFinite(wg) || !Number.isFinite(w0)) return null;
  const wasGain = wg > w0;
  if (wasGain ? currentLb >= wg : currentLb <= wg) return null;
  return planWeightGoal({ startLb: currentLb, goalLb: wg, choice: { kind: 'pace', id: 'standard' }, today }).plan;
}

/** A weight goal whose date ran out: closed by the server, or still waiting for it to. */
export function isGoalOutOfTime(goal: GoalLike, today: string): boolean {
  if (!goal) return false;
  if (goal.status === 'ended') return true;
  const end = String(goal.targetEndDate ?? '');
  return goal.status === 'active' && /^\d{4}-\d{2}-\d{2}$/.test(end) && end < today;
}
