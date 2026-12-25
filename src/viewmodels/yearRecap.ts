import type { MmrWeeklySummary } from '../services/mmrWeekly';
import { bandOrderIndex } from '../mmr/ranks';
import type { Division, Tier } from '../mmr/types';

const DAY = 24 * 60 * 60 * 1000;
const COUNTS = new Set(['workout', 'calories', 'weight', 'photo']);
const utcNoon = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getTime();

type Rank = { tier: Tier; division: Division | null };
export type RankStop = Rank & { weekId: string };

export type YearRecap = {
  year: number;
  /** First day logged this year. */
  firstDate: string;
  /** Days with at least one log. */
  days: number;
  /** Days from the first log to `through`, inclusive. */
  span: number;
  /** One flag per calendar day of the year. */
  grid: boolean[];
  workouts: number;
  minutes: number;
  /** Workouts by month, January first. */
  months: number[];
  bestMonth: number | null;
  /** Where the member started, the highest rank reached and the latest one, repeats removed. */
  climb: RankStop[];
  peak: RankStop | null;
};

type LogLite = { id: string; type: string; date: string; payload?: unknown };

function rankOf(r: MmrWeeklySummary['rankAfter']): Rank | null {
  return r?.tier ? { tier: r.tier as Tier, division: (r.division ?? null) as Division | null } : null;
}
const order = (r: Rank) => bandOrderIndex({ tier: r.tier, division: r.division ?? undefined });
const same = (a: Rank, b: Rank) => a.tier === b.tier && a.division === b.division;

/**
 * One member's year. Logs may repeat (each lands in every group the member
 * is in, under one id), so they are deduped here.
 */
export function buildYearRecap(params: { year: number; through: string; logs: LogLite[]; weeks: MmrWeeklySummary[] }): YearRecap | null {
  const { year, through } = params;
  const prefix = `${year}-`;
  const byId = new Map<string, LogLite>();
  for (const l of params.logs) if (l.date?.startsWith(prefix) && l.date <= through && COUNTS.has(l.type)) byId.set(l.id, l);
  const logs = [...byId.values()];
  if (!logs.length) return null;

  const jan1 = utcNoon(`${year}-01-01`);
  const length = Math.round((utcNoon(`${year}-12-31`) - jan1) / DAY) + 1;
  const grid: boolean[] = Array.from({ length }, () => false);
  const months: number[] = Array.from({ length: 12 }, () => 0);
  let workouts = 0;
  let minutes = 0;
  let firstDate = through;
  for (const l of logs) {
    const i = Math.round((utcNoon(l.date) - jan1) / DAY);
    if (i >= 0 && i < length) grid[i] = true;
    if (l.date < firstDate) firstDate = l.date;
    if (l.type === 'workout') {
      workouts += 1;
      minutes += Number((l.payload as { durationMinutes?: number } | undefined)?.durationMinutes) || 0;
      months[Number(l.date.slice(5, 7)) - 1]! += 1;
    }
  }
  const top = Math.max(...months);

  const stops = params.weeks
    .filter((w) => w.weekId.startsWith(prefix))
    .sort((a, b) => a.weekId.localeCompare(b.weekId))
    .flatMap((w) => {
      const r = rankOf(w.rankAfter);
      return r ? [{ ...r, weekId: w.weekId }] : [];
    });
  const peak = stops.reduce<RankStop | null>((best, s) => (!best || order(s) > order(best) ? s : best), null);
  const climb: RankStop[] = [];
  for (const s of [stops[0], peak, stops[stops.length - 1]]) {
    if (s && !climb.some((c) => same(c, s))) climb.push(s);
  }

  return {
    year,
    firstDate,
    days: grid.filter(Boolean).length,
    span: Math.round((utcNoon(through) - utcNoon(firstDate)) / DAY) + 1,
    grid,
    workouts,
    minutes: Math.round(minutes),
    months,
    bestMonth: top > 0 ? months.indexOf(top) : null,
    climb,
    peak,
  };
}
