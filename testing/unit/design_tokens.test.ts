import fs from 'fs';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { scan, compare, countOffTokens, BASELINE } = require('../../scripts/check-design');

describe('design tokens (docs/DESIGN.md)', () => {
  it('no file gains a stray font size, corner or hex color', () => {
    expect(compare(scan(), JSON.parse(fs.readFileSync(BASELINE, 'utf8')))).toEqual([]);
  });

  it('counts strays and lets tokens through', () => {
    expect(countOffTokens("a: { fontSize: 15, borderRadius: 14 }, b: { fontSize: 17, borderRadius: 13, color: '#FF0000' }")).toEqual({ fontSize: 1, radius: 1, hex: 1 });
    expect(compare({ 'src/new.tsx': { fontSize: 1, radius: 0, hex: 0 } }, {})).toHaveLength(1);
  });
});
