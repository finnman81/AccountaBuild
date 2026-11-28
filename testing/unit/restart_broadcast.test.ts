// eslint-disable-next-line @typescript-eslint/no-var-requires
const { runRestartBroadcast, PUSH, announcement } = require('../../functions/broadcast');

const fakeDb = (users: Array<{ id: string; token?: string }>) => ({
  collection: () => ({ get: async () => ({ docs: users.map((u) => ({ id: u.id, get: (k: string) => (k === 'expoPushToken' ? u.token : undefined) })) }) }),
});

describe('Monday restart broadcast', () => {
  it('does nothing on any other day', async () => {
    expect(await runRestartBroadcast(fakeDb([]), new Date('2026-11-29T13:00:00Z'), { send: false })).toEqual({ skipped: 'not the day' });
    expect(await runRestartBroadcast(fakeDb([]), new Date('2027-11-30T13:00:00Z'), { send: false })).toEqual({ skipped: 'not the day' });
  });

  it('targets every member with a token on Monday', async () => {
    const r = await runRestartBroadcast(
      fakeDb([{ id: 'a', token: 'ExponentPushToken[aaa]' }, { id: 'b' }, { id: 'c', token: 'ExponentPushToken[ccc]' }]),
      new Date('2026-11-30T13:00:00Z'),
      { send: false },
    );
    expect(r.pushTargets).toBe(2);
    expect(r.ann.id).toBe('thanksgiving-restart-2026');
  });

  it('copy has no dashes and no banned word', () => {
    const text = [PUSH.title, PUSH.body, ...announcement('2026-11-30T13:00:00.000Z').lines].join(' ');
    expect(text).not.toMatch(/[–—]| - /);
    expect(text.toLowerCase()).not.toContain('crew');
  });
});
