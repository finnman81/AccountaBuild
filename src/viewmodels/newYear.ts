import { bandForMMR } from '../mmr/ranks';
import type { Division, Tier } from '../mmr/types';

/**
 * The January 4 flow: welcome back, new season, goals, notifications, lock in.
 *
 * Who sees it (Jake, 2026-12-28): only people who were here before the season
 * turned. Onboarding asks the same questions, so:
 *   - set up on or after Jan 4: never
 *   - set up in the last weeks of December: the short version, no questions
 *   - everyone else: all of it
 */
export const NEW_YEAR = {
  year: 2027,
  fromYmd: '2027-01-04',
  untilYmd: '2027-01-10',
  /** Set up on or after this day = just answered, so don't ask again. */
  recentFromYmd: '2026-12-15',
  weekId: '2027-W01',
  prevSeasonId: '2026Q4',
  seasonId: '2027Q1',
  /** groups/{id}/signatures/{commitId}_{uid} */
  commitId: 'january-2027',
  days: 28,
  weeks: 4,
  weeksLabel: 'weeks, Jan 4 to 31',
} as const;

export type NewYearVersion = 'full' | 'short';

export const newYearOpen = (today: string): boolean => today >= NEW_YEAR.fromYmd && today <= NEW_YEAR.untilYmd;

/** `setUpYmd`: the later of the signup day and the day onboarding was finished. */
export function newYearVersion(setUpYmd: string | null): NewYearVersion | null {
  if (!setUpYmd || setUpYmd >= NEW_YEAR.fromYmd) return null;
  return setUpYmd >= NEW_YEAR.recentFromYmd ? 'short' : 'full';
}

export type RankLite = { tier: Tier; division: Division | null };

const ONE_DOWN: Record<Tier, Tier> = {
  Iron: 'Iron', Bronze: 'Bronze', Silver: 'Bronze', Gold: 'Silver', Platinum: 'Gold', Diamond: 'Platinum', Master: 'Diamond', Challenger: 'Master',
};

/** Where the yearly reset puts this FP. Mirrors functions/mmr-season.js (tested against it). */
export function rankAfterReset(mmr: number): RankLite {
  const b = bandForMMR(mmr);
  const tier = ONE_DOWN[b.tier];
  if (tier === 'Master' || tier === 'Challenger') return { tier, division: null };
  return { tier, division: (b.division ?? 1) as Division };
}

export const sameRank = (a: RankLite, b: RankLite) => a.tier === b.tier && a.division === b.division;

type LogLite = { type: string; date: string; source?: string; ts?: unknown };
const DAY = 86_400_000;
const noon = (ymd: string) => Date.parse(`${ymd}T12:00:00Z`);

/**
 * Days trained a week over the last eight weeks, or since the first log if
 * that is sooner. Null when there is too little to say anything.
 */
export function averageTrainingDays(logs: LogLite[], today: string): number | null {
  if (!logs.length) return null;
  const first = logs.reduce((m, l) => (l.date < m ? l.date : m), today);
  const from = Math.max(noon(first), noon(today) - 56 * DAY);
  const span = Math.round((noon(today) - from) / DAY);
  if (span < 14) return null;
  const days = new Set(logs.filter((l) => l.type === 'workout' && l.date < today && noon(l.date) >= from).map((l) => l.date));
  if (!days.size) return null;
  return Math.round((days.size / (span / 7)) * 10) / 10;
}

/** A target closer to what they really do, or null when the goal already fits. */
export function suggestedDays(goal: number, average: number | null): number | null {
  if (average == null) return null;
  const fit = average < goal ? Math.ceil(average) : Math.floor(average);
  const n = Math.min(7, Math.max(1, fit));
  return n === goal ? null : n;
}

/** The hour (0-23, phone time) they usually log by hand. Null unless there's a real habit. */
export function usualLogHour(logs: LogLite[]): number | null {
  const hours = new Array<number>(24).fill(0);
  let total = 0;
  for (const l of logs) {
    if (l.source && l.source !== 'self_reported') continue; // synced logs carry the sync time
    const ts = l.ts as { toDate?: () => Date } | undefined;
    const d = typeof ts?.toDate === 'function' ? ts.toDate() : null;
    if (!d) continue;
    hours[d.getHours()]! += 1;
    total += 1;
  }
  if (total < 10) return null;
  const top = hours.indexOf(Math.max(...hours));
  return hours[top]! / total >= 0.15 ? top : null;
}

export type NewYearAnswers = {
  workouts: boolean;
  days: number;
  calories: boolean;
  kcal: number;
  calorieDays: number;
  weight: boolean;
  weighIns: number;
};

const PARTS: Array<[keyof NewYearAnswers, Array<keyof NewYearAnswers>]> = [
  ['workouts', ['days']],
  ['calories', ['kcal', 'calorieDays']],
  ['weight', ['weighIns']],
];

/** Numbers under a switch that is off (and was off) don't count as a change. */
export function goalsChanged(a: NewYearAnswers, b: NewYearAnswers): boolean {
  return PARTS.some(([on, nums]) => a[on] !== b[on] || (b[on] === true && nums.some((k) => a[k] !== b[k])));
}

/** The goal the promise is drawn around, and the others in words. */
export function promiseParts(a: NewYearAnswers): { main: { days: number; label: string }; rest: string[] } {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const parts = [
    ...(a.workouts ? [{ days: a.days, label: `${n(a.days, 'workout', 'workouts')} a week`, short: '' }] : []),
    ...(a.calories ? [{ days: a.calorieDays, label: `${n(a.calorieDays, 'calorie day', 'calorie days')} a week`, short: n(a.calorieDays, 'calorie day', 'calorie days') }] : []),
    ...(a.weight ? [{ days: a.weighIns, label: `${n(a.weighIns, 'weigh-in', 'weigh-ins')} a week`, short: n(a.weighIns, 'weigh-in', 'weigh-ins') }] : []),
  ];
  const [main = { days: 3, label: 'Your goals', short: '' }, ...others] = parts;
  return { main: { days: main.days, label: main.label }, rest: others.map((p) => (others.length === 1 ? p.label : p.short)) };
}

/** Which of Mon to Sun to light for a goal of `n` days: spread out, with rest between. */
export function spreadDays(n: number): boolean[] {
  const SPREAD = [[], [2], [1, 4], [0, 2, 4], [0, 1, 3, 4], [0, 1, 2, 4, 5], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6]];
  const on = SPREAD[Math.max(0, Math.min(7, Math.round(n)))]!;
  return Array.from({ length: 7 }, (_, d) => on.includes(d));
}

/** "4 hours", "1 hour", "3 hr 45 min". */
export function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!m) return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  return h ? `${h} hr ${m} min` : `${m} min`;
}

export function clockParts(hhmm: string): { time: string; half: 'AM' | 'PM' } {
  const [h = 18, m = 0] = hhmm.split(':').map(Number);
  return { time: `${h % 12 || 12}:${String(m).padStart(2, '0')}`, half: h < 12 ? 'AM' : 'PM' };
}

/** "6 PM", or "6:30 PM" when it isn't on the hour. */
export function clockShort(hhmm: string): string {
  const { time, half } = clockParts(hhmm);
  return `${time.replace(/:00$/, '')} ${half}`;
}
