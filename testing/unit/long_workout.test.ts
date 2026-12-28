// computeProjection is pure; stub the firebase module boundary out.
jest.mock('../../src/firebase/firebase', () => ({ db: {} }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(), doc: jest.fn(), documentId: jest.fn(), getDocs: jest.fn(), limit: jest.fn(),
  onSnapshot: jest.fn(), orderBy: jest.fn(), query: jest.fn(), where: jest.fn(),
}));

import * as client from '../../src/mmr/adherence';
import { isoWeekRangeInTz } from '../../src/mmr/time';
import { computeProjection } from '../../src/services/mmrProjection';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const server = require('../../functions/mmr-core');

// Friday of 2027-W01, the first week the bonus counts.
jest.useFakeTimers({ now: new Date('2027-01-08T17:00:00Z') });
const WEEK = '2027-W01';

const project = (mins: Array<number | number[]>, weekId = WEEK, target = 5) => {
  const { dates } = isoWeekRangeInTz(weekId);
  return computeProjection(
    {
      weekId, seasonId: '2027Q1', mmrBefore: 2000, mpBefore: 0, streakWeeks: 0, tierShieldWeeksRemaining: 0,
      goals: { workouts: { status: 'active', targetWorkoutsPerWeek: target } } as Record<string, any>,
      workouts: mins.flatMap((m, i) => (Array.isArray(m) ? m : [m]).map((x) => ({ date: dates[i]!, durationMinutes: x }))),
      weights: [], calorieDaysMet: new Set<string>(),
    },
    { frame: 'weekEnd' },
  );
};

describe('workout time bonus', () => {
  it('starts in 2027-W01, on both sides', () => {
    for (const w of ['2026-W52', '2026-W53', '2027-W01', '2027-W09']) {
      expect(server.longWorkoutActiveForWeek(w)).toBe(w >= WEEK);
      expect(client.longWorkoutActiveForWeek(w)).toBe(w >= WEEK);
    }
  });

  it('client and server agree on every length and target', () => {
    for (let t = 1; t <= 7; t += 1) {
      for (const days of [[], [15], [44, 45, 74, 75], [90, 90, 90, 90, 90, 90, 90]]) {
        expect(client.longWorkoutBoost(days, t)).toBeCloseTo(server.longWorkoutBoost(days, t), 12);
      }
    }
    expect([44, 45, 74, 75].map(client.longWorkoutShare)).toEqual([0, 0.15, 0.15, 0.3]);
  });

  it('pays 15% and 30% on top of a full week, and leaves short workouts alone', () => {
    const short = project([15, 15, 15, 15, 15]).weekScore;
    expect(short).toBeCloseTo(112, 6); // 100 x 1.4 x 0.8, same as before the change
    expect(project([45, 45, 45, 45, 45]).weekScore).toBeCloseTo(short * 1.15, 6);
    expect(project([90, 90, 90, 90, 90]).weekScore).toBeCloseTo(short * 1.3, 6);
    // One 90 minute day of five: 30% of that day only.
    expect(project([90, 15, 15, 15, 15]).weekScore).toBeCloseTo(short + (short / 5) * 0.3, 6);
  });

  it('uses the longest single workout, not the day total', () => {
    expect(project([[30, 30, 30]]).weekScore).toBeCloseTo(project([30]).weekScore, 6);
    expect(project([[20, 80]]).weekScore).toBeCloseTo(project([80]).weekScore, 6);
  });

  it('days past the target add nothing', () => {
    expect(project([90, 90, 90, 90], WEEK, 3).weekScore).toBeCloseTo(project([90, 90, 90], WEEK, 3).weekScore, 6);
  });

  it('never changes whether the week counts as done', () => {
    const a = project([90, 90, 90]);
    const b = project([15, 15, 15]);
    expect(a.A_total).toBe(b.A_total);
    expect(a.completedIfEndedNow).toBe(b.completedIfEndedNow);
    expect(a.penalty).toBe(b.penalty);
  });

  it('week time: client and server agree', () => {
    for (let t = 1; t <= 7; t += 1) {
      for (const mins of [0, t * 60 - 1, t * 60, t * 75 - 1, t * 75, t * 200]) {
        for (let d = 0; d <= 7; d += 1) expect(client.weekTimeBoost(mins, d, t)).toBeCloseTo(server.weekTimeBoost(mins, d, t), 12);
      }
    }
    expect([239, 240, 299, 300].map((m) => client.weekTimeBoost(m, 4, 4))).toEqual([0, 0.15, 0.15, 0.3]);
  });

  it('pays the week total when no single workout was long', () => {
    const short = project([15, 15, 15, 15], WEEK, 4).weekScore;
    // Two 30s a day, 4 days: 4 hours on a 4 day goal.
    expect(project([[30, 30], [30, 30], [30, 30], [30, 30]], WEEK, 4).weekScore).toBeCloseTo(short * 1.15, 6);
    expect(project([[40, 40], [40, 40], [40, 40], [40, 40]], WEEK, 4).weekScore).toBeCloseTo(short * 1.3, 6);
  });

  it('takes the higher bonus, never both', () => {
    const short = project([15, 15, 15, 15], WEEK, 4).weekScore;
    expect(project([90, 90, 90, 90], WEEK, 4).weekScore).toBeCloseTo(short * 1.3, 6);
    // One huge day of four: a quarter of the bonus, either way you count it.
    expect(project([300, 0, 0, 0].slice(0, 1), WEEK, 4).weekScore).toBeCloseTo((short / 4) * 1.3, 6);
  });

  it('the next-workout figure promises no bonus', () => {
    // Within 1: both sides of the difference are rounded to whole FP first.
    expect(Math.abs(project([90, 90]).whatIf.workout - project([15, 15]).whatIf.workout)).toBeLessThanOrEqual(1);
  });

  it('weeks before the start keep their math', () => {
    expect(project([90, 90, 90], '2026-W52').weekScore).toBeCloseTo(project([15, 15, 15], '2026-W52').weekScore, 6);
  });
});
