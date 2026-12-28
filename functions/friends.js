/**
 * Friends from contacts: who in your contacts is a member, which groups they
 * are in, and asking to join one.
 *
 *   friendKeys/{hash}   { uids: [...] }  one doc per number or email of a member
 *                       who switched "Let friends find you" on
 *   friendState/{uid}   { on, keys, phoneEnd, groups: {gid: friendUid}, asked: [gid],
 *                         day, finds }
 *   groups/{gid}/joinRequests/{uid}  { uid, name, photoURL, friend, status, askedAt }
 *
 * The phone sends SHA-256 hashes of its contacts' numbers and emails. They are
 * matched and dropped: never stored, never logged. A hash of a phone number
 * can be guessed by trying every number, so friendKeys is server-only too.
 *
 * Nobody is findable until they say so. A number is typed in, not proven, so
 * several members may claim one (first come must not lock out the real owner),
 * a match shows the member's own name, and joining needs an admin's yes.
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const crypto = require('crypto');
const { sendExpoPushes, isExpoToken } = require('./push-helper');

const MAX_HASHES = 2000;
const FINDS_A_DAY = 15;
const MAX_ASKED = 10;
const ASK_AGAIN_MS = 30 * 24 * 60 * 60 * 1000;
const HASH = /^[a-f0-9]{64}$/;

const hashOf = (s) => crypto.createHash('sha256').update(s).digest('hex');
const emailKey = (email) => {
  const e = String(email ?? '').trim().toLowerCase();
  return e.includes('@') ? hashOf(`e:${e}`) : null;
};
const nameOf = (pub) => String((pub && pub.displayName) || '').trim().split('@')[0] || 'A member';
const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);

async function getMany(db, refs) {
  const out = [];
  for (let i = 0; i < refs.length; i += 300) out.push(...(await db.getAll(...refs.slice(i, i + 300))));
  return out;
}

async function isAdmin(db, groupId, uid) {
  const [group, me] = await db.getAll(db.doc(`groups/${groupId}`), db.doc(`groups/${groupId}/members/${uid}`));
  if (!group.exists || !me.exists) return null;
  return me.get('role') === 'admin' || group.get('createdBy') === uid ? group : null;
}

/** Drop every key this member holds. */
async function clearKeys(db, uid, keys) {
  await Promise.all((keys || []).map((k) => db.doc(`friendKeys/${k}`).update({ uids: FieldValue.arrayRemove(uid) }).catch(() => {})));
}

async function status(db, uid) {
  const s = await db.doc(`friendState/${uid}`).get();
  return { on: s.get('on') === true, phoneEnd: s.get('phoneEnd') || null };
}

/** Switch being findable on or off. `phone` is a hash, or null for email only. */
async function setFindable(db, uid, email, { on, phone, phoneEnd }) {
  if (phone != null && !HASH.test(String(phone))) throw new HttpsError('invalid-argument', 'Bad number.');
  const ref = db.doc(`friendState/${uid}`);
  const old = (await ref.get()).get('keys') || [];
  const keys = on === true ? [emailKey(email), phone || null].filter(Boolean) : [];
  await clearKeys(db, uid, old.filter((k) => !keys.includes(k)));
  await Promise.all(keys.map((k) => db.doc(`friendKeys/${k}`).set({ uids: FieldValue.arrayUnion(uid) }, { merge: true })));
  const end = on === true && phone && /^\d{2,4}$/.test(String(phoneEnd)) ? String(phoneEnd) : null;
  await ref.set({ on: on === true, keys, phoneEnd: end, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return { on: on === true, phoneEnd: end };
}

/** Counts today's searches. Throws once the day's are used up. */
async function countFind(db, uid, today) {
  const ref = db.doc(`friendState/${uid}`);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const n = s.get('day') === today ? Number(s.get('finds')) || 0 : 0;
    if (n >= FINDS_A_DAY) throw new HttpsError('resource-exhausted', 'That is enough searching for today. Try again tomorrow.');
    tx.set(ref, { day: today, finds: n + 1 }, { merge: true });
  });
}

