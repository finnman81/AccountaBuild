import { computeGoalStreak } from '../../src/viewmodels/today';
import { isHolidayRestDay } from '../../src/mmr/shields';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../functions/mmr-core');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { restartBonusOnLog, RESTART_FP } = require('../../functions/check-in');

const uid = 'u1';
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(`${from}T12:00:00`); d <= new Date(`${to}T12:00:00`); d.setDate(d.getDate() + 1)) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return out;
};
const logs = (dates: string[]) => dates.map((date, i) => ({ id: String(i), uid, date, type: 'workout' } as any));
const targets = { workout: 7, calories: 0, weight: 0 };

describe('Thanksgiving rest days', () => {
  it('covers Nov 19 through Nov 29 only', () => {
    expect(isHolidayRestDay('2026-11-18')).toBe(false);
    expect(isHolidayRestDay('2026-11-19')).toBe(true);
    expect(isHolidayRestDay('2026-11-26')).toBe(true);
    expect(isHolidayRestDay('2026-11-29')).toBe(true);
    expect(isHolidayRestDay('2026-11-30')).toBe(false);
  });

  it('a chain that stopped on Nov 18 survives to Monday and grows again', () => {
    const before = days('2026-11-01', '2026-11-18'); // 18 days, every day goal
    const s = (today: string, extra: string[] = []) =>
      computeGoalStreak({ logs: logs([...before, ...extra]), uid, today, streakRule: 'any', targets });
    expect(s('2026-11-28')).toBe(18);
    expect(s('2026-11-30')).toBe(18); // Monday, nothing yet: the day isn't over
    expect(s('2026-11-30', ['2026-11-30'])).toBe(19);
    expect(s('2026-12-01', ['2026-11-30', '2026-12-01'])).toBe(20);
  });

  it('a log inside the window still counts', () => {
    const s = computeGoalStreak({ logs: logs([...days('2026-11-01', '2026-11-18'), '2026-11-26']), uid, today: '2026-11-28', streakRule: 'any', targets });
    expect(s).toBe(19);
  });

  it('W48 is a holiday week on the server', () => {
    expect(core.HOLIDAY_WEEKS.has('2026-W48')).toBe(true);
    expect(core.HOLIDAY_WEEKS.has('2026-W49')).toBe(false);
  });
});

describe('Monday restart bonus', () => {
  const fakeDb = () => {
    const made = new Set<string>();
    return {
      made,
      doc: (path: string) => ({
        create: async () => {
          if (made.has(path)) throw new Error('exists');
          made.add(path);
        },
      }),
    };
  };
  const MON_NOON_ET = new Date('2026-11-30T17:00:00Z');

  it('pays once for a Monday log made on Monday', async () => {
    const db = fakeDb();
    const recompute = jest.fn(async () => {});
    expect(await restartBonusOnLog(db, { uid, gid: 'g', date: '2026-11-30', now: MON_NOON_ET, computeWeek: recompute })).toBe(RESTART_FP);
    expect(await restartBonusOnLog(db, { uid, gid: 'g', date: '2026-11-30', now: MON_NOON_ET, computeWeek: recompute })).toBe(0);
    expect(recompute).toHaveBeenCalledTimes(1);
    expect([...db.made]).toEqual([`users/${uid}/comebacks/restart-2026-11-30`]);
  });

  it('skips other dates and late backfills', async () => {
    const db = fakeDb();
    expect(await restartBonusOnLog(db, { uid, gid: 'g', date: '2026-11-29', now: MON_NOON_ET })).toBe(0);
    expect(await restartBonusOnLog(db, { uid, gid: 'g', date: '2026-11-30', now: new Date('2026-12-01T15:00:00Z') })).toBe(0);
    // 11:30 PM ET Monday is still Monday
    expect(await restartBonusOnLog(db, { uid, gid: 'g', date: '2026-11-30', now: new Date('2026-12-01T04:30:00Z') })).toBe(RESTART_FP);
  });
});
