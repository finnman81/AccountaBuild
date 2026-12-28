import { createHash } from 'crypto';

import { andNames, callingCode, contactKeys, emailKey, fullNumber, phoneKey } from '../../src/viewmodels/friends';
import { sha256 } from '../../src/utils/sha256';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const server = require('../../functions/friends');

describe('friend keys', () => {
  it('hashes like the real SHA-256, at every block edge', () => {
    for (const s of ['', 'abc', 'e:josé@x.co', ...[54, 55, 56, 63, 64, 65, 200].map((n) => 'x'.repeat(n))]) {
      expect(sha256(s)).toBe(createHash('sha256').update(s).digest('hex'));
    }
  });
  it('makes the same email key as the server', () => {
    expect(emailKey(' Sam@Example.com ')).toBe(server.emailKey('sam@example.com'));
  });
  it('reads one number however it was saved', () => {
    for (const s of ['(201) 555-0123', '201.555.0123', '1 201 555 0123', '+1 201-555-0123', '0012015550123']) expect(fullNumber(s, '1')).toBe('12015550123');
    expect(fullNumber('07700 900123', '44')).toBe('447700900123');
    expect(fullNumber('+44 7700 900123', '1')).toBe('447700900123');
  });
  it('drops what is not a full number', () => {
    for (const s of ['911', '555-0123', '', null, '*86']) expect(fullNumber(s, '1')).toBeNull();
    expect(fullNumber('201 555 0123', null)).toBeNull();
  });
  it('knows the calling code from the phone language', () => {
    expect([callingCode('en-US'), callingCode('en-GB'), callingCode('es'), callingCode('ja-JP')]).toEqual(['1', '44', '1', null]);
  });
  it('keeps names on the phone, one key per number and email', () => {
    const m = contactKeys([{ name: 'Sam', phoneNumbers: [{ number: '2015550123' }, { number: '+12015550123' }], emails: [{ email: 'S@x.co' }] }], '1');
    expect([...m]).toEqual([[phoneKey('12015550123'), 'Sam'], [emailKey('s@x.co'), 'Sam']]);
  });
  it('joins names', () => {
    expect([['A'], ['A', 'B'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D']].map(andNames)).toEqual(['A', 'A and B', 'A, B and C', 'A, B and 2 more']);
  });
});
