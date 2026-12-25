import type { DialMark } from '../components/challenge/ChallengeDial';

const DAY = 24 * 60 * 60 * 1000;
const noon = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getTime();

/** Days counted as showing up. A rest day is a choice, not a log. */
const COUNTS = new Set(['workout', 'calories', 'weight', 'photo']);

export type ChallengeDays = {
  phase: 'upcoming' | 'active' | 'ended';
  total: number;
  /** Days until it starts (0 once it has). */
  toGo: number;
  /** 1-based day of the challenge today (0 before it starts, `total` after). */
  day: number;
  /** Days this member logged something. */
  logged: number;
  marks: DialMark[];
};

/** Day-by-day view of a challenge for one member. Dates are YYYY-MM-DD. */
export function challengeDays(params: { startDate: string; weeks: number; today: string; ended?: boolean; logs: Array<{ type: string; date: string }> }): ChallengeDays {
  const total = Math.max(1, Math.round(params.weeks)) * 7;
  const start = noon(params.startDate);
  const offset = Math.round((noon(params.today) - start) / DAY); // 0 on day 1
  const phase = params.ended || offset >= total ? 'ended' : offset < 0 ? 'upcoming' : 'active';
  const hit = new Set<number>();
  for (const l of params.logs) {
    if (!COUNTS.has(l.type)) continue;
    const i = Math.round((noon(l.date) - start) / DAY);
    if (i >= 0 && i < total) hit.add(i);
  }
  const marks: DialMark[] = Array.from({ length: total }, (_, i) => (phase === 'active' && i === offset ? (hit.has(i) ? 'on' : 'today') : hit.has(i) ? 'on' : 'off'));
  return {
    phase,
    total,
    toGo: Math.max(0, -offset),
    day: phase === 'upcoming' ? 0 : Math.min(total, offset + 1),
    logged: hit.size,
    marks,
  };
}
