import { bandForMMR } from '../../src/mmr/ranks';
import { isoWeekIdInTz, seasonIdFromDate } from '../../src/mmr/time';
import {
  averageTrainingDays, clockShort, goalsChanged, hoursLabel, promiseGoal, spreadDays, NEW_YEAR, newYearOpen, newYearVersion, rankAfterReset, suggestedDays, usualLogHour,
} from '../../src/viewmodels/newYear';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../functions/mmr-core.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const season = require('../../functions/mmr-season.js');

describe('who sees the January 4 flow', () => {
  it('is open Jan 4 to 10', () => {
    expect(['2027-01-03', '2027-01-04', '2027-01-10', '2027-01-11'].map(newYearOpen)).toEqual([false, true, true, false]);
    const monday = new Date('2027-01-04T17:00:00Z');
    expect([isoWeekIdInTz(monday), seasonIdFromDate(monday)]).toEqual([NEW_YEAR.weekId, NEW_YEAR.seasonId]);
  });
  it('full for members, short for late December, nothing for new people', () => {
    expect(['2026-08-01', '2026-12-14', '2026-12-15', '2027-01-03', '2027-01-04', '2027-01-08', null].map(newYearVersion))
      .toEqual(['full', 'full', 'short', 'short', null, null, null]);
  });
});

describe('rank after the reset', () => {
  it('drops one tier, keeps the division, spares Bronze and Iron', () => {
    const seen = new Map<string, string>();
    for (let m = 0; m <= 6000; m += 25) {
      const b = bandForMMR(m);
      const r = rankAfterReset(m);
      seen.set(b.tier, r.tier);
      if (r.tier !== 'Diamond' && r.tier !== 'Master') expect(r.division).toBe(b.division);
    }
    for (const [from, to] of seen) expect(season.resetTargetTierFromSpec(from)).toBe(to); // the server's own answer
    expect(seen.get('Gold')).toBe('Silver');
    expect(seen.get('Silver')).toBe('Bronze');
    expect(seen.get('Bronze')).toBe('Bronze');
    expect(seen.get('Iron')).toBe('Iron');
  });
});

describe('the facts it quotes', () => {
  const w = (date: string) => ({ type: 'workout', date });
  it('averages training days over eight weeks, or since the first log', () => {
    const d = (n: number) => new Date(Date.parse('2027-01-04T12:00:00Z') - n * 86_400_000).toISOString().slice(0, 10);
    const every2 = Array.from({ length: 100 }, (_, i) => w(d(i * 2 + 1)));
    expect(averageTrainingDays(every2, '2027-01-04')).toBe(3.5);
    expect(averageTrainingDays([...every2, ...every2], '2027-01-04')).toBe(3.5); // two workouts a day is one day
    expect(averageTrainingDays([w(d(5))], '2027-01-04')).toBeNull();
    expect(averageTrainingDays([], '2027-01-04')).toBeNull();
  });
  it('suggests a goal near the average, never the one they have', () => {
    expect([suggestedDays(5, 3.6), suggestedDays(4, 3.6), suggestedDays(3, 5.4), suggestedDays(5, null), suggestedDays(2, 0.4)]).toEqual([4, null, 5, null, 1]);
  });
  it('finds the usual hour from logs made by hand', () => {
    const at = (h: number, source?: string) => ({ type: 'workout', date: '2026-12-01', source, ts: { toDate: () => new Date(2026, 11, 1, h, 5) } });
    expect(usualLogHour([...Array(8).fill(at(17)), ...Array(4).fill(at(8))])).toBe(17);
    expect(usualLogHour([...Array(9).fill(at(17)), ...Array(20).fill(at(3, 'apple_health'))])).toBeNull();
  });
  it('writes the clock the way people do', () => {
    expect(['18:00', '09:30', '12:00', '00:00'].map(clockShort)).toEqual(['6 PM', '9:30 AM', '12 PM', '12 AM']);
  });
});

describe('what counts as a change', () => {
  const g = { workouts: true, days: 5, calories: false, kcal: 2200, calorieDays: 5, weight: false, weighIns: 3 };
  it('ignores numbers under a switch that stays off', () => {
    expect(goalsChanged(g, { ...g, kcal: 2500, weighIns: 5 })).toBe(false);
    expect(goalsChanged(g, { ...g, days: 4 })).toBe(true);
    expect(goalsChanged(g, { ...g, calories: true })).toBe(true);
    expect(goalsChanged(g, { ...g, workouts: false })).toBe(true);
  });
});

describe('goals picked in the flow count that same week', () => {
  const me = { newYearGoalsWeek: '2027-W01' };
  it('once, for the running first week, for people who finished it', () => {
    expect(core.newYearLiveGoals('2027-W01', true, me, {})).toBe(true);
    expect(core.newYearLiveGoals('2027-W01', true, me, null)).toBe(true);
    expect(core.newYearLiveGoals('2027-W01', true, me, { newYearGoals: true })).toBe(false);
    expect(core.newYearLiveGoals('2027-W01', false, me, {})).toBe(false);
    expect(core.newYearLiveGoals('2027-W02', true, me, {})).toBe(false);
    expect(core.newYearLiveGoals('2027-W01', true, {}, {})).toBe(false);
  });
});

describe('hoursLabel', () => {
  it('reads like a person wrote it', () => {
    expect([60, 240, 300, 225, 45].map(hoursLabel)).toEqual(['1 hour', '4 hours', '5 hours', '3 hr 45 min', '45 min']);
  });
});

describe('what locking in means', () => {
  const base = { workouts: true, days: 3, calories: false, kcal: 2000, calorieDays: 5, weight: false, weighIns: 1 };
  it('lights only the goal days', () => {
    for (let n = 1; n <= 7; n += 1) expect(spreadDays(n).filter(Boolean)).toHaveLength(n);
  });
  it('is drawn around the workout goal first', () => {
    expect(promiseGoal(base)).toEqual({ days: 3, label: '3 workouts a week' });
    expect(promiseGoal({ ...base, days: 1, calories: true })).toEqual({ days: 1, label: '1 workout a week' });
    expect(promiseGoal({ ...base, workouts: false, calories: true })).toEqual({ days: 5, label: '5 calorie days a week' });
    expect(promiseGoal({ ...base, workouts: false, weight: true })).toEqual({ days: 1, label: '1 weigh-in a week' });
  });
  it('pays what the slide says after four full weeks, on the server too', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    expect(require('../../functions/mmr-core').streakMultiplier(4)).toBeCloseTo(1.15, 6);
  });
});
