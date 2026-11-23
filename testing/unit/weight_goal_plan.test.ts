import { continuePlan, endDateForWeeks, goalProgress, isGoalOutOfTime, planWeightGoal } from '../../src/mmr/weightGoalPlan';
import { goalWeeks } from '../../src/mmr/goalPace';

const TODAY = '2026-11-23'; // a Monday
const isSunday = (ymd: string) => new Date(`${ymd}T12:00:00`).getDay() === 0;

describe('weight goal plan', () => {
  it('builds a loss plan from two numbers and a pace', () => {
    const { plan, startError, goalError } = planWeightGoal({ startLb: 194.2, goalLb: 180, choice: { kind: 'pace', id: 'standard' }, today: TODAY });
    expect(startError).toBeNull();
    expect(goalError).toBeNull();
    expect(plan!.type).toBe('weightLoss');
    expect(plan!.startWeight).toBe(194.2);
    expect(plan!.startDate).toBe(TODAY);
    expect(isSunday(plan!.targetEndDate)).toBe(true);
    expect(plan!.weeks).toBe(goalWeeks(TODAY, plan!.targetEndDate));
    expect(plan!.lbPerWeek).toBeLessThanOrEqual(1);
    expect(plan!.lbPerWeek).toBeGreaterThan(0.8);
  });

  it('takes the direction from the numbers', () => {
    expect(planWeightGoal({ startLb: 150, goalLb: 158, choice: { kind: 'pace', id: 'steady' }, today: TODAY }).plan!.type).toBe('weightGain');
  });

  it('refuses the goals that were live in prod', () => {
    // Kevin: 190 -> 190.
    expect(planWeightGoal({ startLb: 190, goalLb: 190, choice: { kind: 'pace', id: 'standard' }, today: TODAY }).goalError).toMatch(/differ/);
    expect(planWeightGoal({ startLb: 190, goalLb: null, choice: { kind: 'pace', id: 'standard' }, today: TODAY }).goalError).toMatch(/Enter/);
    expect(planWeightGoal({ startLb: null, goalLb: 180, choice: { kind: 'pace', id: 'standard' }, today: TODAY }).startError).toMatch(/today/);
    expect(planWeightGoal({ startLb: 190, goalLb: 18, choice: { kind: 'pace', id: 'standard' }, today: TODAY }).goalError).toMatch(/Check/);
    expect(planWeightGoal({ startLb: 190, goalLb: 90, choice: { kind: 'pace', id: 'standard' }, today: TODAY }).goalError).toMatch(/half/);
  });

  it('a weeks choice gives exactly that many scored weeks, ending on a Sunday', () => {
    for (const start of ['2026-11-22', '2026-11-23', '2026-11-25', '2026-11-28']) {
      for (const weeks of [4, 7, 12, 30]) {
        const end = endDateForWeeks(start, weeks);
        expect(isSunday(end)).toBe(true);
        expect(goalWeeks(start, end)).toBe(weeks);
      }
    }
    const { plan } = planWeightGoal({ startLb: 200, goalLb: 190, choice: { kind: 'weeks', weeks: 10 }, today: TODAY });
    expect(plan!.weeks).toBe(10);
    expect(plan!.lbPerWeek).toBeCloseTo(1, 5);
  });

  it('never plans under four weeks', () => {
    expect(planWeightGoal({ startLb: 200, goalLb: 198, choice: { kind: 'weeks', weeks: 1 }, today: TODAY }).plan!.weeks).toBe(4);
    expect(planWeightGoal({ startLb: 200, goalLb: 198, choice: { kind: 'pace', id: 'aggressive' }, today: TODAY }).plan!.weeks).toBeGreaterThanOrEqual(4);
  });

  it('reads progress on a goal that ran out of time (Matt, 2026-11-22)', () => {
    const goal = { type: 'weightLoss', status: 'active', startWeight: 211, goalWeight: 180, targetEndDate: '2026-10-07' };
    expect(goalProgress(goal, 194.2)).toEqual({ doneLb: 16.8, totalLb: 31, isGain: false });
    expect(goalProgress(goal, 215)!.doneLb).toBe(0); // went the wrong way: no negative credit
    expect(goalProgress(goal, null)!.doneLb).toBe(0);
    expect(isGoalOutOfTime(goal, TODAY)).toBe(true);
    expect(isGoalOutOfTime({ ...goal, status: 'ended' }, TODAY)).toBe(true);
    expect(isGoalOutOfTime({ ...goal, targetEndDate: '2026-12-06' }, TODAY)).toBe(false);
    expect(isGoalOutOfTime({ ...goal, status: 'paused' }, TODAY)).toBe(false);
  });

  it('offers the way on: same goal weight, from today, standard pace', () => {
    const goal = { type: 'weightLoss', status: 'ended', startWeight: 211, goalWeight: 180, targetEndDate: '2026-10-07' };
    const next = continuePlan(goal, 194.2, TODAY)!;
    expect(next.startWeight).toBe(194.2);
    expect(next.goalWeight).toBe(180);
    expect(next.startDate).toBe(TODAY);
    expect(next.targetEndDate > TODAY).toBe(true);
    // Nothing to continue: no weigh-in, or already there.
    expect(continuePlan(goal, null, TODAY)).toBeNull();
    expect(continuePlan(goal, 179.5, TODAY)).toBeNull();
  });
});
