/**
 * Personal invite codes.
 *
 * Every member gets their own 6-char code for each group they are in. It is a
 * normal joinCodes doc that points at the group and also names the inviter:
 *
 *   joinCodes/{CODE} = { groupId, name, description, joinCode: <group code>,
 *                        inviterUid, personal: true, createdBy: 'server' }
 *
 * So the code a new member joins with says who invited them. The server sets
 * `invitedBy` from it, and the "Who got you here?" prompt is only a fallback
 * for joins through the group's own code. (0 of 22 members ever answered it.)
 *
 * The code is copied to the member doc and to users/{uid}/groups/{groupId} as
 * `inviteCode`, which is where the app reads it. Old app builds ignore it and
 * keep sharing the group code, which still works.
 *
 * createdBy is 'server', so no client can edit or delete a personal code
 * (firestore.rules lets only the author touch a joinCodes doc).
 */
const { FieldValue } = require('firebase-admin/firestore');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // same set as the app: no 0/O/1/I

function randomCode() {
  let out = '';
  for (let i = 0; i < 6; i += 1) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return out;
}

/**
 * Give this member a personal code for this group, once. Returns the code,
 * or null when the member or group is gone.
 */
async function ensureInviteCode(db, { groupId, uid }) {
  const memberRef = db.doc(`groups/${groupId}/members/${uid}`);
  const [memberSnap, groupSnap] = await Promise.all([memberRef.get(), db.doc(`groups/${groupId}`).get()]);
  if (!memberSnap.exists || !groupSnap.exists) return null;
  const existing = memberSnap.get('inviteCode');
  if (typeof existing === 'string' && existing.length === 6) return existing;

  const group = groupSnap.data() || {};
  let code = null;
  for (let i = 0; i < 8 && !code; i += 1) {
    const candidate = randomCode();
    try {
      // create() fails if the code is taken, so two members never share one.
      await db.doc(`joinCodes/${candidate}`).create({
        joinCode: typeof group.joinCode === 'string' ? group.joinCode : candidate,
        groupId,
        name: group.name || 'Group',
        description: group.description ?? null,
        inviterUid: uid,
        personal: true,
        createdBy: 'server',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      code = candidate;
    } catch (e) {
      if (e?.code !== 6 && e?.code !== 'already-exists') throw e;
    }
  }
  if (!code) throw new Error('no free invite code');

  await Promise.all([
    memberRef.set({ inviteCode: code }, { merge: true }),
    // The app's group list reads this doc. merge:false-safe: only if it exists,
    // so a member who already left doesn't get a ghost group in their list.
    db.doc(`users/${uid}/groups/${groupId}`).update({ inviteCode: code }).catch(() => {}),
  ]);
  return code;
}

/** Who owns this code, if it is a personal code for this group. */
async function inviterForCode(db, { groupId, code }) {
  if (typeof code !== 'string' || code.length !== 6) return null;
  const snap = await db.doc(`joinCodes/${code.toUpperCase()}`).get();
  if (!snap.exists) return null;
  const d = snap.data() || {};
  if (d.groupId !== groupId || typeof d.inviterUid !== 'string') return null;
  return d.inviterUid;
}

/** A group was deleted: its personal codes must stop working too. */
async function deleteCodesForGroup(db, groupId) {
  const snap = await db.collection('joinCodes').where('groupId', '==', groupId).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
  return snap.size;
}

const FACES = 5;
const firstName = (raw) => {
  const t = String(raw ?? '').trim().split('@')[0].split(/\s+/)[0];
  return t || null;
};

/**
 * What someone holding a code sees before they join: the group's name, who
 * sent it, how many people are in it and a few faces. First names only, since
 * they aren't in the group yet. Null when the code leads nowhere.
 */
async function previewForCode(db, code) {
  const c = String(code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(c)) return null;
  const snap = await db.doc(`joinCodes/${c}`).get();
  const groupId = snap.exists ? snap.get('groupId') : null;
  if (!groupId) return null;
  const [group, members] = await Promise.all([db.doc(`groups/${groupId}`).get(), db.collection(`groups/${groupId}/members`).get()]);
  if (!group.exists) return null;
  const ids = members.docs.map((d) => d.id);
  const by = ids.includes(snap.get('inviterUid')) ? snap.get('inviterUid') : null;
  const shown = [...(by ? [by] : []), ...ids.filter((x) => x !== by)].slice(0, FACES);
  const people = shown.length ? await db.getAll(...shown.map((x) => db.doc(`publicUsers/${x}`))) : [];
  return {
    groupId,
    name: group.get('name') || snap.get('name') || 'this group',
    by: by ? firstName(people[0]?.get('displayName')) : null,
    count: ids.length,
    faces: people.map((p) => ({ name: firstName(p.get('displayName')) ?? '', photoURL: p.get('photoURL') ?? null })),
  };
}

module.exports = { ensureInviteCode, inviterForCode, deleteCodesForGroup, previewForCode };
