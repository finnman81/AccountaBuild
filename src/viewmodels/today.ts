import type { GroupLog, LogType } from '../services/logs';
import type { PublicUser } from '../services/publicUsers';
import type { Tier } from '../mmr/types';
import { formatMinutesHM, formatWeightForUnits, friendlyNameFromDisplayName, type Units } from '../utils/formatters';
import { isHibernating, isHolidayRestDay, shieldedWeekIds } from '../mmr/shields';
import { DEFAULT_TZ, isoWeekIdInTz, yyyyMmDdInTz, zonedNoonUtcFromYmd } from '../mmr/time';

export type ChecklistType = 'calories' | 'workout' | 'weight';
export type Division = 1 | 2 | 3 | 4;

export type TodayLogEntry = {
  logId: string;
  type: ChecklistType;
  date: string;
  loggedAtMs: number | null;
  valueLine: string;
  payload: any;
  /** FP this log earned when saved (stamped by the FP toast); absent = unknown. */
  fpDelta: number | null;
  /** Group the log lives in (personal views merge all groups); edits go here. */
  groupId?: string;
};
export type ChecklistItem = {
  type: ChecklistType;
  title: string;
  logged: boolean;
  loggedAtMs: number | null;
  valueLine: string;
  /** The raw log entries behind this row (for edit/delete). */
  entries: TodayLogEntry[];
};
export type TodayChecklist = { items: ChecklistItem[]; doneCount: number; total: number };

export type TeamMemberToday = {
  uid: string;
  name: string;
  photoURL: string | null;
  status: 'logged' | 'notLogged';
  streakLeader: boolean;
  atRisk: boolean;
  streakDays: number;
  valueLine: string;
};
export type TeamToday = { members: TeamMemberToday[]; loggedCount: number; total: number };

export type LeaderboardPreviewRow = {
  /** FP earned this week (weekly mode only; null in all-time mode). */
  weekDelta?: number | null;
  rank: number;
  isTied: boolean;
  uid: string;
  name: string;
  tier: Tier | null;
  division: Division | null;
  mmr: number | null;
  isMe: boolean;
};

const TIERS: Tier[] = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Challenger'];
function asTier(x: unknown): Tier | null {
  const s = String(x ?? '').trim();
  return (TIERS as string[]).includes(s) ? (s as Tier) : null;
}

const WORKOUT_LABELS: Record<string, string> = {
  weightLifting: 'Lift',
  running: 'Run',
  jogging: 'Jog',
  ruck: 'Ruck',
  swim: 'Swim',
  bike: 'Bike',
  stairMaster: 'Stairs',
  inclineWalk: 'Incline walk',
  rowing: 'Row',
  elliptical: 'Elliptical',
  hiit: 'HIIT',
  boxing: 'Boxing',
  yoga: 'Yoga',
  stretching: 'Stretch',
  meditation: 'Meditation',
  pilates: 'Pilates',
  taiChi: 'Tai chi',
  tennis: 'Tennis',
  volleyball: 'Volleyball',
  manualLabor: 'Manual labor',
  walking: 'Walk',
  other: 'Activity',
};
export function prettyWorkout(type: unknown): string {
  const s = String(type ?? '').trim();
  return WORKOUT_LABELS[s] ?? (s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Workout');
}

function logTsMs(l: GroupLog): number | null {
  const ts: any = l.ts;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts && typeof ts.seconds === 'number') return ts.seconds * 1000;
  return null;
}

function fmtLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * ISO week of a YYYY-MM-DD log date, judged in the scoring timezone. Must go
 * through the DATE STRING: the walkers step local midnights, and local
 * midnight Monday east of New York is still Sunday evening there, so reading
 * the week off the Date put every Monday in the previous week.
 */
function weekIdOfYmd(ymd: string): string {
  return isoWeekIdInTz(zonedNoonUtcFromYmd(ymd, DEFAULT_TZ), DEFAULT_TZ);
}

