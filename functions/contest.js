/**
 * Recruit contest. config/app.activeContestId -> contests/{id}:
 *   { name, startYmd, endYmd, qualifyDays, qualifyWindowDays, resultsYmd,
 *     excludedUids[], prizes{first, drawing}, rulesUrl, status }
 *
 * A REFERRAL is a brand-new member (account created on/after startYmd) who
 * joins during the contest and names their inviter in "Who got you here?".
 * It QUALIFIES when that member logs on `qualifyDays` different days within
 * `qualifyWindowDays` of joining. Throwaway accounts can't qualify, and the
 * contest rewards people who actually stick.
 *
 *   contests/{id}/referrals/{newUid}  server-only (who invited whom)
 *   contests/{id}/standings/{inviter} public: first name + counts
 *
 * Exactly-once per new member: the referral doc id IS their uid (create()).
 */
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const core = require('./mmr-core');

const TZ = core.DEFAULT_TZ;
const DAY_MS = 24 * 60 * 60 * 1000;

function addDaysYmd(ymd, n) {
  const t = Date.parse(`${ymd}T12:00:00Z`) + n * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

async function activeContest(db) {
  const cfg = await db.doc('config/app').get();
  const id = cfg.exists ? cfg.get('activeContestId') : null;
  if (!id) return null;
  const c = await db.doc(`contests/${id}`).get();
  return c.exists ? { id, ...c.data() } : null;
}

function firstName(n) {
  const s = String(n || '').trim();
  return s ? s.split(/\s+/)[0] : 'Member';
}

/** Called by creditInviter when a member names who invited them. */
async function recordReferral(db, { groupId, memberId, inviter, now = new Date() }) {
  const c = await activeContest(db);
  if (!c || c.status === 'draft') return null;
  const today = core.yyyyMmDdInTz(now, TZ);
  if (today < c.startYmd || today > c.endYmd) return null;

  const userSnap = await db.doc(`users/${memberId}`).get();
  const created = userSnap.exists ? userSnap.get('createdAt') : null;
  const createdYmd = created && typeof created.toDate === 'function' ? core.yyyyMmDdInTz(created.toDate(), TZ) : null;
  // Brand-new accounts only: an existing member joining another group isn't a recruit.
  if (!createdYmd || createdYmd < c.startYmd) return null;

  const excluded = Array.isArray(c.excludedUids) && c.excludedUids.includes(inviter);
  try {
    await db.doc(`contests/${c.id}/referrals/${memberId}`).create({
      inviter,
      groupId,
      joinedYmd: today,
      qualified: false,
      excluded,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch {
    return null; // already counted (a member counts once, for the first inviter named)
  }
  await tallyContest(db, c, now);
  return { contestId: c.id };
}

/** Re-check every unqualified referral and rewrite the public standings. */
async function tallyContest(db, contestIn, now = new Date()) {
  const c = contestIn || (await activeContest(db));
  if (!c) return { referrals: 0 };
  const qualifyDays = Number(c.qualifyDays) || 3;
  const windowDays = Number(c.qualifyWindowDays) || 7;
  const refs = await db.collection(`contests/${c.id}/referrals`).get();

  const standings = new Map();
  for (const r of refs.docs) {
    const d = r.data();
    if (!d.qualified) {
      const until = addDaysYmd(d.joinedYmd, windowDays - 1);
      const dates = new Set();
      const groups = await db.collection(`users/${r.id}/groups`).get();
      for (const g of groups.docs) {
        const gid = String(g.get('groupId') || g.id);
        const logs = await db.collection(`groups/${gid}/logs`)
          .where('uid', '==', r.id).where('date', '>=', d.joinedYmd).where('date', '<=', until).get();
        logs.docs.forEach((l) => { if (l.get('type') !== 'rest') dates.add(l.get('date')); });
      }
      if (dates.size >= qualifyDays) {
        await r.ref.update({ qualified: true, qualifiedAt: FieldValue.serverTimestamp(), logDays: dates.size });
        d.qualified = true;
        d.qualifiedAtMs = Date.now();
      } else if (dates.size !== d.logDays) {
        await r.ref.update({ logDays: dates.size }).catch(() => {});
      }
    }
    if (d.excluded) continue;
    const s = standings.get(d.inviter) || { qualified: 0, pending: 0, lastQualifiedAtMs: 0 };
    if (d.qualified) {
      s.qualified += 1;
      const ms = d.qualifiedAtMs || (d.qualifiedAt && d.qualifiedAt.toMillis ? d.qualifiedAt.toMillis() : 0);
      s.lastQualifiedAtMs = Math.max(s.lastQualifiedAtMs, ms);
    } else if (now.getTime() <= Date.parse(`${addDaysYmd(d.joinedYmd, windowDays)}T12:00:00Z`)) {
      s.pending += 1; // still inside their window
    }
    standings.set(d.inviter, s);
  }

  for (const [uid, s] of standings) {
    const pub = await db.doc(`publicUsers/${uid}`).get();
    await db.doc(`contests/${c.id}/standings/${uid}`).set({
      uid,
      name: firstName(pub.exists && pub.get('displayName')),
      photoURL: (pub.exists && pub.get('photoURL')) || null,
      qualified: s.qualified,
      pending: s.pending,
      // Tie-break: whoever reached their final count first ranks higher.
      lastQualifiedAt: s.lastQualifiedAtMs ? Timestamp.fromMillis(s.lastQualifiedAtMs) : null,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  return { referrals: refs.size, inviters: standings.size };
}

/**
 * Launch push: once, the first time this runs on or after startYmd (the Monday
 * 9 AM job). Push only, no chat post. Stamped on the contest doc so it never
 * repeats. Members who turned off milestone pushes are skipped.
 */
async function launchPushItems(db, now = new Date(), { apply = true } = {}) {
  const { isExpoToken, prefEnabled } = require('./push-helper');
  const c = await activeContest(db);
  if (!c || c.status !== 'live' || c.launchPushedAt) return [];
  const today = core.yyyyMmDdInTz(now, TZ);
  if (today < c.startYmd || today > c.endYmd) return [];
  const prize = (c.prizes && c.prizes.first) || 'the prize';
  const title = `${c.name || 'Recruit Challenge'} starts today 🏆`;
  const body = `Bring in someone new. Top recruiter wins ${prize}. Your link is on Today.`;
  const users = await db.collection('users').get();
  const items = [];
  for (const u of users.docs) {
    const d = u.data() || {};
    if (!isExpoToken(d.expoPushToken) || !prefEnabled(d, 'milestones')) continue;
    if (Array.isArray(c.excludedUids) && c.excludedUids.includes(u.id)) continue;
    items.push({ uid: u.id, token: d.expoPushToken, title, body, data: { type: 'contest', screen: 'Today' } });
  }
  if (apply) await db.doc(`contests/${c.id}`).set({ launchPushedAt: FieldValue.serverTimestamp() }, { merge: true });
  return items;
}

/**
 * Halfway push: once, the first run on or after startYmd + MID_DAYS (the same
 * Monday 9 AM job, two weeks in). Says who leads and how long is left. Push
 * only; the card on Today holds the standings. Stamped so it never repeats.
 */
const MID_DAYS = 14;
async function midPushItems(db, now = new Date(), { apply = true } = {}) {
  const { isExpoToken, prefEnabled } = require('./push-helper');
  const c = await activeContest(db);
  if (!c || c.status !== 'live' || c.midPushedAt) return [];
  const today = core.yyyyMmDdInTz(now, TZ);
  if (today < addDaysYmd(c.startYmd, MID_DAYS) || today > c.endYmd) return [];
  const left = Math.round((Date.parse(`${c.endYmd}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / DAY_MS);
  const leftText = left === 0 ? 'Last day' : `${left} ${left === 1 ? 'day' : 'days'} left`;
  const prize = (c.prizes && c.prizes.first) || 'the prize';

  const st = await db.collection(`contests/${c.id}/standings`).get();
  const rows = st.docs.map((d) => d.data()).filter((s) => Number(s.qualified) > 0);
  const best = rows.reduce((m, s) => Math.max(m, Number(s.qualified)), 0);
  const leaders = rows.filter((s) => Number(s.qualified) === best);
  const title = `${c.name || 'Recruit Challenge'}: ${leftText.toLowerCase()} 🏆`;
  let body;
  if (!leaders.length) body = `Nobody has a recruit yet. The first one takes the lead for ${prize}. Your link is on Today.`;
  else if (leaders.length === 1) body = `${firstName(leaders[0].name)} leads with ${best}. Still time to catch up for ${prize}. Your link is on Today.`;
  else body = `${leaders.length} people are tied at ${best}. One more recruit takes the lead for ${prize}. Your link is on Today.`;

  const users = await db.collection('users').get();
  const items = [];
  for (const u of users.docs) {
    const d = u.data() || {};
    if (!isExpoToken(d.expoPushToken) || !prefEnabled(d, 'milestones')) continue;
    if (Array.isArray(c.excludedUids) && c.excludedUids.includes(u.id)) continue;
    items.push({ uid: u.id, token: d.expoPushToken, title, body, data: { type: 'contest', screen: 'Today' } });
  }
  if (apply) await db.doc(`contests/${c.id}`).set({ midPushedAt: FieldValue.serverTimestamp() }, { merge: true });
  return items;
}

module.exports = { recordReferral, tallyContest, activeContest, launchPushItems, midPushItems };
