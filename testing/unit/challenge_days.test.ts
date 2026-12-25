import { challengeDays } from '../../src/viewmodels/challengeDays';
import { markAngle } from '../../src/components/challenge/dialGeometry';

const base = { startDate: '2027-01-04', weeks: 4 };

describe('challengeDays', () => {
  it('counts down before the start', () => {
    const d = challengeDays({ ...base, today: '2026-12-25', logs: [{ type: 'workout', date: '2026-12-25' }] });
    expect(d).toMatchObject({ phase: 'upcoming', toGo: 10, day: 0, logged: 0, total: 28 });
  });
  it('marks logged days once, skips rest days, and flags today until it is logged', () => {
    const logs = [
      { type: 'workout', date: '2027-01-04' },
      { type: 'weight', date: '2027-01-04' },
      { type: 'rest', date: '2027-01-05' },
    ];
    const d = challengeDays({ ...base, today: '2027-01-06', logs });
    expect(d).toMatchObject({ phase: 'active', day: 3, logged: 1, toGo: 0 });
    expect(d.marks.slice(0, 4)).toEqual(['on', 'off', 'today', 'off']);
    expect(challengeDays({ ...base, today: '2027-01-06', logs: [{ type: 'photo', date: '2027-01-06' }] }).marks[2]).toBe('on');
  });
  it('is active on the last day and ended the day after', () => {
    expect(challengeDays({ ...base, today: '2027-01-31', logs: [] })).toMatchObject({ phase: 'active', day: 28 });
    expect(challengeDays({ ...base, today: '2027-02-01', logs: [] })).toMatchObject({ phase: 'ended', day: 28 });
  });
});

describe('markAngle', () => {
  it('spaces weeks wider than days and stays inside one turn', () => {
    const a = Array.from({ length: 28 }, (_, i) => markAngle(i, 28));
    expect(a[7]! - a[6]!).toBeCloseTo(a[1]! - a[0]! + 6);
    expect(a[0]! + 360 - a[27]!).toBeCloseTo(a[7]! - a[6]!);
  });
});