/** The current user's Calories/Workout/Weight checklist for today. */
export function buildTodayChecklist(params: {
  logs: GroupLog[];
  myUid: string;
  today: string;
  dailyCalorieGoal?: number | null;
  /** Viewer's display-units preference (weight is always stored in lb). */
  units?: Units;
  /** Types the member doesn't track; dropped unless logged today anyway. */
  hidden?: ChecklistType[];
}): TodayChecklist {
  const mine = params.logs.filter((l) => l.uid === params.myUid && l.date === params.today);

  const entryValueLine = (type: ChecklistType, l: GroupLog): string => {
    const p = l.payload as any;
    if (type === 'calories') {
      const meal = String(p?.meal ?? '').trim();
      const mealLabel = meal && meal !== 'all' ? ` · ${meal.charAt(0).toUpperCase()}${meal.slice(1)}` : '';
      return `${(Number(p?.calories) || 0).toLocaleString()} kcal${mealLabel}`;
    }
    if (type === 'workout') return `${prettyWorkout(p?.workoutType)} · ${formatMinutesHM(Number(p?.durationMinutes) || 0)}`;
    return formatWeightForUnits(Number(p?.weight), params.units);
  };

  const build = (type: ChecklistType, title: string): ChecklistItem => {
    const ofType = mine.filter((l) => l.type === type);
    const entries: TodayLogEntry[] = ofType
      .map((l) => ({ logId: l.id, type, date: l.date, loggedAtMs: logTsMs(l), valueLine: entryValueLine(type, l), payload: l.payload, fpDelta: typeof (l as any).fpDelta === 'number' ? (l as any).fpDelta : null, groupId: (l as any).groupId }))
      .sort((a, b) => (b.loggedAtMs ?? 0) - (a.loggedAtMs ?? 0));
    if (ofType.length === 0) return { type, title, logged: false, loggedAtMs: null, valueLine: 'Still open', entries: [] };

    const loggedAtMs = ofType.reduce<number | null>((max, l) => {
      const ms = logTsMs(l);
      return ms != null && (max == null || ms > max) ? ms : max;
    }, null);

    let valueLine = '';
    if (type === 'calories') {
      const total = ofType.reduce((s, l) => s + (Number((l.payload as any)?.calories) || 0), 0);
      valueLine = params.dailyCalorieGoal
        ? `${total.toLocaleString()} / ${params.dailyCalorieGoal.toLocaleString()} kcal`
        : `${total.toLocaleString()} kcal`;
    } else if (type === 'workout') {
      const mins = ofType.reduce((s, l) => s + (Number((l.payload as any)?.durationMinutes) || 0), 0);
      valueLine = `${prettyWorkout((ofType[0].payload as any)?.workoutType)} · ${formatMinutesHM(mins)}`;
    } else {
      const latest = ofType.reduce((a, b) => ((logTsMs(b) ?? 0) >= (logTsMs(a) ?? 0) ? b : a));
      valueLine = formatWeightForUnits(Number((latest.payload as any)?.weight), params.units);
    }
    return { type, title, logged: true, loggedAtMs, valueLine, entries };
  };

  const hidden = new Set(params.hidden ?? []);
  const items = [build('calories', 'Calories'), build('workout', 'Workout'), build('weight', 'Weight')]
    .filter((i) => i.logged || !hidden.has(i.type));
  return { items, doneCount: items.filter((i) => i.logged).length, total: items.length };
}

/** Continuous day-streak per uid, walking backward from `today`. */
export function computeStreakDays(
  logs: GroupLog[],
  allowedTypes: Set<LogType>,
  today: string,
  /** Per-uid shielded weeks (vacation/hibernation); those days are skipped, not broken on. */
  shieldedByUid?: Record<string, Set<string>>,
): Record<string, number> {
  const datesByUid: Record<string, Set<string>> = {};
  for (const l of logs) {
    if (!l?.uid || !l?.date || !allowedTypes.has(l.type)) continue;
    (datesByUid[l.uid] ??= new Set<string>()).add(l.date);
  }
  const out: Record<string, number> = {};
  const todayDate = new Date(`${today}T00:00:00`);
  if (Number.isNaN(todayDate.valueOf())) return out;
  for (const [uid, set] of Object.entries(datesByUid)) {
    let streak = 0;
    const cur = new Date(todayDate);
    const shielded = shieldedByUid?.[uid];
    let guard = 366;
    while (guard-- > 0) {
      if (set.has(fmtLocal(cur))) {
        streak += 1;
      } else if (guard === 365) {
        // Today, not logged yet: the day isn't over, so it can't break anything.
      } else if (!(shielded && shielded.has(weekIdOfYmd(fmtLocal(cur))))) {
        break; // an unlogged day outside a shield ends the chain
      }
      cur.setDate(cur.getDate() - 1);
    }
    out[uid] = streak;
  }
  return out;
}

