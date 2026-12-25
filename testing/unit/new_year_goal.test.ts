import { isoWeekIdInTz } from '../../src/mmr/time';
import { JANUARY_GOAL, januaryGoalOpen, profileTargetDue } from '../../src/viewmodels/januaryGoal';
import { buildWeekBars } from '../../src/viewmodels/weekBars';

describe('January goal', () => {
  it('is asked Jan 1 to 3 and starts the week of Monday, Jan 4', () => {
    expect(['2026-12-31', '2027-01-01', '2027-01-03', '2027-01-04'].map(januaryGoalOpen)).toEqual([false, true, true, false]);
    expect(isoWeekIdInTz(new Date('2027-01-04T12:00:00Z'))).toBe(JANUARY_GOAL.startsWeek);
    expect(isoWeekIdInTz(new Date('2027-01-03T12:00:00Z')) < JANUARY_GOAL.startsWeek).toBe(true);
  });

  it('touches the profile only from Monday', () => {
    const g = { targetWorkoutsPerWeek: 5, profileFromWeek: '2027-W01' };
    expect(profileTargetDue(g, '2026-W53')).toBeNull();
    expect(profileTargetDue(g, '2027-W01')).toBe(5);
    expect(profileTargetDue({ targetWorkoutsPerWeek: 5 }, '2027-W01')).toBeNull();
    expect(profileTargetDue(undefined, '2027-W01')).toBeNull();
  });
});

describe('buildWeekBars', () => {
  const week = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
  const l = (uid: string, type: any, date: string, payload: any = {}) => ({ uid, type, date, payload });
  it('sums per day and runs the weight total up to today', () => {
    const b = buildWeekBars([
      l('a', 'workout', '2026-12-20', { durationMinutes: 99 }),
      l('a', 'workout', week[0], { durationMinutes: 30 }), l('b', 'workout', week[0], { durationMinutes: 20 }),
      l('a', 'weight', week[0], { weight: 180 }), l('b', 'weight', week[0], { weight: 150 }),
      l('a', 'weight', week[2], { weight: 178 }), l('b', 'weight', week[3], { weight: 153 }),
    ], week, week[4]!);
    expect(b.workouts).toEqual([2, 0, 0, 0, 0, 0, 0]);
    expect(b.minutes[0]).toBe(50);
    expect(b.lbDropped).toEqual([0, 0, 2, 2, 2, 0, 0]);
  });
});
