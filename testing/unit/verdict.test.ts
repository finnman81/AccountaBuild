import { todayVerdict, type VerdictInput } from '../../src/viewmodels/verdict';

const only = (logged: boolean) => [{ type: 'workout' as const, logged }];
const v = (p: Partial<VerdictInput>) => todayVerdict({ items: only(false), resting: false, workoutsDone: 0, workoutsTarget: 4, daysLeft: 5, ...p });

describe('todayVerdict', () => {
  it('never mentions calories or weight to someone who only tracks workouts', () => {
    for (const logged of [true, false])
      for (const resting of [true, false])
        for (let workoutsDone = logged ? 1 : 0; workoutsDone <= 7; workoutsDone++)
          for (let workoutsTarget = 0; workoutsTarget <= 7; workoutsTarget++)
            for (let daysLeft = 1; daysLeft <= 7; daysLeft++) {
              const line = todayVerdict({ items: only(logged), resting, workoutsDone, workoutsTarget, daysLeft })!;
              expect(line).not.toMatch(/calorie|weight/i);
              expect(line).not.toMatch(/\b1 (workouts|days)\b|\b0 |undefined|NaN/);
              expect(line.length).toBeLessThanOrEqual(80);
            }
  });

  it('reads the week for workouts only', () => {
    expect(v({ items: only(true), workoutsDone: 2 })).toBe('Day done. 2 workouts left this week.');
    expect(v({ items: only(true), workoutsDone: 4 })).toBe('Day done. That closes your workouts this week.');
    expect(v({ items: only(true), workoutsDone: 5 })).toBe('Day done, and past your weekly goal.');
    expect(v({ workoutsDone: 2 })).toBe('2 workouts left, 5 days to do it.');
    expect(v({ workoutsDone: 2, daysLeft: 2 })).toBe('2 workouts, 2 days. Today counts.');
    expect(v({ workoutsDone: 3, daysLeft: 1 })).toBe('Last day. One workout closes the week.');
    expect(v({ workoutsDone: 0, daysLeft: 1 })).toMatch(/out of reach/);
  });

  it('names what is left for people who track more', () => {
    const items = [{ type: 'calories' as const, logged: false }, { type: 'workout' as const, logged: true }, { type: 'weight' as const, logged: false }];
    expect(v({ items, workoutsDone: 1 })).toBe("Workout's in. Calories and weight left today.");
    const cal = [{ type: 'calories' as const, logged: true }, { type: 'workout' as const, logged: false }];
    expect(v({ items: cal, workoutsDone: 1, daysLeft: 5 })).toBe('Calories in. 3 workouts left, 5 days to do it.');
  });

  it('rest day wins until a workout is logged', () => {
    expect(v({ resting: true, workoutsDone: 1 })).toBe('Rest day. 3 workouts left this week.');
    expect(v({ resting: true, workoutsDone: 4 })).toBe('Rest day. Back at it tomorrow.');
  });
});