/**
 * Pace-aware streak (days): a day COUNTS toward the streak only when the user
 * actually logged something relevant that day. A day with no log doesn't break
 * the streak as long as that day's weekly goal was still REACHABLE
 * (`satisfiedThroughDay + daysLeftInWeek >= target`) — it just doesn't add to
 * it. So skipping a mid-week day is fine (5 workouts/week, no workout Tuesday =
 * streak preserved), but zero activity never MANUFACTURES a streak: a user who
 * hasn't logged at all is 0, and a week that closes under target breaks the
 * chain (its Sunday fails the reachability test). Weeks are Mon–Sun. Falls back
 * to the plain consecutive-logged-day streak when no weekly targets are set.
 *
 * streakRule 'workout' → only workout logs/goal matter.
 * streakRule 'any'     → any tracked category's log counts a day, and the day
 *                        survives if ANY tracked goal is still on pace.
 */
/** A self-reported streak mirror older than this is ignored (owner hasn't opened the app). */
export const STREAK_MIRROR_FRESH_MS = 48 * 60 * 60 * 1000;

/**
 * max(window, fresh mirror): the windowed group feed can only UNDERCOUNT a
 * streak (missing old logs), never overcount, so preferring a larger fresh
 * mirror is always safe. Written by services/streakMirror.ts.
 */
export function bestStreak(windowStreak: number, mirror?: number | null, mirrorUpdatedAtMs?: number | null): number {
  if (
    typeof mirror === 'number' &&
    mirror > windowStreak &&
    typeof mirrorUpdatedAtMs === 'number' &&
    Date.now() - mirrorUpdatedAtMs < STREAK_MIRROR_FRESH_MS
  ) {
    return Math.round(mirror);
  }
  return windowStreak;
}

export function computeGoalStreak(params: GoalStreakParams): number {
  return computeGoalStreakDetail(params).streak;
}

type GoalStreakParams = {
  logs: GroupLog[];
  uid: string;
  today: string;
  streakRule: 'workout' | 'any';
  targets: { workout: number; calories: number; weight: number };
  /** Weeks where an unlogged day must not break the chain (vacation/hibernation). */
  shieldedWeeks?: Set<string>;
  /** First date the logs cover (YYYY-MM-DD). A chain still alive past it was cut off by the read. */
  windowStart?: string;
  /** Stop the walk on reaching this date (not counted). Used to count the days after a stale mirror. */
  floor?: string;
  /** The owner's goal history. Past weeks count against the goals set then. */
  goalLog?: GoalLogEntry[] | null;
};

/** Weekly goals in force from ISO week `from` on. The first entry uses from '0' (all earlier weeks). */
export type GoalLogEntry = { from: string; w: number; c: number; g: number };

/**
 * The goal history brought up to date with the goals in force now. A change
 * takes effect from the CURRENT week; earlier weeks keep the goals they had.
 * (Before this, the walk judged every past week by today's goals: raising a
 * goal by one cut Ryan's streak 17 -> 8, lowering one took Cait 2 -> 20.)
 * History starts the day this shipped: the first entry holds the goals of
 * that day for all earlier weeks.
 */
export function nextGoalLog(
  log: GoalLogEntry[] | null | undefined,
  targets: { workout: number; calories: number; weight: number },
  currentWeek: string,
): GoalLogEntry[] {
  const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
  const cur = { w: n(targets.workout), c: n(targets.calories), g: n(targets.weight) };
  const clean = (Array.isArray(log) ? log : [])
    .filter((e) => e && typeof e.from === 'string')
    .map((e) => ({ from: e.from, w: n(e.w), c: n(e.c), g: n(e.g) }));
  if (!clean.length) return [{ from: '0', ...cur }];
  const last = clean[clean.length - 1]!;
  if (last.w === cur.w && last.c === cur.c && last.g === cur.g) return clean;
  return [...clean.filter((e) => e.from < currentWeek), { from: currentWeek, ...cur }].slice(-80);
}

