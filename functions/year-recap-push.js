/**
 * One-shot push: Monday 12/28/2026, 10 AM ET. "Your 2026" opens that morning
 * (config/app.yearRecap); this tells everyone with a push token. Notification
 * levels apply (type 'challenge' = events). A tap opens Today, where the card is.
 *
 * Runs once: the schedule fires yearly, so it checks the date, and a create()
 * marker makes a retry or a second fire a no-op. Delete this function after.
 */
const { FieldValue } = require('firebase-admin/firestore');
const core = require('./mmr-core');
const { sendExpoPushes, isExpoToken } = require('./push-helper');

const SEND_DAY = '2026-12-28';
const MARKER = 'pushDedupe/broadcast-year-recap-2026';

const PUSH = { title: 'Your 2026 is ready', body: 'See what you put in this year.' };

/** Never announce a recap that is switched off or not open yet. */
function recapOpen(cfg, ymd) {
  const w = cfg && cfg.yearRecap;
  return !!w && w.year === 2026 && w.openYmd <= ymd && ymd <= w.untilYmd;
}

async function runYearRecapPush(db, now = new Date(), { send = true } = {}) {
  const ymd = core.yyyyMmDdInTz(now, core.DEFAULT_TZ);
  if (ymd !== SEND_DAY) return { skipped: 'not the day' };
  const cfg = (await db.doc('config/app').get()).data();
  if (!recapOpen(cfg, ymd)) return { skipped: 'recap not open' };

  const users = await db.collection('users').get();
  const items = users.docs
    .filter((d) => isExpoToken(d.get('expoPushToken')))
    .map((d) => ({ uid: d.id, token: d.get('expoPushToken'), ...PUSH, data: { type: 'challenge', screen: 'Today' } }));
  if (!send) return { dryRun: true, pushTargets: items.length };

  try {
    await db.doc(MARKER).create({ at: FieldValue.serverTimestamp() });
  } catch (e) {
    if (e && e.code === 6) return { skipped: 'already sent' }; // ALREADY_EXISTS
    throw e; // nothing sent yet, so the retry is safe
  }
  const res = await sendExpoPushes(db, items);
  await db.doc(MARKER).set({ pushTargets: items.length, ...res, doneAt: FieldValue.serverTimestamp() }, { merge: true });
  return { pushTargets: items.length, ...res };
}

module.exports = { runYearRecapPush, recapOpen, PUSH, SEND_DAY };
