import { DEFAULT_TZ, nextIsoWeekId } from './time';

/**
 * Shield ranges (vacation + hibernation) read off the public mirror. Pure: no
 * Firebase imports, so viewmodels and unit tests can load this freely.
 */
export type PublicHibernation = {
  hibernatingFromWeekId?: string | null;
  hibernatingUntilWeekId?: string | null;
};

/** Is this public profile asleep for the given week? */
export function isHibernating(pub: PublicHibernation | null | undefined, weekId: string): boolean {
  const from = pub?.hibernatingFromWeekId;
  const until = pub?.hibernatingUntilWeekId;
  if (!from || !until) return false;
  return weekId >= from && weekId <= until;
}

/**
 * Every ISO week in which this member is shielded — booked vacation or
 * hibernation — from the public mirror. Used by the DAILY streak: a shielded
 * week's days neither add to nor break the chain, matching what the server
 * already does for the WEEK streak. Without this the "39d" chip reset to 0 on
 * day three of a booked vacation (prod 2026-09-04) while streakWeeks held.
 */
export function shieldedWeekIds(pub: {
  vacationWeekIds?: string[] | null;
  vacationFromWeekId?: string | null;
  vacationUntilWeekId?: string | null;
  hibernatingFromWeekId?: string | null;
  hibernatingUntilWeekId?: string | null;
} | null | undefined): Set<string> {
  const out = new Set<string>();
  const walk = (from?: string | null, until?: string | null) => {
    if (!from || !until || from > until) return;
    let w = from;
    for (let i = 0; i < 60 && w <= until; i += 1) {
      out.add(w);
      w = nextIsoWeekId(w, DEFAULT_TZ);
    }
  };
  // The full booked list survives later bookings/cancels; the range alone
  // only ever described the latest booking.
  for (const w of pub?.vacationWeekIds ?? []) out.add(w);
  walk(pub?.vacationFromWeekId, pub?.vacationUntilWeekId);
  walk(pub?.hibernatingFromWeekId, pub?.hibernatingUntilWeekId);
  return out;
}

/**
 * Holiday rest days for EVERYONE: a missed day here neither counts nor breaks
 * the daily streak; a logged day still counts. Thanksgiving 2026 broke most
 * streaks (prod 11/28: daily logging fell to 5 members on 11/25 and 11/26),
 * so Thu 11/19 through Sun 11/29 rest for all, and the chain picks up on
 * Monday 11/30. Opens 11/19, not 11/21: one member's 135-day chain broke on
 * 11/19-20, and the two extra days change no one else's number. Lives in the
 * walk, not in a stored number, so every recompute (mine and my teammates'
 * rails) agrees.
 */
export const HOLIDAY_REST_DAYS: ReadonlySet<string> = new Set([
  '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24',
  '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29',
]);

/** Holiday weeks: scored like a vacation week for everyone. Mirror of functions/mmr-core.js HOLIDAY_WEEKS. */
export const HOLIDAY_WEEKS: ReadonlySet<string> = new Set(['2026-W48']);

export function isHolidayRestDay(ymd: string): boolean {
  return HOLIDAY_REST_DAYS.has(ymd);
}