/**
 * computeGoalStreak plus `hitEdge`: true when the chain was still alive at
 * windowStart, so older logs could make it longer. The caller widens the read.
 * (Prod 2026-11-12: Jake's chain ran back to 7/5, the 120-day read started
 * 7/15, and the streak slid 111 -> 110 as the window moved.)
 */
export function computeGoalStreakDetail(params: GoalStreakParams): { streak: number; hitEdge: boolean } {
  const { streak, stoppedAt } = goalStreakWalk(params);
  // Within a week of the edge counts too: that week's pace check is missing
  // the logs from before the window, so a "break" there may not be real.
  let edge = params.windowStart;
  if (edge) {
    const d = new Date(`${edge}T00:00:00`);
    d.setDate(d.getDate() + 7);
    edge = fmtLocal(d);
  }
  const hitEdge = !!edge && streak > 0 && (stoppedAt == null || stoppedAt < edge);
  return { streak, hitEdge };
}

function goalStreakWalk(params: GoalStreakParams): { streak: number; stoppedAt: string | null; reachedFloor?: boolean } {
  const floor = params.floor;
  const { uid, today, streakRule, targets } = params;
  const shielded = params.shieldedWeeks ?? new Set<string>();
  const w = new Set<string>();
  const c = new Set<string>();
  const g = new Set<string>();
  const anyLog = new Set<string>();
  const anyTypes: Set<string> = streakRule === 'any' ? new Set(['calories', 'workout', 'weight', 'photo']) : new Set(['workout']);
  for (const l of params.logs) {
    if (l?.uid !== uid || !l?.date) continue;
    if (l.type === 'workout') w.add(l.date);
    else if (l.type === 'calories') c.add(l.date);
    else if (l.type === 'weight') g.add(l.date);
    if (anyTypes.has(l.type)) anyLog.add(l.date);
  }

  type Cat = { dates: Set<string>; target: number };
  const todayDate = new Date(`${today}T00:00:00`);
  if (Number.isNaN(todayDate.valueOf())) return { streak: 0, stoppedAt: null };

  // The tracked categories of a week, from the goals in force THAT week.
  // No goal history: today's goals for every week (the old behaviour).
  const goalLog = params.goalLog?.length ? nextGoalLog(params.goalLog, targets, weekIdOfYmd(today)) : null;
  const catsByWeek = new Map<string, Cat[]>();
  const catsFor = (weekId: string): Cat[] => {
    let cats = catsByWeek.get(weekId);
    if (cats) return cats;
    let t = { w: targets.workout, c: targets.calories, g: targets.weight };
    if (goalLog) for (const e of goalLog) if (e.from <= weekId) t = e;
    cats = [];
    if (t.w > 0) cats.push({ dates: w, target: Math.round(t.w) });
    if (streakRule === 'any') {
      if (t.c > 0) cats.push({ dates: c, target: Math.round(t.c) });
      if (t.g > 0) cats.push({ dates: g, target: Math.round(t.g) });
    }
    catsByWeek.set(weekId, cats);
    return cats;
  };

  const mondayOf = (dt: Date) => {
    const m = new Date(dt);
    const day = (dt.getDay() + 6) % 7; // Mon=0
    m.setDate(dt.getDate() - day);
    m.setHours(0, 0, 0, 0);
    return m;
  };

  let streak = 0;
  const cur = new Date(todayDate);
  let guard = 1600;
  while (guard-- > 0) {
    const dstr = fmtLocal(cur);
    if (floor && dstr <= floor) return { streak, stoppedAt: null, reachedFloor: true };
    const weekId = weekIdOfYmd(dstr);
    const cats = catsFor(weekId);

    // An active day: logged in a category tracked that week. A week with no
    // goals at all falls back to "any log counts, every day must be logged".
    if (cats.length ? cats.some((cat) => cat.dates.has(dstr)) : anyLog.has(dstr)) {
      // Actually logged that day → counts.
      streak += 1;
      cur.setDate(cur.getDate() - 1);
      continue;
    }

    // A shielded week (vacation/hibernation): the day is simply skipped. The
    // server holds the WEEK streak through these; the day streak must too.
    // Same for TODAY when nothing is logged yet: the day isn't over. Without
    // this a 7-day target read 0 every morning until the first log (prod
    // 2026-09-14: Regmong, 53 -> 0 on his first day back).
    if (dstr === today || shielded.has(weekId) || isHolidayRestDay(dstr)) {
      cur.setDate(cur.getDate() - 1);
      continue;
    }
    if (!cats.length) return { streak, stoppedAt: dstr };

    // No log that day: the streak survives (without counting) only if the
    // weekly goal was still reachable as of that day.
    const mon = mondayOf(cur);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    const daysLeftAfter = Math.max(0, Math.round((sun.getTime() - cur.getTime()) / 86400000));
    const monStr = fmtLocal(mon);
    const onPace = (cat: Cat) => {
      let done = 0;
      for (const d of cat.dates) if (d >= monStr && d <= dstr) done += 1;
      return done + daysLeftAfter >= cat.target;
    };
    const good = streakRule === 'any' ? cats.some(onPace) : cats.every(onPace);
    if (!good) return { streak, stoppedAt: dstr };
    cur.setDate(cur.getDate() - 1);
  }
  return { streak, stoppedAt: null };
}

