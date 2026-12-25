/**
 * A streak freeze for both sides when an invite turns into a member.
 *
 * The scorer owns streakFreezes and rebuilds it from the week's anchors on
 * every run, so adding 1 to it directly would be undone by the next rescore.
 * The grant is stored per week instead (users/{uid}.freezeGrants[weekId]) and
 * the scorer adds it to what the week started with (see freezePool).
 *
 * One reward per new person, ever: inviteRewards/{memberId} is created once,
 * so leaving and rejoining, or joining a second group, pays nothing more.
 */
const { FieldValue } = require('firebase-admin/firestore');
const core = require('./mmr-core');

const MAX_FREEZES = 2;

/** Freezes a week can use: what it started with plus invite grants, capped. */
function freezePool(freezeBefore, freezeGrants, weekId) {
  const granted = Math.max(0, Math.floor(Number(freezeGrants?.[weekId]) || 0));
  return Math.min(MAX_FREEZES, Math.max(0, Number(freezeBefore) || 0) + granted);
}

/** Returns false when this person already paid out a reward. */
async function rewardInvite(db, { inviter, memberId, inviterName, memberName, now = new Date() }) {
  const weekId = core.isoWeekIdInTz(now, core.DEFAULT_TZ);
  const batch = db.batch();
  batch.create(db.doc(`inviteRewards/${memberId}`), { inviter, weekId, createdAt: FieldValue.serverTimestamp() });
  for (const [uid, title] of [[inviter, `${memberName} joined. Streak freeze earned`], [memberId, `${inviterName} got you in. Streak freeze earned`]]) {
    batch.set(db.doc(`users/${uid}`), { freezeGrants: { [weekId]: FieldValue.increment(1) } }, { merge: true });
    batch.set(db.doc(`users/${uid}/activity/invite-${memberId}`), {
      type: 'freeze',
      title,
      body: `It keeps your week streak alive if you miss a week. You can hold ${MAX_FREEZES}.`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  try {
    await batch.commit();
    return true;
  } catch (e) {
    if (e?.code === 6 || e?.code === 'already-exists') return false;
    throw e;
  }
}

module.exports = { MAX_FREEZES, freezePool, rewardInvite };