async function find(db, uid, hashes, now = new Date()) {
  if (!Array.isArray(hashes)) throw new HttpsError('invalid-argument', 'No contacts.');
  const keys = [...new Set(hashes.filter((h) => typeof h === 'string' && HASH.test(h)))].slice(0, MAX_HASHES);
  await countFind(db, uid, now.toISOString().slice(0, 10));

  const byUid = new Map(); // member -> the hash that found them
  if (keys.length) {
    for (const d of await getMany(db, keys.map((k) => db.doc(`friendKeys/${k}`)))) {
      if (d.exists) for (const u of d.get('uids') || []) if (u !== uid && !byUid.has(u)) byUid.set(u, d.id);
    }
  }
  // A block in either direction hides both people from each other.
  const all = [...byUid.keys()];
  const blocks = all.length
    ? await getMany(db, all.flatMap((u) => [db.doc(`users/${uid}/blocks/${u}`), db.doc(`users/${u}/blocks/${uid}`)]))
    : [];
  const uids = all.filter((_, i) => !blocks[2 * i].exists && !blocks[2 * i + 1].exists);

  const mine = new Set((await db.collection(`users/${uid}/groups`).get()).docs.map((d) => d.id));
  const pubs = uids.length ? await getMany(db, uids.map((u) => db.doc(`publicUsers/${u}`))) : [];
  const theirs = await Promise.all(uids.map((u) => db.collection(`users/${u}/groups`).get()));

  const friendsIn = new Map(); // group I am not in -> friends in it
  const friends = uids.map((u, i) => {
    const ids = theirs[i].docs.map((d) => d.id);
    for (const g of ids) if (!mine.has(g)) friendsIn.set(g, [...(friendsIn.get(g) || []), u]);
    return { uid: u, hash: byUid.get(u), name: nameOf(pubs[i].data()), photoURL: pubs[i].get('photoURL') || null, together: ids.some((g) => mine.has(g)) };
  });

  const gids = [...friendsIn.keys()];
  const rows = await Promise.all(gids.map(async (g) => {
    const [group, asked, count] = await Promise.all([
      db.doc(`groups/${g}`).get(),
      db.doc(`groups/${g}/joinRequests/${uid}`).get(),
      db.collection(`groups/${g}/members`).count().get(),
    ]);
    if (!group.exists || group.get('friendsCanAsk') === false) return null;
    return { groupId: g, name: group.get('name') || 'Group', logoUrl: group.get('logoUrl') || null, count: count.data().count, friends: friendsIn.get(g), asked: waiting(asked, now) };
  }));
  const groups = rows.filter(Boolean).sort((a, b) => b.friends.length - a.friends.length || b.count - a.count);

  // Only groups suggested here may be asked about (see ask). update() replaces the map.
  await db.doc(`friendState/${uid}`).update({ groups: Object.fromEntries(groups.map((g) => [g.groupId, g.friends[0]])) });
  return { friends: friends.sort((a, b) => a.name.localeCompare(b.name)), groups };
}

/** An open request, or one turned down in the last 30 days: the asker only ever sees "Requested". */
function waiting(snap, now) {
  if (!snap.exists) return false;
  if (snap.get('status') === 'open') return true;
  const at = snap.get('askedAt');
  return snap.get('status') === 'declined' && !!at && now.getTime() - at.toMillis() < ASK_AGAIN_MS;
}

/** One line in the bell, plus a push. */
async function tell(db, uid, item) {
  await db.collection(`users/${uid}/activity`).add({ ...item, read: false, createdAt: FieldValue.serverTimestamp() });
  const token = (await db.doc(`users/${uid}`).get()).get('expoPushToken');
  if (isExpoToken(token)) {
    await sendExpoPushes(db, [{ uid, token, title: item.title, body: item.body, data: { type: item.type, groupId: item.groupId, screen: 'GroupInfo' } }]);
  }
}

async function ask(db, uid, groupId, now = new Date()) {
  if (!isId(groupId)) throw new HttpsError('invalid-argument', 'No group.');
  const stateRef = db.doc(`friendState/${uid}`);
  const reqRef = db.doc(`groups/${groupId}/joinRequests/${uid}`);
  const [state, group, member, old, pub] = await db.getAll(
    stateRef, db.doc(`groups/${groupId}`), db.doc(`groups/${groupId}/members/${uid}`), reqRef, db.doc(`publicUsers/${uid}`),
  );
  const friend = (state.get('groups') || {})[groupId];
  if (!friend || !group.exists || group.get('friendsCanAsk') === false) throw new HttpsError('permission-denied', 'That group is not taking requests.');
  if (member.exists) return { ok: true, member: true };
  if (waiting(old, now)) return { ok: true };
  const asked = (state.get('asked') || []).filter((g) => g !== groupId);
  if (asked.length >= MAX_ASKED) throw new HttpsError('resource-exhausted', 'You have a lot of requests out. Wait for an answer first.');

  const roster = await db.collection(`groups/${groupId}/members`).get();
  const admins = roster.docs.filter((d) => d.get('role') === 'admin' || d.id === group.get('createdBy')).map((d) => d.id);
  const friendIn = roster.docs.some((d) => d.id === friend);
  const blocked = admins.length ? await getMany(db, admins.map((a) => db.doc(`users/${a}/blocks/${uid}`))) : [];
  const friendPub = friendIn ? await db.doc(`publicUsers/${friend}`).get() : null;
  const name = nameOf(pub.data());
  const friendName = friendPub ? nameOf(friendPub.data()).split(/\s+/)[0] : null;
  const shut = blocked.some((b) => b.exists); // an admin blocked them: looks sent, reaches no one
  await reqRef.set({
    uid, name, photoURL: pub.get('photoURL') || null, friend: friendName,
    status: shut ? 'declined' : 'open', askedAt: FieldValue.serverTimestamp(),
  });
  await stateRef.set({ asked: [...asked, groupId] }, { merge: true });
  if (!shut) {
    const groupName = group.get('name') || 'your group';
    await Promise.all(admins.map((a) => tell(db, a, {
      type: 'joinRequest', groupId, fromUid: uid, fromName: name,
      title: `${name} wants to join`,
      body: friendName ? `${groupName}. They know ${friendName}.` : groupName,
    }).catch((e) => console.warn('[friends] tell failed', e && e.message))));
  }
  return { ok: true };
}

