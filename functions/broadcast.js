/**
 * One-shot broadcast: Monday 11/30/2026, 8 AM ET. After Thanksgiving every
 * streak was restored (src/mmr/shields.ts, core.HOLIDAY_WEEKS) and a log on
 * Monday earns 50 FP (check-in.js restartBonusOnLog). This tells everyone:
 * a What's New pop-up for all members, and a push to everyone with a token
 * (notification levels and quiet hours apply, type 'challenge' = events).
 *
 * Runs once: the schedule fires yearly, so it checks the date, and a create()
 * marker makes a retry or a second fire a no-op. Delete this function after.
 */
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const core = require('./mmr-core');
const { sendExpoPushes, isExpoToken } = require('./push-helper');

const SEND_DAY = '2026-11-30';
const MARKER = 'pushDedupe/broadcast-restart-2026-11-30';

const PUSH = {
  title: '🦃 Your streak is back',
  body: "Thanksgiving didn't count against you. Log anything Monday and grab 50 bonus FP.",
};

function announcement(nowIso) {
  return {
    id: 'thanksgiving-restart-2026',
    emoji: '🦃',
    title: 'Your streak is back',
    activeFrom: nowIso,
    // The client queue trims to the newest 12 by createdAt.
    createdAt: Timestamp.fromDate(new Date(nowIso)),
    lines: [
      "Thanksgiving week didn't count against anyone. Your daily streak is back where it was before the break, and your week streak held.",
      'Start back up Monday. Log anything on Nov 30 and you get 50 bonus FP.',
      'Nobody left behind.',
    ],
  };
}

async function runRestartBroadcast(db, now = new Date(), { send = true } = {}) {
  if (core.yyyyMmDdInTz(now, core.DEFAULT_TZ) !== SEND_DAY) return { skipped: 'not the day' };

  const users = await db.collection('users').get();
  const items = users.docs
    .filter((d) => isExpoToken(d.get('expoPushToken')))
    .map((d) => ({ uid: d.id, token: d.get('expoPushToken'), ...PUSH, data: { type: 'challenge', screen: 'Today' } }));
  const ann = announcement(now.toISOString());
  if (!send) return { dryRun: true, pushTargets: items.length, ann };

  try {
    await db.doc(MARKER).create({ at: FieldValue.serverTimestamp() });
  } catch {
    return { skipped: 'already sent' };
  }

  // Pop-up first: it reaches members without push too. Keep BOTH fields:
  // pre-queue bundles read only the legacy `announcement` slot.
  const cfg = db.doc('config/app');
  await db.runTransaction(async (tx) => {
    const d = (await tx.get(cfg)).data() || {};
    const queue = (Array.isArray(d.announcements) ? d.announcements : []).filter((a) => a && a.id !== ann.id);
    tx.set(cfg, { announcements: [...queue, ann].slice(-12), announcement: ann, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });

  const res = await sendExpoPushes(db, items);
  await db.doc(MARKER).set({ pushTargets: items.length, ...res, doneAt: FieldValue.serverTimestamp() }, { merge: true });
  console.log('[restartBroadcast] done', JSON.stringify({ pushTargets: items.length, ...res }));
  return { pushTargets: items.length, ...res };
}

module.exports = { runRestartBroadcast, PUSH, announcement, SEND_DAY };
