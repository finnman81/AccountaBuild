import { connectGuides, countBySource, oneCopyEach, sourceApp } from '../../src/viewmodels/healthSources';

const at = (hhmm: string) => new Date(`2026-12-28T${hhmm}:00`);
const day = (d: Date) => d.toDateString();
const run = (id: string, hhmm: string, min: number, workoutType = 'running') => ({ id, workoutType, durationMinutes: min, startDate: at(hhmm) });

describe('where a workout came from', () => {
  it('knows the app from its bundle id or package name', () => {
    expect(sourceApp('com.garmin.connect.mobile')).toBe('garmin');
    expect(sourceApp('com.garmin.android.apps.connectmobile')).toBe('garmin');
    expect(sourceApp('com.strava.stravaride')).toBe('strava');
    expect(sourceApp('com.apple.health.1234-ABCD')).toBe('apple');
    expect(sourceApp('com.example.gym')).toBe('other');
  });
  it('does not trust the name the library makes up', () => {
    expect(sourceApp('SourceProxy')).toBeNull();
    expect(countBySource(['SourceProxy', undefined, 'com.strava'])).toEqual({ strava: 1 });
  });
  it('has steps for every app on both phones', () => {
    for (const os of ['ios', 'android'] as const) expect(connectGuides(os).map((g) => g.steps.length)).toEqual([3, 3, 3]);
  });
});

describe('one session, one log', () => {
  it('keeps the longest copy when none is logged', async () => {
    const kept = await oneCopyEach([run('garmin', '07:00', 30), run('strava', '07:01', 32)], day, async () => false);
    expect(kept.map((k) => k.id)).toEqual(['strava']);
  });
  it('keeps the copy the group already has when a longer one arrives later', async () => {
    const kept = await oneCopyEach([run('garmin', '07:00', 30), run('strava', '07:01', 32)], day, async (w) => w.id === 'garmin');
    expect(kept.map((k) => k.id)).toEqual(['garmin']);
  });
  it('leaves separate sessions alone', async () => {
    const kept = await oneCopyEach([run('a', '07:00', 30), run('b', '07:40', 30), run('c', '07:00', 30, 'weightLifting')], day, async () => false);
    expect(kept).toHaveLength(3);
  });
  it('still keeps one when the check fails', async () => {
    const kept = await oneCopyEach([run('a', '07:00', 30), run('b', '07:01', 20)], day, async () => { throw new Error('offline'); });
    expect(kept.map((k) => k.id)).toEqual(['a']);
  });
});
