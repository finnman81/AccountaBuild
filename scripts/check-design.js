/**
 * Counts off-token font sizes, corner radii and hex colors in src, per file,
 * and compares them with design-baseline.json. A file may go down, never up.
 *   node scripts/check-design.js            check
 *   node scripts/check-design.js --update   save today's counts
 * Rules: docs/DESIGN.md
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BASELINE = path.join(__dirname, 'design-baseline.json');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const numbers = (text, re) => new Set([...text.matchAll(re)].map((m) => Number(m[1])));

const SIZES = numbers(read('src/theme/typography.ts'), /fontSize: ([\d.]+)/g);
const RADII = numbers(read('src/theme/radius.ts'), /: (\d+),/g);
for (const n of [0, 1, 2, 3]) RADII.add(n); // hairline bars and marks

function countOffTokens(code) {
  const off = (re, ok) => [...code.matchAll(re)].filter((m) => !ok.has(Number(m[1]))).length;
  return {
    fontSize: off(/fontSize: ([\d.]+)/g, SIZES),
    radius: off(/border(?:Top|Bottom)?(?:Left|Right)?Radius: ([\d.]+)/g, RADII),
    hex: [...code.matchAll(/['"]#[0-9a-fA-F]{3,8}['"]/g)].length,
  };
}

function files(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (p === 'src/theme') return [];
    return e.isDirectory() ? files(p) : /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

function scan() {
  const out = {};
  for (const f of files('src').sort()) {
    const c = countOffTokens(read(f));
    if (c.fontSize || c.radius || c.hex) out[f] = c;
  }
  return out;
}

function compare(now, base) {
  const problems = [];
  for (const [f, c] of Object.entries(now)) {
    for (const k of Object.keys(c)) {
      const was = base[f]?.[k] ?? 0;
      if (c[k] > was) problems.push(`${f}: ${k} off-token ${was} -> ${c[k]}`);
    }
  }
  return problems;
}

module.exports = { countOffTokens, scan, compare, BASELINE };

if (require.main === module) {
  if (process.argv.includes('--update')) {
    fs.writeFileSync(BASELINE, `${JSON.stringify(scan(), null, 1)}\n`);
    console.log('Baseline saved.');
  } else {
    const problems = compare(scan(), JSON.parse(fs.readFileSync(BASELINE, 'utf8')));
    if (problems.length) {
      console.error(`Off-token styles added. See docs/DESIGN.md.\n${problems.join('\n')}`);
      process.exit(1);
    }
    console.log('Design tokens OK.');
  }
}
