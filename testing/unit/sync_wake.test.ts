// eslint-disable-next-line @typescript-eslint/no-var-requires
const { pickWakes, QUIET_GAP_MS } = require('../../functions/sync-wake');

const NOW = Date.parse('2026-11-20T15:20:00Z');
const ts = (msAgo: number) => ({ toMillis: () => NOW - msAgo });
const HOUR = 60 * 60 * 1000;

function user(over: Record<string, any> = {}) {
  return {
    id: over.id ?? 'u1',
    data: {
      expoPushToken: 'ExponentPushToken[abc]',
      appHealth: { platform: 'ios', nativeBuild: '41', lastOpenedAt: ts(2 * HOUR), ...(over.appHealth ?? {}) },
      healthBg: 'healthBg' in over ? over.healthBg : { lastWakeAt: ts(5 * HOUR) },
      ...(over.top ?? {}),
    },
  };
}

describe('silent sync pushes: who gets one', () => {
  it('wakes an iPhone on build 41 that has not synced for a while', () => {
    expect(pickWakes([user()], NOW, 41).map((p: any) => p.uid)).toEqual(['u1']);
  });

  it('leaves a phone alone when it synced by itself just now', () => {
    expect(pickWakes([user({ healthBg: { lastWakeAt: ts(QUIET_GAP_MS - 60000) } })], NOW, 41)).toEqual([]);
  });

  it('tries again when the last wake found the phone locked', () => {
    const locked = { lastWakeAt: ts(60000), lastSynced: false, lastWhy: 'locked' };
    expect(pickWakes([user({ healthBg: locked })], NOW, 41)).toHaveLength(1);
    expect(pickWakes([user({ healthBg: { ...locked, lastReadAt: ts(5 * HOUR) } })], NOW, 41)).toHaveLength(1);
    expect(pickWakes([user({ healthBg: { ...locked, lastReadAt: ts(20 * 60000) } })], NOW, 41)).toEqual([]);
  });

  it('leaves a member alone who turned sync off', () => {
    expect(pickWakes([user({ healthBg: { lastWakeAt: ts(5 * HOUR), lastSynced: false, lastWhy: 'sync-off' } })], NOW, 41)).toEqual([]);
  });

  it('skips builds that cannot take a silent push', () => {
    expect(pickWakes([user({ appHealth: { nativeBuild: '40' } })], NOW, 41)).toEqual([]);
    expect(pickWakes([user({ appHealth: { nativeBuild: null } })], NOW, 41)).toEqual([]);
  });

  it('skips Android, phones with no token, and phones that never synced from Health', () => {
    expect(pickWakes([user({ appHealth: { platform: 'android' } })], NOW, 41)).toEqual([]);
    expect(pickWakes([user({ top: { expoPushToken: null } })], NOW, 41)).toEqual([]);
    expect(pickWakes([user({ healthBg: undefined })], NOW, 41)).toEqual([]);
  });

  it('skips a member who has not opened the app in 14 days', () => {
    expect(pickWakes([user({ appHealth: { lastOpenedAt: ts(15 * 24 * HOUR) } })], NOW, 41)).toEqual([]);
  });
});
