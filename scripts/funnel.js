// Read-only funnel from Auth + Firestore. Prints counts only, no names.
const admin = require('../functions/node_modules/firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require('../accountabuild-firebase-adminsdk-fbsvc-9310efcafb.json')) });
const db = admin.firestore();
const SKIP_GROUPS = new Set(['emu-test-group', 'demo-review-crew']);
const DAY = 864e5;
(async () => {
  const users = [];
  let tok;
  do { const r = await admin.auth().listUsers(1000, tok); users.push(...r.users); tok = r.pageToken; } while (tok);
  const udocs = new Map((await db.collection('users').get()).docs.map((d) => [d.id, d.data()]));
  const groups = (await db.collection('groups').get()).docs.filter((g) => !SKIP_GROUPS.has(g.id));
  const memberOf = new Map(); // uid -> [{g, joinedAt, size}]
  const logDays = new Map(); // uid -> Set of dates
  const gsize = new Map();
  for (const g of groups) {
    const ms = await g.ref.collection('members').get();
    gsize.set(g.id, ms.size);
    for (const m of ms.docs) {
      const a = memberOf.get(m.id) || []; a.push({ g: g.id, joinedAt: m.get('joinedAt')?.toDate?.() }); memberOf.set(m.id, a);
    }
    const logs = await g.ref.collection('logs').select('uid', 'date', 'source').get();
    for (const l of logs.docs) {
      const u = l.get('uid'); if (!u) continue;
      const s = logDays.get(u) || new Set(); s.add(l.get('date')); logDays.set(u, s);
    }
  }
  const testUids = new Set();
  for (const gid of SKIP_GROUPS) (await db.collection('groups').doc(gid).collection('members').get()).docs.forEach((m) => { if (!memberOf.has(m.id)) testUids.add(m.id); });
  const now = Date.now();
  const rows = users.filter((u) => !testUids.has(u.uid)).map((u) => {
    const created = new Date(u.metadata.creationTime).getTime();
    const d = udocs.get(u.uid) || {};
    const days = [...(logDays.get(u.uid) || [])].filter(Boolean).map((x) => new Date(x + 'T12:00:00Z').getTime()).sort();
    const mem = memberOf.get(u.uid) || [];
    const inWin = (a, b) => days.some((t) => t >= created + a * DAY - DAY && t < created + b * DAY);
    return {
      created, ageDays: (now - created) / DAY,
      hasDoc: !!udocs.get(u.uid), onboarded: d.onboarding?.completed === true,
      inGroup: mem.length > 0, maxGroup: Math.max(0, ...mem.map((m) => gsize.get(m.g))),
      anyLog: days.length > 0, logD0_1: inWin(0, 2), wk1: inWin(0, 7), wk2: inWin(7, 14), wk4: inWin(21, 28),
      last14: days.some((t) => t > now - 14 * DAY), last7: days.some((t) => t > now - 7 * DAY),
      lastOpen: d.appHealth?.lastOpenedAt?.toDate?.().getTime() || 0,
      platform: d.appHealth?.platform || '?',
    };
  });
  const pct = (n, d) => (d ? `${n} (${Math.round((100 * n) / d)}%)` : `${n}`);
  const report = (label, rs) => {
    const n = rs.length; if (!n) return;
    const c = (f) => rs.filter(f).length;
    console.log(`\n== ${label}: ${n} accounts ==`);
    console.log(' has user doc      ', pct(c((r) => r.hasDoc), n));
    console.log(' finished onboarding', pct(c((r) => r.onboarded), n));
    console.log(' in a group now    ', pct(c((r) => r.inGroup), n));
    console.log('   group of 2+     ', pct(c((r) => r.maxGroup >= 2), n));
    console.log('   alone in group  ', pct(c((r) => r.inGroup && r.maxGroup < 2), n));
    console.log(' logged ever       ', pct(c((r) => r.anyLog), n));
    console.log(' logged day 0-1    ', pct(c((r) => r.logD0_1), n));
    const e14 = rs.filter((r) => r.ageDays >= 14), e28 = rs.filter((r) => r.ageDays >= 28);
    console.log(' logged in week 2  ', pct(e14.filter((r) => r.wk2).length, e14.length), `of ${e14.length} old enough`);
    console.log(' logged in week 4  ', pct(e28.filter((r) => r.wk4).length, e28.length), `of ${e28.length} old enough`);
    console.log(' logged last 7d    ', pct(c((r) => r.last7), n));
    console.log(' logged last 14d   ', pct(c((r) => r.last14), n));
    console.log(' opened app last 7d', pct(c((r) => r.lastOpen > now - 7 * DAY), n));
  };
  report('ALL', rows);
  const launch = new Date('2026-10-08T00:00:00Z').getTime();
  report('Signed up before App Store launch (10/8)', rows.filter((r) => r.created < launch));
  report('Signed up since launch', rows.filter((r) => r.created >= launch));
  report('Signed up last 30 days', rows.filter((r) => r.ageDays < 30));
  // No-group accounts: what happened
  const ng = rows.filter((r) => !r.inGroup);
  console.log('\nNo-group accounts:', ng.length, '| onboarded:', ng.filter((r) => r.onboarded).length, '| no user doc:', ng.filter((r) => !r.hasDoc).length, '| opened last 30d:', ng.filter((r) => r.lastOpen > now - 30 * DAY).length);
  console.log('Signups by month:', Object.entries(rows.reduce((a, r) => { const k = new Date(r.created).toISOString().slice(0, 7); a[k] = (a[k] || 0) + 1; return a; }, {})).sort().map(([k, v]) => `${k}:${v}`).join(' '));
  console.log('Groups (real):', groups.length, '| sizes:', [...gsize.values()].sort((a, b) => b - a).join(','));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
