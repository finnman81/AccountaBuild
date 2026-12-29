import { fourWeeksFrom, INTENTS, onboardingScenes, startingAnswers, STEP } from '../../src/viewmodels/onboarding';

describe('starting answers', () => {
  it('tracks only workouts unless the goal needs more', () => {
    const on = (i: any) => { const a = startingAnswers(i); return [a.workouts, a.calories, a.weight]; };
    expect(on('stay_consistent')).toEqual([true, false, false]);
    expect(on('train_event')).toEqual([true, false, false]);
    expect(on('lose_weight')).toEqual([true, true, true]);
    expect(on('build_muscle')).toEqual([true, true, true]);
    for (const i of INTENTS) expect(startingAnswers(i.key).kcal).toBeGreaterThanOrEqual(1400);
  });
});

describe('a new member\'s four weeks', () => {
  it('never starts before the season turns', () => {
    const w = fourWeeksFrom('2026-12-28'); // a Monday, but week streaks reset on Jan 4
    expect(w).toMatchObject({ startYmd: '2027-01-04', starts: 'Monday, Jan 4', warmUp: true, range: 'weeks, Jan 4 to Jan 31' });
    expect(w.labels).toEqual(['Jan 4', 'Jan 11', 'Jan 18', 'Jan 25']);
  });
  it('is today on a Monday, the next one otherwise', () => {
    expect(fourWeeksFrom('2027-01-04')).toMatchObject({ startYmd: '2027-01-04', warmUp: false });
    expect(fourWeeksFrom('2027-01-05')).toMatchObject({ startYmd: '2027-01-11', warmUp: true });
    expect(fourWeeksFrom('2027-01-10').startYmd).toBe('2027-01-11');
    expect(fourWeeksFrom('2027-03-10')).toMatchObject({ startYmd: '2027-03-15', range: 'weeks, Mar 15 to Apr 11' });
  });
});

describe('which steps', () => {
  const base = { goals: { workouts: true, weight: false }, level: 'standard', hadGroup: false, inGroup: false };
  it('asks only what applies', () => {
    expect(onboardingScenes(base)).toEqual(['hello', 'intent', 'ranks', 'workouts', 'rule', 'calories', 'weight', 'group', 'frequency', 'when', 'voice', 'promise', 'lock', 'first']);
    expect(onboardingScenes({ ...base, goals: { workouts: false, weight: true } })).toEqual(expect.arrayContaining(['target']));
    expect(onboardingScenes({ ...base, goals: { workouts: false, weight: true } })).not.toContain('rule');
    expect(onboardingScenes({ ...base, level: 'quiet' })).not.toContain('voice');
    expect(onboardingScenes({ ...base, level: 'quiet', hadGroup: true, inGroup: true })).toContain('voice');
    const joined = onboardingScenes({ ...base, hadGroup: true, inGroup: true });
    expect([joined.includes('group'), joined.includes('invite')]).toEqual([false, true]);
  });
  it('puts a friend\'s group first, and drops the group question once they said yes', () => {
    const s = onboardingScenes({ ...base, invited: true, coming: true });
    expect(s.slice(0, 3)).toEqual(['hello', 'friend', 'intent']);
    expect(s).not.toContain('group');
    expect(onboardingScenes({ ...base, invited: true })).toContain('group');
    expect(onboardingScenes({ ...base, invited: true, hadGroup: true })).not.toContain('friend');
  });
  it('offers to be found only where the phone can look', () => {
    expect(onboardingScenes(base)).not.toContain('findable');
    const s = onboardingScenes({ ...base, canFind: true, inGroup: true });
    expect(s[s.indexOf('findable') - 1]).toBe('invite');
  });
  it('numbers them in order for the funnel', () => {
    const all = onboardingScenes({ goals: { workouts: true, weight: true }, level: 'standard', hadGroup: false, inGroup: true, invited: true, canFind: true });
    expect(all.map((s) => STEP[s])).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
  });
});