async function answer(db, uid, { groupId, who, yes }) {
  if (!isId(groupId) || !isId(who)) throw new HttpsError('invalid-argument', 'No request.');
  const group = await isAdmin(db, groupId, uid);
  if (!group) throw new HttpsError('permission-denied', 'Only a group admin can answer.');
  const reqRef = db.doc(`groups/${groupId}/joinRequests/${who}`);
  const memberRef = db.doc(`groups/${groupId}/members/${who}`);
  const joined = await db.runTransaction(async (tx) => {
    const [req, member, user] = await tx.getAll(reqRef, memberRef, db.doc(`users/${who}`));
    if (!req.exists || req.get('status') !== 'open') return false; // another admin got there first
    if (yes !== true) { tx.update(reqRef, { status: 'declined', answeredBy: uid }); return false; }
    tx.delete(reqRef);
    if (member.exists || !user.exists) return false;
    const joinCode = group.get('joinCode') || null;
    const now = FieldValue.serverTimestamp();
    // Same two docs joinGroupByCode writes. syncVisibility recounts the group.
    tx.set(memberRef, { uid: who, role: 'member', joinCode, joinedAt: now, approvedBy: uid });
    tx.set(db.doc(`users/${who}/groups/${groupId}`), {
      groupId, name: group.get('name') || 'Group', description: group.get('description') ?? null, joinCode,
      role: 'member', joinedAt: now, chatLastSeenAt: now, photosLastSeenAt: now,
    }, { merge: true });
    return true;
  });
  await db.doc(`friendState/${who}`).update({ asked: FieldValue.arrayRemove(groupId) }).catch(() => {});
  if (joined) {
    await tell(db, who, {
      type: 'joinApproved', groupId, fromUid: uid, fromName: null,
      title: `You're in ${group.get('name') || 'the group'}`, body: 'They said yes. Say hello in the chat.',
    }).catch((e) => console.warn('[friends] tell failed', e && e.message));
  }
  return { ok: true, joined };
}

async function setGroup(db, uid, { groupId, open }) {
  if (!isId(groupId) || !(await isAdmin(db, groupId, uid))) throw new HttpsError('permission-denied', 'Only a group admin can change this.');
  await db.doc(`groups/${groupId}`).update({ friendsCanAsk: open === true });
  return { ok: true };
}

/** Account deletion: every key, open request and saved state of this member. */
async function forgetFriend(db, uid) {
  const ref = db.doc(`friendState/${uid}`);
  const s = await ref.get();
  const held = await db.collection('friendKeys').where('uids', 'array-contains', uid).get();
  await clearKeys(db, uid, held.docs.map((d) => d.id));
  await Promise.all((s.get('asked') || []).map((g) => db.doc(`groups/${g}/joinRequests/${uid}`).delete().catch(() => {})));
  await ref.delete();
}

/** A deleted group leaves no requests behind. */
async function deleteRequests(db, groupId) {
  const snap = await db.collection(`groups/${groupId}/joinRequests`).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
}

const friends = onCall({ timeoutSeconds: 60, memory: '256MiB' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const db = getFirestore();
  const d = request.data || {};
  switch (d.action) {
    case 'status': return status(db, uid);
    case 'setFindable': return setFindable(db, uid, request.auth.token?.email, d);
    case 'find': return find(db, uid, d.hashes);
    case 'ask': return ask(db, uid, d.groupId);
    case 'answer': return answer(db, uid, d);
    case 'setGroup': return setGroup(db, uid, d);
    default: throw new HttpsError('invalid-argument', 'Unknown action.');
  }
});

module.exports = { friends, status, setFindable, find, ask, answer, setGroup, forgetFriend, deleteRequests, emailKey };
