/**
 * Which app a synced workout came from, and what a member must switch on in
 * that app so its workouts reach Apple Health or Health Connect.
 *
 * Matched on the app's bundle id (iPhone) or package name (Android). The name
 * alone is not enough: our HealthKit library's `source.name` reads back as
 * "SourceProxy" for every app.
 */
export type SourceApp = 'garmin' | 'strava' | 'whoop' | 'oura' | 'peloton' | 'nike' | 'fitbit' | 'apple' | 'other';

const MATCH: Array<[string, SourceApp]> = [
  ['garmin', 'garmin'],
  ['strava', 'strava'],
  ['whoop', 'whoop'],
  ['oura', 'oura'],
  ['peloton', 'peloton'],
  ['nike', 'nike'],
  ['fitbit', 'fitbit'],
  // Apple Watch and the Fitness app both write as com.apple.health.<device id>.
  ['com.apple.', 'apple'],
];

export function sourceApp(id?: string | null): SourceApp | null {
  const s = String(id ?? '').toLowerCase();
  if (!s || s === 'sourceproxy') return null;
  return MATCH.find(([part]) => s.includes(part))?.[1] ?? 'other';
}

export type GuideApp = 'garmin' | 'strava' | 'whoop';
export type Guide = { app: GuideApp; name: string; steps: string[]; note: string };

/** Steps checked against Garmin's, Strava's and WHOOP's own help pages, 2026-12-28. */
export function connectGuides(os: 'ios' | 'android'): Guide[] {
  const store = os === 'ios' ? 'Apple Health' : 'Health Connect';
  return [
    {
      app: 'garmin',
      name: 'Garmin',
      steps: os === 'ios'
        ? ['In Garmin Connect, tap More, then Settings.', 'Tap Connect Apps, then Apple Health.', 'Turn on Workouts and tap Allow.']
        : ['In Garmin Connect, tap More, then Settings.', 'Tap Connected Apps, then Health Connect.', 'Turn on Exercise and tap Allow.'],
      note: `Garmin sends workouts to ${store} while its app is open. Open Garmin Connect after a workout and we take it from there.`,
    },
    {
      app: 'strava',
      name: 'Strava',
      steps: os === 'ios'
        ? ['In Strava, open the You tab and tap the settings icon.', 'Tap Manage Apps and Devices, then Health, and connect.', 'Allow Workouts, then turn on Send to Health.']
        : ['In Strava, open the You tab and tap the settings icon.', 'Tap Manage Apps and Devices, then Health Connect.', 'Follow the prompts to connect.'],
      note: `Strava sends each activity to ${store}. We pick it up from there.`,
    },
    {
      app: 'whoop',
      name: 'WHOOP',
      steps: os === 'ios'
        ? ['In WHOOP, tap More, then App Settings.', 'Tap Integrations, then Apple Health, then Connect.', 'Turn on Workouts and tap Allow.']
        : ['In WHOOP, tap More.', 'Under Account & Settings, tap Integrations.', 'Tap Health Connect, then Set Up, and allow Exercise.'],
      note: `WHOOP sends your workouts to ${store}. Stretching and meditation stay in WHOOP.`,
    },
  ];
}

export function countBySource(ids: Array<string | null | undefined>): Partial<Record<SourceApp, number>> {
  const out: Partial<Record<SourceApp, number>> = {};
  for (const id of ids) {
    const app = sourceApp(id);
    if (app) out[app] = (out[app] ?? 0) + 1;
  }
  return out;
}

type Session = { workoutType: string; durationMinutes: number; startDate: Date };
const SAME_SESSION_MS = 15 * 60 * 1000;

/**
 * One session often arrives twice: phone and watch, or Garmin and Strava.
 * Same type starting within 15 minutes = one session. Keep the copy the group
 * already has, so a second app sending the same run later does not log it
 * twice. With none logged yet, keep the longest.
 */
export async function oneCopyEach<T extends Session>(
  items: T[],
  dayOf: (d: Date) => string,
  isLogged: (item: T) => Promise<boolean>,
): Promise<T[]> {
  const sessions: T[][] = [];
  for (const w of [...items].sort((a, b) => b.durationMinutes - a.durationMinutes)) {
    const same = sessions.find(([k]) =>
      k.workoutType === w.workoutType &&
      dayOf(k.startDate) === dayOf(w.startDate) &&
      Math.abs(k.startDate.getTime() - w.startDate.getTime()) <= SAME_SESSION_MS);
    if (same) same.push(w);
    else sessions.push([w]);
  }
  const kept: T[] = [];
  for (const copies of sessions) {
    let keep = copies[0];
    if (copies.length > 1) {
      for (const c of copies) {
        if (await isLogged(c).catch(() => false)) { keep = c; break; }
      }
    }
    kept.push(keep);
  }
  return kept;
}