/**
 * The streak every screen should DISPLAY for a member: the pace-aware streak
 * over whatever feed the screen holds, scored against the member's own weekly
 * goals and shielded weeks, then blended with their fresh self-reported mirror
 * (bestStreak) so a short feed can't truncate it. One helper so the Today
 * rail, Leaderboard, Groups card and member sheets can't drift apart again.
 */
export function memberStreakDays(params: {
  logs: GroupLog[];
  uid: string;
  today: string;
  streakRule: 'workout' | 'any';
  pub: PublicUser | null | undefined;
}): number {
  const p = params.pub;
  return displayStreak({
    logs: params.logs,
    uid: params.uid,
    today: params.today,
    streakRule: params.streakRule,
    targets: {
      workout: Number(p?.workoutsPerWeek ?? 0),
      calories: Number(p?.logCaloriesDaysPerWeek ?? 0),
      weight: Number(p?.logWeightDaysPerWeek ?? 0),
    },
    shieldedWeeks: shieldedWeekIds(p as any),
    goalLog: p?.goalLog,
    mirror: p?.streakDaysPublic,
    mirrorUpdatedAtMs: p?.streakDaysUpdatedAtMs,
  });
}

/**
 * The streak to show from a SHORT feed (most screens hold 14 days) plus the
 * owner's mirror. Largest of:
 *   - the feed's own count (can only undercount);
 *   - a fresh mirror (bestStreak);
 *   - an OLD mirror plus the logged days since it, when the feed proves the
 *     chain has not broken since the mirror's date. Without this, anyone who
 *     stayed out of the app for two days (a vacation week, or logs arriving by
 *     health sync) showed teammates the feed count: 14 for a 120-day streak.
 *     Missing logs can only make the walk stop EARLIER, so "reached the
 *     mirror's date" is proof, never a guess.
 */
export function displayStreak(
  params: GoalStreakParams & { mirror?: number | null; mirrorUpdatedAtMs?: number | null },
): number {
  const { mirror, mirrorUpdatedAtMs, ...walk } = params;
  const windowStreak = goalStreakWalk(walk).streak;
  let out = bestStreak(windowStreak, mirror, mirrorUpdatedAtMs);
  if (typeof mirror === 'number' && mirror > 0 && typeof mirrorUpdatedAtMs === 'number' && mirrorUpdatedAtMs > 0) {
    const mirrorDay = yyyyMmDdInTz(new Date(mirrorUpdatedAtMs), DEFAULT_TZ);
    if (mirrorDay <= params.today) {
      const since = goalStreakWalk({ ...walk, floor: mirrorDay });
      if (since.reachedFloor) out = Math.max(out, Math.round(mirror) + since.streak);
    }
  }
  return out;
}

