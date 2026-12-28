/**
 * Silent sync pushes.
 *
 * WHY: Apple Health data lives on the phone. iOS wakes the app when a workout
 * lands, but not when the member swiped the app away, and not always when it
 * should (2026-11-20: half of the synced workouts arrived 16+ hours late).
 * A silent push is the second way in: no banner, no sound, it only wakes the
 * app so backgroundHealthSync.ts ('push' trigger) can sync.
 *
 * WHO: iPhones on build 41+ (older builds lack the background mode and would
 * drop the push), with health sync in use, opened in the last 14 days.
 * WHEN: every 30 minutes, 6 AM to 10:30 PM ET, and only if the phone has not
 * READ Health in the last 50 minutes: at most about one an hour, inside the two
 * to three an hour Apple allows. A wake on a locked phone reads nothing (Health
 * is encrypted then), so it does not count and the next round tries again.
 *
 * iOS throttles silent pushes and skips them in Low Power Mode. This is a
 * backup, never a promise.
 *
 * Off switch: config/app.syncWakeEnabled = false. Build floor:
 * config/app.syncWakeMinBuild (default 41).
 */
const { isExpoToken } = require('./push-helper');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const QUIET_GAP_MS = 50 * 60 * 1000;
const ACTIVE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const DEFAULT_MIN_BUILD = 41;

const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : 0);

/** When this phone last read Health in the background. 0 = never, or it was locked. */
function lastRead(bg) {
  if (bg.lastReadAt) return ms(bg.lastReadAt);
  return bg.lastSynced === false ? 0 : ms(bg.lastWakeAt);
}

/** Who gets a wake now. Pure, so the test and the dry run share it. */
function pickWakes(users, nowMs, minBuild) {
  const picked = [];
  for (const u of users) {
    const d = u.data || {};
    const h = d.appHealth || {};
    if (h.platform !== 'ios') continue;
    if (!isExpoToken(d.expoPushToken)) continue;
    if (!(Number(h.nativeBuild) >= minBuild)) continue;
    // healthBg exists once a phone has synced from Health at least once.
    if (!d.healthBg) continue;
    if (nowMs - ms(h.lastOpenedAt) > ACTIVE_WINDOW_MS) continue;
    if (d.healthBg.lastWhy === 'sync-off') continue;
    if (nowMs - lastRead(d.healthBg) < QUIET_GAP_MS) continue;
    picked.push({ uid: u.id, token: d.expoPushToken });
  }
  return picked;
}

async function sendSyncWakes(db, now = new Date(), { apply = true } = {}) {
  const cfgSnap = await db.doc('config/app').get();
  const cfg = cfgSnap.exists ? cfgSnap.data() || {} : {};
  if (cfg.syncWakeEnabled === false) return { picked: [], sent: 0, off: true };
  const minBuild = Number(cfg.syncWakeMinBuild) || DEFAULT_MIN_BUILD;

  const snap = await db.collection('users').get();
  const picked = pickWakes(snap.docs.map((d) => ({ id: d.id, data: d.data() })), now.getTime(), minBuild);
  if (!apply || !picked.length) return { picked, sent: 0 };

  let sent = 0;
  for (let i = 0; i < picked.length; i += 100) {
    const chunk = picked.slice(i, i + 100);
    // No title, body or sound: content-available only. Normal priority is
    // what Apple requires for a background push.
    const body = chunk.map((m) => ({ to: m.token, _contentAvailable: true, priority: 'normal', data: { type: 'syncWake' } }));
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = res.ok ? await res.json() : null;
      const tickets = Array.isArray(json && json.data) ? json.data : [];
      sent += tickets.filter((t) => t && t.status === 'ok').length;
      if (!res.ok) console.warn('[syncWake] Expo non-OK', res.status);
    } catch (e) {
      console.error('[syncWake] Expo request failed', e);
    }
  }
  return { picked, sent };
}

module.exports = { sendSyncWakes, pickWakes, QUIET_GAP_MS };
