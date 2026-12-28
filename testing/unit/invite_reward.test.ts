import { codeFromPaste, initialsOf, smsLink, textAddress } from '../../src/viewmodels/textInvite';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { freezePool, rewardInvite } = require('../../functions/invite-reward');

describe('invite reward', () => {
  it('adds this week’s grants to what the week started with, capped at 2', () => {
    expect(freezePool(0, undefined, '2027-W01')).toBe(0);
    expect(freezePool(1, { '2026-W53': 1 }, '2027-W01')).toBe(1);
    expect(freezePool(0, { '2027-W01': 1 }, '2027-W01')).toBe(1);
    expect(freezePool(1, { '2027-W01': 5 }, '2027-W01')).toBe(2);
    expect(freezePool(0, { '2027-W01': 'x' }, '2027-W01')).toBe(0);
  });

  const fakeDb = () => {
    const created = new Set<string>();
    const sets: string[] = [];
    return {
      sets,
      doc: (p: string) => p,
      batch: () => {
        let id = '';
        const mine: string[] = [];
        return {
          create: (p: string) => { id = p; },
          set: (p: string) => { mine.push(p); },
          commit: async () => {
            if (created.has(id)) throw Object.assign(new Error('exists'), { code: 6 });
            created.add(id);
            sets.push(...mine);
          },
        };
      },
    };
  };

  it('pays both sides once per new person, whoever invites them next', async () => {
    const db = fakeDb();
    const p = { memberId: 'new', inviterName: 'A', memberName: 'B' };
    expect(await rewardInvite(db, { ...p, inviter: 'a' })).toBe(true);
    expect(db.sets.filter((s) => s === 'users/a' || s === 'users/new')).toHaveLength(2);
    expect(await rewardInvite(db, { ...p, inviter: 'other' })).toBe(false);
    expect(db.sets.some((s) => s.includes('other'))).toBe(false);
  });
});

describe('text an invite', () => {
  it('picks the mobile number, then any number, then email', () => {
    expect(textAddress({ phoneNumbers: [{ number: '1', label: 'home' }, { number: '2', label: 'mobile' }] })).toBe('2');
    expect(textAddress({ phoneNumbers: [{ number: '1', label: 'home' }] })).toBe('1');
    expect(textAddress({ emails: [{ email: 'a@b.co' }] })).toBe('a@b.co');
    expect(textAddress({})).toBeNull();
  });
  it('writes the link each phone expects and keeps only initials', () => {
    expect(smsLink('ios', 'Join & go')).toBe('sms:&body=Join%20%26%20go');
    expect(smsLink('android', 'x')).toBe('sms:?body=x');
    expect([initialsOf('Sam Lee Park'), initialsOf('Sam'), initialsOf(null)]).toEqual(['SP', 'S', '']);
  });
});

describe('codeFromPaste', () => {
  it('finds the code in a link, the whole message, or alone', () => {
    expect(codeFromPaste('https://app.munitor.ai/join/abc123')).toBe('ABC123');
    expect(codeFromPaste('Join "Barcode: zebras" on AccountaBuild. Weekly goals.\nhttps://app.munitor.ai/join/ABC123\nCode: ABC123')).toBe('ABC123');
    expect(codeFromPaste('Code: K7M2QX')).toBe('K7M2QX');
    expect(codeFromPaste(' k7m2qx ')).toBe('K7M2QX');
  });
  it('ignores anything else', () => {
    for (const t of [null, '', 'hello there', 'https://app.munitor.ai/join/ABC1234', '1234567']) expect(codeFromPaste(t)).toBeNull();
  });
});
