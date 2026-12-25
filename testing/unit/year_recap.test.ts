import { buildYearRecap } from '../../src/viewmodels/yearRecap';

const log = (id: string, type: string, date: string, durationMinutes?: number) => ({ id, type, date, payload: { durationMinutes } });
const week = (weekId: string, tier: string, division: number | null) => ({ weekId, rankAfter: { tier, division } }) as any;

describe('buildYearRecap', () => {
  it('dedupes logs shared by two groups and ignores rest days and other years', () => {
    const r = buildYearRecap({
      year: 2026,
      through: '2026-12-31',
      logs: [
        log('a', 'workout', '2026-03-02', 45),
        log('a', 'workout', '2026-03-02', 45),
        log('b', 'weight', '2026-03-02'),
        log('c', 'workout', '2026-05-10', 30),
        log('d', 'rest', '2026-01-02'),
        log('e', 'workout', '2025-12-31', 60),
      ],
      weeks: [],
    })!;
    expect(r).toMatchObject({ days: 2, workouts: 2, minutes: 75, firstDate: '2026-03-02', bestMonth: 2 });
    expect(r.grid).toHaveLength(365);
    expect(r.months[2]).toBe(1);
  });
  it('shows start, peak and finish without repeats, whatever order weeks arrive in', () => {
    const logs = [log('a', 'weight', '2026-02-01')];
    const r = buildYearRecap({ year: 2026, through: '2026-12-31', logs, weeks: [week('2026-W50', 'Silver', 2), week('2026-W30', 'Gold', 3), week('2026-W05', 'Bronze', 4)] })!;
    expect(r.climb.map((c) => c.tier)).toEqual(['Bronze', 'Gold', 'Silver']);
    expect(r.peak!.tier).toBe('Gold');
    expect(buildYearRecap({ year: 2026, through: '2026-12-31', logs, weeks: [week('2026-W05', 'Iron', 4)] })!.climb).toHaveLength(1);
  });
  it('returns null when nothing was logged', () => {
    expect(buildYearRecap({ year: 2026, through: '2026-12-31', logs: [], weeks: [] })).toBeNull();
  });
});
