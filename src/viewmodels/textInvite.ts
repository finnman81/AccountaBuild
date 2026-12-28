/** What the invite-by-text flow decides, kept apart from the phone and Firebase so it can be tested. */

export type PickedContact = {
  name?: string;
  firstName?: string;
  lastName?: string;
  phoneNumbers?: Array<{ number?: string; digits?: string; label?: string }>;
  emails?: Array<{ email?: string }>;
};
/** The number a text should go to: a mobile if one is marked, else the first, else an email (iMessage takes it). */
export function textAddress(c: PickedContact): string | null {
  const phones = (c.phoneNumbers ?? []).filter((p) => p.number || p.digits);
  const best = phones.find((p) => /mobile|iphone|cell/i.test(p.label ?? '')) ?? phones[0];
  return best?.number ?? best?.digits ?? c.emails?.find((e) => e.email)?.email ?? null;
}

export function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return [parts[0], parts.length > 1 ? parts[parts.length - 1] : ''].map((p) => (p ? Array.from(p)[0]! : '')).join('').toUpperCase();
}

/** The join code in something pasted: the link, the whole invite message, or the code alone. */
export function codeFromPaste(text: string | null | undefined): string | null {
  const t = (text ?? '').trim();
  const m = /join\/([A-Za-z0-9]{6})(?![A-Za-z0-9])/.exec(t) ?? /code:?\s+([A-Za-z0-9]{6})(?![A-Za-z0-9])/i.exec(t) ?? /^([A-Za-z0-9]{6})$/.exec(t);
  return m ? m[1]!.toUpperCase() : null;
}

/** Opens the texting app with the invite written. The member picks who it goes to there. */
export const smsLink = (os: string, body: string) => `sms:${os === 'ios' ? '&' : '?'}body=${encodeURIComponent(body)}`;