/** Team Today rail: per-visible-member logged status, streak leader, and at-risk. */
export function buildTeamToday(params: {
  memberUids: string[];
  publicUsers: Record<string, PublicUser>;
  canSee: Set<string>;
  myUid: string;
  logs: GroupLog[];
  today: string;
  streakRule: 'workout' | 'any';
  /** True once past the local at-risk cutoff (6 PM). */
  pastCutoff: boolean;
  /** Current ISO week — hibernating members drop out of the rail entirely. */
  currentWeekId?: string;
}): TeamToday {
  // A member who's away for weeks isn't "not logged today", they're absent.
  // Counting them would drag "6/8 logged" down every day of their trip and
  // quietly make the whole group look worse for someone else's deployment.
  const allowed = params.memberUids
    .filter((u) => u === params.myUid || params.canSee.has(u))
    .filter((u) => !(params.currentWeekId && isHibernating(params.publicUsers[u] as any, params.currentWeekId)));
  const allowedTypes: Set<LogType> =
    params.streakRule === 'any' ? new Set<LogType>(['calories', 'workout', 'weight', 'photo']) : new Set<LogType>(['workout']);

  const loggedTodayByUid = new Set<string>();
  for (const l of params.logs) {
    if (l.date === params.today && allowedTypes.has(l.type)) loggedTodayByUid.add(l.uid);
  }

  // Pace-aware streak per member, scored against each member's own weekly goals.
  // The windowed feed TRUNCATES streaks longer than its lookback (~2 weeks at
  // current group volume), so blend in each member's self-reported mirror —
  // max() is safe because the window can only ever undercount (streakMirror.ts).
  const streaks: Record<string, number> = {};
  for (const uid of allowed) {
    streaks[uid] = memberStreakDays({
      logs: params.logs,
      uid,
      today: params.today,
      streakRule: params.streakRule,
      pub: params.publicUsers[uid],
    });
  }
  let leaderUid: string | null = null;
  let leaderStreak = 0;
  for (const uid of allowed) {
    const s = streaks[uid] ?? 0;
    if (s > leaderStreak) {
      leaderStreak = s;
      leaderUid = uid;
    }
  }

  const members: TeamMemberToday[] = allowed.map((uid) => {
    const p = params.publicUsers[uid];
    const logged = loggedTodayByUid.has(uid);
    const streakDays = streaks[uid] ?? 0;
    const streakLeader = uid === leaderUid && leaderStreak > 0;
    const atRisk = !logged && params.pastCutoff;
    const valueLine = streakDays > 0 ? `${streakDays} ${streakDays === 1 ? 'day' : 'days'}` : atRisk ? 'at risk' : '';
    return {
      uid,
      name: friendlyNameFromDisplayName(p?.displayName ?? null, uid),
      photoURL: p?.photoURL ?? null,
      status: logged ? 'logged' : 'notLogged',
      streakLeader,
      atRisk,
      streakDays,
      valueLine,
    };
  });

  members.sort((a, b) => {
    if (a.uid === params.myUid) return -1;
    if (b.uid === params.myUid) return 1;
    if (a.status !== b.status) return a.status === 'logged' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return { members, loggedCount: members.filter((m) => m.status === 'logged').length, total: members.length };
}

/** Top-N leaderboard preview by global MMR, visible members only. */
export function buildLeaderboardPreview(params: {
  memberUids: string[];
  publicUsers: Record<string, PublicUser>;
  canSee: Set<string>;
  myUid: string;
  limit?: number;
  /**
   * Current-week FP earned per uid (weeklyPublic deltas). When provided the
   * preview ranks by THIS WEEK's race — a flow everyone re-enters at 0 each
   * Monday — instead of the all-time ladder, which buries late joiners under
   * tenure. Members without a scored doc yet count as 0, not hidden.
   */
  weekDeltas?: Record<string, number>;
}): LeaderboardPreviewRow[] {
  const weekly = params.weekDeltas != null;
  const allowed = params.memberUids.filter((u) => u === params.myUid || params.canSee.has(u));
  const rows = allowed
    .filter((uid) => params.publicUsers[uid])
    .map((uid) => {
      const p = params.publicUsers[uid];
      return {
        uid,
        name: friendlyNameFromDisplayName(p?.displayName ?? null, uid),
        tier: asTier(p?.rankTierPublic),
        division: (typeof p?.rankDivisionPublic === 'number' ? p.rankDivisionPublic : null) as Division | null,
        mmr: typeof p?.mmrPublic === 'number' ? p.mmrPublic : null,
        weekDelta: weekly ? Math.round(params.weekDeltas![uid] ?? 0) : null,
        isMe: uid === params.myUid,
      };
    });
  // Standard competition ranking (1224): equal score shares a rank, computed
  // against the full field so a tie at the visible edge (e.g. #3) is still
  // correct even though its tied partner may fall just outside the slice.
  const keyOf = (r: { mmr: number | null; weekDelta: number | null }) => (weekly ? (r.weekDelta ?? 0) : (r.mmr ?? -1));
  rows.sort((a, b) => keyOf(b) - keyOf(a) || a.name.localeCompare(b.name));
  const ranks: number[] = rows.map((r, i) => (i > 0 && keyOf(r) === keyOf(rows[i - 1]) ? -1 : i + 1));
  for (let i = 0; i < ranks.length; i += 1) if (ranks[i] === -1) ranks[i] = ranks[i - 1]!;
  return rows.slice(0, params.limit ?? 3).map((r, i) => ({
    rank: ranks[i]!,
    isTied: (i > 0 && ranks[i] === ranks[i - 1]) || (i < ranks.length - 1 && ranks[i] === ranks[i + 1]),
    ...r,
  }));
}

/** One dot in the streak celebration's week row. */
export type StreakDayState = 'logged' | 'rest' | 'missed' | 'today' | 'ahead';

/**
 * Mon..Sun of the current week for the streak celebration.
 *
 *  logged  you logged in a tracked category
 *  rest    no log, and the streak survived it: the weekly target was still
 *          reachable that day, or the week is shielded. This is the state
 *          other streak apps don't have, and the one people need to SEE:
 *          a day off is part of the plan here, not a broken chain.
 *  missed  no log and the target was out of reach
 *  today   today, nothing logged yet
 *  ahead   still to come
 *
 * Same reachability rule as computeGoalStreak, so the row can never disagree
 * with the number above it.
 */
export function streakWeekStates(params: {
  logs: GroupLog[];
  uid: string;
  today: string;
  streakRule: 'workout' | 'any';
  targets: { workout: number; calories: number; weight: number };
  shieldedWeeks?: Set<string>;
}): Array<{ date: string; label: string; state: StreakDayState }> {
  const { uid, today, streakRule, targets } = params;
  const shielded = params.shieldedWeeks ?? new Set<string>();
  const by: Record<string, Set<string>> = { workout: new Set(), calories: new Set(), weight: new Set(), any: new Set() };
  const anyTypes = streakRule === 'any' ? ['calories', 'workout', 'weight', 'photo'] : ['workout'];
  for (const l of params.logs) {
    if (l?.uid !== uid || !l?.date) continue;
    if (by[l.type]) by[l.type]!.add(l.date);
    if (anyTypes.includes(l.type)) by.any!.add(l.date);
  }
  const cats: Array<{ dates: Set<string>; target: number }> = [];
  if (targets.workout > 0) cats.push({ dates: by.workout!, target: Math.round(targets.workout) });
  if (streakRule === 'any') {
    if (targets.calories > 0) cats.push({ dates: by.calories!, target: Math.round(targets.calories) });
    if (targets.weight > 0) cats.push({ dates: by.weight!, target: Math.round(targets.weight) });
  }
  const counted = new Set<string>();
  if (cats.length) for (const c of cats) for (const d of c.dates) counted.add(d);
  else for (const d of by.any!) counted.add(d);

  const t = new Date(`${today}T12:00:00`);
  const mon = new Date(t);
  mon.setDate(t.getDate() - ((t.getDay() + 6) % 7));
  const monStr = fmtLocal(mon);
  const isShielded = shielded.has(weekIdOfYmd(today));
  const LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return LABELS.map((label, i) => {
    const d = new Date(mon);
    d.setDate(mon.getDate() + i);
    const date = fmtLocal(d);
    if (counted.has(date)) return { date, label, state: 'logged' as const };
    if (date > today) return { date, label, state: 'ahead' as const };
    if (date === today) return { date, label, state: 'today' as const };
    if (isShielded || isHolidayRestDay(date)) return { date, label, state: 'rest' as const };
    if (!cats.length) return { date, label, state: 'missed' as const }; // legacy rule: every day counts
    const left = 6 - i;
    const onPace = (c: { dates: Set<string>; target: number }) => {
      let done = 0;
      for (const x of c.dates) if (x >= monStr && x <= date) done += 1;
      return done + left >= c.target;
    };
    const ok = streakRule === 'any' ? cats.some(onPace) : cats.every(onPace);
    return { date, label, state: ok ? ('rest' as const) : ('missed' as const) };
  });
}

/** Streak lengths that get the big moment. */
export const STREAK_MILESTONES = [7, 14, 30, 50, 100, 150, 200, 365] as const;

/**
 * The next milestone above `streak`, and how full the ring is (0..1).
 *
 * Progress is streak / next, NOT the distance along the current leg. The
 * screen says "28 to 100", so at day 72 the ring has to read 72% full; the
 * leg version showed 44% (22 of the 50 days since the last milestone) and
 * looked broken. It also means passing a milestone never empties the ring:
 * day 101 reads 101/150, two thirds, and climbs from there.
 */
export function nextStreakMilestone(streak: number): { next: number; prev: number; progress: number } {
  const next = STREAK_MILESTONES.find((m) => m > streak) ?? Math.ceil((streak + 1) / 100) * 100;
  const prev = [...STREAK_MILESTONES].reverse().find((m) => m <= streak) ?? 0;
  return { next, prev, progress: Math.max(0, Math.min(1, streak / next)) };
}

/** Highest milestone at or below `streak` (0 when none). */
export function highestMilestoneAtOrBelow(streak: number): number {
  return [...STREAK_MILESTONES].reverse().find((m) => m <= streak) ?? 0;
}

/**
 * Which milestone (if any) to celebrate now. `seen` is the highest one this
 * streak has already celebrated. Uses >= rather than ==: a member whose logs
 * arrive by health sync may not open the app on the exact day, and the 30
 * they earned shouldn't vanish because they opened on day 31.
 */
export function milestoneToCelebrate(streak: number, seen: number): number | null {
  const m = highestMilestoneAtOrBelow(streak);
  // Only FRESH milestones. A wrongly computed streak of 1 (since fixed) reset
  // `seen`, and the next correct read of 89 announced "50-day streak" to the
  // whole group, five weeks late. A week of slack still covers not opening
  // the app on the day itself.
  if (streak - m >= MILESTONE_GRACE_DAYS) return null;
  return m > seen ? m : null;
}

/** How long after reaching a milestone it can still be celebrated. Mirrored in functions/streak-milestone.js. */
export const MILESTONE_GRACE_DAYS = 7;

const MILESTONE_COPY: Record<number, { title: string; line: string }> = {
  7: { title: 'One week.', line: 'Most people quit before this.' },
  14: { title: 'Two weeks.', line: 'The hard part is behind you. Keep the chain.' },
  30: { title: '30 days.', line: 'This is a habit now.' },
  50: { title: '50 days.', line: 'You stopped needing motivation a while ago.' },
  100: { title: '100 days.', line: 'Almost nobody gets here.' },
  150: { title: '150 days.', line: 'Five months of showing up.' },
  200: { title: '200 days.', line: 'This is who you are now.' },
  365: { title: 'One year.', line: 'Every week of it. Nobody left behind, least of all you.' },
};

export function streakMilestoneCopy(m: number): { title: string; line: string } {
  return MILESTONE_COPY[m] ?? { title: `${m} days.`, line: 'Still going.' };
}
