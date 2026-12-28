import { sha256 } from '../utils/sha256';
import type { PickedContact } from './textInvite';

/** Friends from contacts: what leaves the phone, kept apart from the phone and Firebase so it can be tested. */

/** The server reads at most this many (functions/friends.js). */
export const MAX_KEYS = 2000;

/** Calling codes for places a contact's number is likely saved without one. */
const CALLING: Record<string, string> = {
  US: '1', CA: '1', PR: '1', GB: '44', IE: '353', AU: '61', NZ: '64', DE: '49', FR: '33', ES: '34', IT: '39', NL: '31',
  SE: '46', NO: '47', DK: '45', MX: '52', BR: '55', AR: '54', IN: '91', ZA: '27',
};
export const callingCode = (locale: string): string | null =>
  CALLING[(/[-_]([A-Z]{2})(?:[-_]|$)/.exec(locale)?.[1] ?? 'US')] ?? null;

/** Digits with the country code, or null when it can't be a full number. */
export function fullNumber(raw: string | null | undefined, code: string | null): string | null {
  const t = String(raw ?? '').trim();
  const digits = t.replace(/\D/g, '');
  let out: string;
  if (t.startsWith('+')) out = digits;
  else if (digits.startsWith('00')) out = digits.slice(2);
  else if (code === '1') out = digits.length === 10 ? `1${digits}` : digits;
  else if (code) out = code + digits.replace(/^0/, '');
  else return null;
  if (out.startsWith('1') && out.length !== 11) return null;
  return out.length >= 9 && out.length <= 15 ? out : null;
}

export const phoneKey = (full: string) => sha256(`p:${full}`);
export const emailKey = (email: string) => sha256(`e:${email.trim().toLowerCase()}`);

/** One key per number and email, and which contact each came from. The names stay on the phone. */
export function contactKeys(contacts: PickedContact[], code: string | null): Map<string, string> {
  const out = new Map<string, string>();
  const add = (key: string, name: string) => { if (out.size < MAX_KEYS && !out.has(key)) out.set(key, name); };
  const nameOf = (c: PickedContact) => c.name ?? [c.firstName, c.lastName].filter(Boolean).join(' ');
  // Numbers first: if a huge address book hits the limit, they match best.
  for (const c of contacts) {
    for (const p of c.phoneNumbers ?? []) {
      const n = fullNumber(p.number ?? p.digits, code);
      if (n) add(phoneKey(n), nameOf(c));
    }
  }
  for (const c of contacts) for (const e of c.emails ?? []) if (e.email?.includes('@')) add(emailKey(e.email), nameOf(c));
  return out;
}

/** "Sam", "Sam and Alex", "Sam, Alex and 2 more". */
export function andNames(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}
