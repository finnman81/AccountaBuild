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

/** Opens the texting app with the invite written. The member picks who it goes to there. */
export const smsLink = (os: string, body: string) => `sms:${os === 'ios' ? '&' : '?'}body=${encodeURIComponent(body)}`;
