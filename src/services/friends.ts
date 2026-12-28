import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { getApp } from 'firebase/app';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';

import { db } from '../firebase/firebase';
import { nativeBuildVersion } from '../utils/nativeBuild';
import { callingCode, contactKeys, fullNumber, phoneKey } from '../viewmodels/friends';
import type { PickedContact } from '../viewmodels/textInvite';

/** The first iPhone build whose contacts question says we look for friends. Older ones say "only the person you choose". */
const FIRST_BUILD = 45;

export type Friend = { uid: string; name: string; photoURL: string | null; together: boolean; contact: string | null };
export type FriendGroup = { groupId: string; name: string; logoUrl: string | null; count: number; friends: string[]; asked: boolean };
export type Found = { friends: Friend[]; groups: FriendGroup[] };
export type Findable = { on: boolean; phoneEnd: string | null };
export type JoinRequest = { uid: string; groupId: string; name: string; photoURL: string | null; friend: string | null };

async function call<T>(data: Record<string, unknown>): Promise<T> {
  try {
    return (await httpsCallable<Record<string, unknown>, T>(getFunctions(getApp()), 'friends', { timeout: 30000 })(data)).data;
  } catch (e: any) {
    const plain = /(permission-denied|resource-exhausted|invalid-argument)$/.test(String(e?.code ?? ''));
    throw new Error(plain && e?.message ? String(e.message) : "Couldn't reach AccountaBuild. Check your connection and try again.");
  }
}

/** iPhone only for now: Android would need the full contacts permission in its build. */
export function canFindFriends(): boolean {
  return Platform.OS === 'ios' && Number(nativeBuildVersion()) >= FIRST_BUILD && !!requireOptionalNativeModule('ExpoContacts');
}

// Lazy: expo-contacts throws at load on builds without its native half.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const contactsModule = () => require('expo-contacts') as typeof import('expo-contacts');

export type Access = 'ask' | 'yes' | 'no';
const access = (p: { granted: boolean; canAskAgain: boolean }): Access => (p.granted ? 'yes' : p.canAskAgain ? 'ask' : 'no');
export const contactsAccess = async (): Promise<Access> => access(await contactsModule().getPermissionsAsync());
export const askForContacts = async (): Promise<Access> => access(await contactsModule().requestPermissionsAsync());

const myCode = () => callingCode(Intl.DateTimeFormat().resolvedOptions().locale ?? 'en-US');

async function readContacts(): Promise<PickedContact[]> {
  const c = contactsModule();
  const { data } = await c.getContactsAsync({ fields: [c.Fields.Name, c.Fields.FirstName, c.Fields.LastName, c.Fields.PhoneNumbers, c.Fields.Emails] });
  return data as PickedContact[];
}

let last: { uid: string; at: number; found: Found } | null = null;
const FRESH_MS = 10 * 60 * 1000;

/** Members among this phone's contacts, and the groups they are in. Only hashes leave the phone. */
export async function findFriends(uid: string, again = false): Promise<Found> {
  if (!again && last?.uid === uid && Date.now() - last.at < FRESH_MS) return last.found;
  const keys = contactKeys(await readContacts(), myCode());
  const res = await call<{ friends: Array<Omit<Friend, 'contact'> & { hash: string }>; groups: FriendGroup[] }>({ action: 'find', hashes: [...keys.keys()] });
  const found: Found = {
    friends: res.friends.map(({ hash, ...f }) => ({ ...f, contact: keys.get(hash) || null })),
    groups: res.groups,
  };
  last = { uid, at: Date.now(), found };
  return found;
}

export async function askToJoin(groupId: string): Promise<void> {
  await call({ action: 'ask', groupId });
  if (last) last = { ...last, found: { ...last.found, groups: last.found.groups.map((g) => (g.groupId === groupId ? { ...g, asked: true } : g)) } };
}

export const getFindable = () => call<Findable>({ action: 'status' });

/** Email always counts; the number is optional. Throws when the number isn't a full one. */
export async function setFindable(on: boolean, number?: string): Promise<Findable> {
  if (!number?.trim()) return call<Findable>({ action: 'setFindable', on });
  const full = fullNumber(number, myCode());
  if (!full) throw new Error('That number looks too short. Include the area code.');
  return call<Findable>({ action: 'setFindable', on, phone: phoneKey(full), phoneEnd: full.slice(-4) });
}

/** People waiting for a yes. Only a group's admins may read these. */
export function subscribeJoinRequests(groupId: string, onChange: (list: JoinRequest[]) => void): () => void {
  return onSnapshot(
    query(collection(db, 'groups', groupId, 'joinRequests'), where('status', '==', 'open')),
    (snap) => onChange(snap.docs.map((d) => ({ uid: d.id, groupId, name: String(d.get('name') ?? 'Someone'), photoURL: d.get('photoURL') ?? null, friend: d.get('friend') ?? null }))),
    () => onChange([]),
  );
}

export const answerRequest = (r: JoinRequest, yes: boolean) => call({ action: 'answer', groupId: r.groupId, who: r.uid, yes });
export const setFriendsCanAsk = (groupId: string, open: boolean) => call({ action: 'setGroup', groupId, open });
