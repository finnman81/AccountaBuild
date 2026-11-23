// eslint-disable-next-line @typescript-eslint/no-var-requires
const { goalEndStep, MAX_ENDED_NUDGES } = require('../../functions/notif-logic');

const NOW = Date.parse('2026-11-23T23:00:00Z'); // Mon 6 PM ET
const TODAY = '2026-11-23';
const DAY = 24 * 60 * 60 * 1000;
const ts = (msAgo: number) => ({ toMillis: () => NOW - msAgo });
const goal = (over: Record<string, any> = {}) => ({
  type: 'weightLoss',
  status: 'active',
  startWeight: 211,
  goalWeight: 180,
  startDate: '2026-07-13',
  targetEndDate: '2026-10-07',
  ...over,
});
const user = { weightCurrent: 194.2 };

describe('a weight goal that ran out of time', () => {
  it('leaves a goal with time left alone', () => {
    expect(goalEndStep(goal({ targetEndDate: '2026-12-06' }), user, TODAY, NOW)).toBeNull();
    expect(goalEndStep(goal({ status: 'paused' }), user, TODAY, NOW)).toBeNull();
    expect(goalEndStep(goal({ status: 'completed' }), user, TODAY, NOW)).toBeNull();
    expect(goalEndStep(goal({ targetEndDate: 'soon' }), user, TODAY, NOW)).toBeNull();
    expect(goalEndStep(null, user, TODAY, NOW)).toBeNull();
  });

  it('closes on the evening of the last day, with no push that day', () => {
    const step = goalEndStep(goal({ targetEndDate: TODAY }), user, TODAY, NOW);
    expect(step.close).toEqual({ status: 'ended', endedWeight: 194.2, endedNudges: 0 });
    expect(step.push).toBeNull();
  });

  it('closes an overdue goal and says what got done', () => {
    const step = goalEndStep(goal(), user, TODAY, NOW);
    expect(step.close.status).toBe('ended');
    expect(step.push.title).toMatch(/ran out of time/);
    expect(step.push.body).toBe('You lost 16.8 of 31 lb. That counts. Set your next goal.');
    expect(step.push.nudges).toBe(1);
  });

  it('waits a week between pushes, and counts an old nudge as the last one', () => {
    expect(goalEndStep(goal({ deadlineNudgedAt: ts(3 * DAY) }), user, TODAY, NOW).push).toBeNull();
    expect(goalEndStep(goal({ deadlineNudgedAt: ts(8 * DAY) }), user, TODAY, NOW).push).not.toBeNull();
    const ended = goal({ status: 'ended', endedNudges: 1, deadlineNudgedAt: ts(8 * DAY) });
    const step = goalEndStep(ended, user, TODAY, NOW);
    expect(step.close).toBeNull();
    expect(step.push.nudges).toBe(2);
  });

  it('stops after the last push', () => {
    const ended = goal({ status: 'ended', endedNudges: MAX_ENDED_NUDGES, deadlineNudgedAt: ts(30 * DAY) });
    expect(goalEndStep(ended, user, TODAY, NOW)).toBeNull();
  });

  it('with no progress, names the goal instead; kg for metric members', () => {
    expect(goalEndStep(goal(), { weightCurrent: 212 }, TODAY, NOW).push.body).toBe('211 → 180 lb was due 10/07. Set your next goal.');
    expect(goalEndStep(goal(), { weightCurrent: 194.2, units: 'metric' }, TODAY, NOW).push.body).toBe(
      'You lost 7.6 of 14.1 kg. That counts. Set your next goal.',
    );
  });
});
