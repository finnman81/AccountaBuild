import { Linking, Platform, Share } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import { db } from '../firebase/firebase';
import { initialsOf, smsLink, textAddress, type PickedContact } from '../viewmodels/textInvite';
import { buildInviteMessage } from './groups';

/** Seats we ask a member to fill. A target, never a gate. */
export const INVITE_SEATS = 5;

type Target = { uid: string; groupId: string; groupName: string | null | undefined; code: string };

const key = (uid: string, groupId: string) => `invitesSent:${uid}:${groupId}`;
const listeners = new Set<() => void>();

export async function getInvitesSent(uid: string, groupId: string): Promise<number> {
  const v = await AsyncStorage.getItem(key(uid, groupId)).catch(() => null);
  return Math.max(0, Number(v) || 0);
}

export function onInvitesSent(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/**
 * Open the share sheet with the group's invite. Returns true when it was sent.
 * iOS says when the sheet was closed without sharing; Android never does, so
 * there an opened sheet counts.
 */
export async function sendInvite({ uid, groupId, groupName, code }: Target): Promise<boolean> {
  try {
    const res = await Share.share({ message: buildInviteMessage(groupName, code) });
    if (res.action === Share.dismissedAction) return false;
  } catch {
    return false;
  }
  await countInvite(uid, groupId, null);
  return true;
}

/** Initials of the people picked from contacts, one per invite. Kept on this phone, never uploaded. */
export async function getInvitedInitials(uid: string, groupId: string): Promise<string[]> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(`invitesTo:${uid}:${groupId}`)) ?? '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

async function countInvite(uid: string, groupId: string, name: string | null) {
  const sent = await getInvitesSent(uid, groupId);
  const who = await getInvitedInitials(uid, groupId);
  while (who.length < sent) who.push('');
  who[sent] = initialsOf(name);
  await AsyncStorage.multiSet([
    [key(uid, groupId), String(sent + 1)],
    [`invitesTo:${uid}:${groupId}`, JSON.stringify(who)],
  ]).catch(() => {});
  listeners.forEach((l) => l());
}

type ContactsModule = { presentContactPickerAsync?: () => Promise<PickedContact | null | undefined> };
type SmsModule = {
  isAvailableAsync?: () => Promise<boolean>;
  sendSMSAsync?: (to: string[], message: string, options: object) => Promise<{ result?: string }>;
};

/**
 * Invite one person from contacts by text.
 *
 * iPhone: Apple's picker, then the message sheet with the text ready. The
 * picker needs no contacts permission, because the app only receives the
 * person who was tapped. One person at a time, and the member presses Send:
 * App Store rule 5.1.2 forbids "select all" and texting on someone's behalf.
 *
 * Both native modules arrive with the next build. Before that, and on Android
 * (where the picker would need the full contacts permission), the texting app
 * opens instead. Don't import expo-contacts or expo-sms here: they throw at
 * load on builds without them.
 */
export async function textInvite(who: Target | (() => Target | null)): Promise<boolean> {
  const latest = () => (typeof who === 'function' ? who() : who);
  const target = latest();
  if (!target) return false;
  const { uid, groupId } = target;
  try {
    if (Platform.OS === 'ios') {
      const contacts = requireOptionalNativeModule<ContactsModule>('ExpoContacts');
      const sms = requireOptionalNativeModule<SmsModule>('ExpoSMS');
      if (contacts?.presentContactPickerAsync && sms?.sendSMSAsync && (await sms.isAvailableAsync?.())) {
        const person = await contacts.presentContactPickerAsync();
        if (!person) return false;
        const to = textAddress(person);
        const now = latest() ?? target;
        if (!to) return await sendInvite(now);
        // The picker is still sliding away; a sheet opened on top of it is dropped.
        await new Promise((r) => setTimeout(r, SHEET_GAP_MS));
        const res = await sms.sendSMSAsync([to], buildInviteMessage(now.groupName, now.code), {});
        if (res?.result !== 'sent') return false;
        await countInvite(uid, groupId, person.name ?? [person.firstName, person.lastName].filter(Boolean).join(' '));
        return true;
      }
    }
    await Linking.openURL(smsLink(Platform.OS, buildInviteMessage(target.groupName, target.code)));
  } catch {
    return sendInvite(target); // no texting on this device
  }
  await countInvite(uid, groupId, null);
  return true;
}

/** This phone can open contacts inside the app and text the person picked. */
export async function canPickContacts(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    const sms = requireOptionalNativeModule<SmsModule>('ExpoSMS');
    return !!requireOptionalNativeModule<ContactsModule>('ExpoContacts')?.presentContactPickerAsync && !!(await sms?.isAvailableAsync?.());
  } catch {
    return false;
  }
}

/** Contacts, without the text: the setup preview. Null when they closed it. */
export async function pickContactName(): Promise<string | null> {
  const p = await requireOptionalNativeModule<ContactsModule>('ExpoContacts')?.presentContactPickerAsync?.().catch(() => null);
  return p ? p.name ?? [p.firstName, p.lastName].filter(Boolean).join(' ') : null;
}

/** One sheet has to be gone before the next can open. */
export const SHEET_GAP_MS = 700;

/**
 * Contacts, text, contacts again, until every seat is taken or they stop.
 * Each person is still picked and sent by hand (rule 5.1.2 above). `target`
 * is asked each time: their own code can land while contacts is open.
 */
export async function textInvites(target: () => Target | null): Promise<void> {
  const chain = await canPickContacts();
  for (;;) {
    const t = target();
    if (!t || (await getInvitesSent(t.uid, t.groupId)) >= INVITE_SEATS) return;
    if (!(await textInvite(target)) || !chain) return;
    await new Promise((r) => setTimeout(r, SHEET_GAP_MS));
  }
}

/** People in this group who came in through my invite. */
export function subscribeMyRecruits(groupId: string, uid: string, onChange: (uids: string[]) => void): () => void {
  return onSnapshot(
    query(collection(db, 'groups', groupId, 'members'), where('invitedBy', '==', uid)),
    (snap) => onChange(snap.docs.map((d) => d.id)),
    () => onChange([]),
  );
}
