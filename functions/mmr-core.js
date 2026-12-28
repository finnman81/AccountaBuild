/**
 * MMR core math — SERVER copy, ported near-verbatim from the client TS modules
 * (src/mmr/constants.ts, difficulty.ts, scoring.ts, ranks.ts, progression.ts,
 * adherence.ts, time.ts). Keep the two in lockstep: testing/unit/mmr_parity.test.ts
 * runs BOTH implementations over shared fixtures and fails on any divergence.
 */
const { formatInTimeZone, fromZonedTime } = require('date-fns-tz');
const { addDays } = require('date-fns');

// ---- constants.ts ----
const RULES_VERSION = 'v1';
const K = 100;
const wA = 0.7;
const wO = 0.3;
const STARTING_MMR = 1800;

function clamp(min, max, x) {
  return Math.max(min, Math.min(max, x));
}

function streakMultiplier(streakWeeks) {
  if (streakWeeks >= 12) return 1.45;
  if (streakWeeks >= 8) return 1.3;
  if (streakWeeks >= 4) return 1.15;
  if (streakWeeks >= 2) return 1.05;
  return 1.0;
}

function missedWeekPenalty(mmr) {
  return Math.max(30, 0.015 * mmr);
}

function partialWeekPenalty(mmr) {
  return Math.max(15, 0.0075 * mmr);
}

// ---- difficulty.ts ----
function D_workouts(target) {
  const table = { 1: 0.7, 2: 0.85, 3: 1.0, 4: 1.18, 5: 1.4, 6: 1.7, 7: 1.85 };
  return table[Math.round(target)] ?? 1.0;
}

function D_minutes(targetMinutes) {
  const base = Math.pow(targetMinutes / 150, 0.55);
  return clamp(0.75, 2.0, base);
}

function D_calDays(targetDays) {
  const table = { 1: 0.75, 2: 0.82, 3: 0.9, 4: 0.98, 5: 1.08, 6: 1.22, 7: 1.4 };
  return table[Math.round(targetDays)] ?? 1.0;
}

// Weight-v2 gate — see src/mmr/difficulty.ts for rationale.
const WEIGHT_V2_FROM_WEEK = '2026-W31';
function weightV2ActiveForWeek(weekId) {
  return typeof weekId === 'string' && weekId >= WEIGHT_V2_FROM_WEEK;
}
// Weight-v3 gate — phase difficulty follows the week's BEST weigh-in so a late
// swing can't claw back banked FP. See src/mmr/difficulty.ts for rationale.
const WEIGHT_V3_FROM_WEEK = '2026-W31';
function weightV3ActiveForWeek(weekId) {
  return typeof weekId === 'string' && weekId >= WEIGHT_V3_FROM_WEEK;
}
// Sanity bound only, NOT a balance lever — see src/mmr/difficulty.ts. 100 was
// binding for every goal over ~8 lb, flattening a 31 lb cut and a 13 lb one to
// the same payout; 500 only catches fat-fingered goal input.
const WEIGHT_BONUS_CAP = 500;
const WEIGHT_BONUS_PER_LB = 10;

// Progress checkpoints: pay the pot across the journey, not all at the finish.
// Back-loaded; the 10% rung exists for LONG goals (and matches the clinical
// 5-10% "first meaningful loss" threshold).
const WEIGHT_CHECKPOINTS = [
  { at: 0.10, share: 0.10 },
  { at: 0.25, share: 0.15 },
  { at: 0.50, share: 0.15 },
  { at: 0.75, share: 0.20 },
  { at: 1.00, share: 0.40 },
];
// Cumulative rounding so the rungs sum EXACTLY to the pot (independent
// rounding inflated 450 -> 451). See src/mmr/difficulty.ts.
function checkpointLadder(pot) {
  let cum = 0;
  let prevRounded = 0;
  return WEIGHT_CHECKPOINTS.map((c) => {
    cum += c.share;
    const rounded = Math.round(pot * cum);
    const fp = rounded - prevRounded;
    prevRounded = rounded;
    return { at: c.at, fp };
  });
}
function checkpointAward(pot, at) {
  const hit = checkpointLadder(pot).find((r) => Math.abs(r.at - at) < 1e-6);
  return hit ? hit.fp : 0;
}
// `progress` MUST come from the best weekly AVERAGE, never a single weigh-in.
function checkpointsReached(progress) {
  const p = clamp(0, 1, progress);
  return WEIGHT_CHECKPOINTS.filter((c) => p >= c.at).map((c) => c.at);
}
// One-time goal-completion bonus. Pre-v3: min(100, 300*D_base), which always
// hit the cap because D_base barely moves with goal size — every completed
// goal paid 100 FP, farmable once the app prompts "set a new goal". v3 scales
// with the pounds actually committed. See src/mmr/difficulty.ts.
function weightCompletionBonus({ lbs, D_base, v3, uncapped }) {
  if (!v3) return Math.min(100, 300 * D_base);
  // The 100 cap survives until checkpoints activate, so W31 is not restated.
  const cap = uncapped ? WEIGHT_BONUS_CAP : 100;
  return clamp(0, cap, WEIGHT_BONUS_PER_LB * Math.max(0, lbs) * D_base);
}

// Checkpoints + raised cap activate together; SEPARATE from the v3 gate because
// v3 already shipped in W31. See src/mmr/difficulty.ts.
const WEIGHT_CHECKPOINTS_FROM_WEEK = '2026-W32';
function checkpointsActiveForWeek(weekId) {
  return typeof weekId === 'string' && weekId >= WEIGHT_CHECKPOINTS_FROM_WEEK;
}

/**
 * The workouts goal counts DISTINCT DAYS TRAINED, not sessions.
 *
 * It was the only goal counting sessions: calorieDays and the weigh-in cadence
 * both count days, which is why workouts was the only one that fragmented. A
 * source splitting one evening into three samples produced "11 of 6" (reported
 * 2026-08-31); ~9% of the group's logs were segments of an activity already
 * counted. Counting days dissolves that instead of patching it with dedup
 * heuristics, and matches what "6 a week" means out loud.
 *
 * Stricter: across W32-W35, 7 of 32 member-weeks would flip from met to missed.
 * Gated so closed weeks keep the math they were scored under, forever.
 */
// TIER TAPER (from W40, the first week of Q4 2026): the higher your rank, the
// less of the week's score converts to FP. Without it a locked-in member
// went Silver -> Challenger in about seven months and the ladder was over
// (simulated on BPM's real W27-W37 history, 2026-09-17). Chosen over
// stretching the bands: the top stays reachable in about a year of good
// (not perfect) work. Penalties and bonuses are NOT tapered. Closed weeks
// keep their old math. Mirrored in src/mmr/adherence.ts.
const TIER_TAPER_FROM_WEEK = '2026-W40';
const TIER_GAIN_FACTOR = { Platinum: 0.6, Diamond: 0.4, Master: 0.3, Challenger: 0.3 };
function tierGainFactor(tier, weekId) {
  if (!(typeof weekId === 'string' && weekId >= TIER_TAPER_FROM_WEEK)) return 1;
  return TIER_GAIN_FACTOR[tier] ?? 1;
}

// First-week grace: a member's first scored week (and every week before they
// first log) can't cost FP. Signing up on a Friday used to mean a missed-week
// penalty at Sunday's close. Gains still count. Mirrored in src/mmr/adherence.ts.
const FIRST_WEEK_GRACE_FROM_WEEK = '2026-W41';
function firstWeekGrace(weekId, firstWeekId) {
  if (!(typeof weekId === 'string' && weekId >= FIRST_WEEK_GRACE_FROM_WEEK)) return false;
  return firstWeekId == null || weekId <= firstWeekId;
}

// Goals picked in the January 4 flow count for that same week, although the
// week already took its snapshot at midnight. Taken ONCE: the run that takes
// them stamps the week (`newYearGoals`), so a target lowered later in the week
// waits for next Monday like any other.
const NEW_YEAR_GOALS_WEEK = '2027-W01';
function newYearLiveGoals(weekId, isCurrentWeek, user, weekly) {
  return (
    isCurrentWeek === true &&
    weekId === NEW_YEAR_GOALS_WEEK &&
    user?.newYearGoalsWeek === NEW_YEAR_GOALS_WEEK &&
    weekly?.newYearGoals !== true
  );
}

const WORKOUT_DAYS_FROM_WEEK = '2026-W37';
function workoutDaysActiveForWeek(weekId) {
  return typeof weekId === 'string' && weekId >= WORKOUT_DAYS_FROM_WEEK;
}

/**
 * LONG WORKOUTS (from 2027-W01, the first week of Q1 2027). The workouts goal
 * counts days, so a 15 minute walk and a 90 minute lift paid the same. A day's
 * LONGEST single workout now adds to what that day pays: 45+ min 15%, 75+ min
 * 30%. Only ever adds: short days pay what they always did, and nothing here
 * touches adherence, so completed weeks, streaks and penalties are unchanged.
 *
 * Longest, not the day's total: a third of trained days hold several workouts,
 * and three dog walks are not a long workout. It also can't be inflated by a
 * duplicate from a second source. At most `target` days count, as with the
 * goal itself. Mirrored in src/mmr/adherence.ts.
 */
const LONG_WORKOUT_FROM_WEEK = '2027-W01';
function longWorkoutActiveForWeek(weekId) {
  return typeof weekId === 'string' && weekId >= LONG_WORKOUT_FROM_WEEK;
}
function longWorkoutShare(minutes) {
  if (minutes >= 75) return 0.3;
  if (minutes >= 45) return 0.15;
  return 0;
}
/** Extra share of the full workouts goal, 0..0.3. One entry per trained day. */
function longWorkoutBoost(longestByDay, target) {
  const t = Math.max(1, Number(target) || 1);
  const best = longestByDay.map(longWorkoutShare).sort((a, b) => b - a).slice(0, Math.round(t));
  return best.reduce((a, b) => a + b, 0) / t;
}
/**
 * The same bonus for the week's TOTAL time, so many shorter workouts count
 * too. Par is an hour per goal day: 4 days = 4 hours pays 15%, 5 hours (a
 * quarter over, like 75 minutes a day) pays 30%. It pays on the days they did,
 * so one huge day can't earn a full week's bonus.
 *
 * Never added to longWorkoutBoost: the scorer takes whichever is higher, so
 * 30% stays the most a week can gain.
 */
function weekTimeBoost(minutes, daysDone, target) {
  const t = Math.max(1, Number(target) || 1);
  const par = minutes / (t * 60);
  const share = par >= 1.25 ? 0.3 : par >= 1 ? 0.15 : 0;
  return share * Math.min(1, daysDone / t);
}

function D_weightLoss({ W0, Wg, Wt, Tweeks: TweeksIn, hIn, bmiBase, WtPhase }) {
  const L = W0 - Wg;
  const Tweeks = Math.max(4, TweeksIn);
  // `!= null` guard is load-bearing: Number(null) is 0, not NaN (see difficulty.ts).
  const WtForPhase = WtPhase != null && Number.isFinite(Number(WtPhase)) ? Math.min(Number(WtPhase), Wt) : Wt;
  const p = clamp(0, 1, (W0 - WtForPhase) / (L || 1));
  const h = Number(hIn);
  const useBmi = bmiBase === true && Number.isFinite(h) && h > 0;
  const D_base = useBmi
    ? 1 + 0.9 * clamp(0, 1, L / Math.max(W0 - (22 * h * h) / 703, L, 1))
    : 1 + 0.9 * Math.pow(L / W0, 0.6);
  const D_phase = 1 + 1.0 * Math.pow(p, 3.0);
  const lossTargetRaw = L / Tweeks;
  const lossTarget = clamp(0.25, 2.5, lossTargetRaw);
  const D_timeline = clamp(0.9, 1.6, Math.pow(lossTarget / 1.0, 0.35));
  const D = D_base * D_phase * D_timeline;
  return { D, D_base, lossTarget, progress: p };
}

function D_weightGain({ W0, Wg, Wt, Tweeks: TweeksIn, WtPhase }) {
  const G = Wg - W0;
  const Tweeks = Math.max(4, TweeksIn);
  const WtForPhase = WtPhase != null && Number.isFinite(Number(WtPhase)) ? Math.max(Number(WtPhase), Wt) : Wt;
  const p = clamp(0, 1, (WtForPhase - W0) / (G || 1));
  const D_base = 1 + 0.7 * Math.pow(G / W0, 0.6);
  const D_phase = 1 + 0.7 * Math.pow(p, 2.5);
  const gainTargetRaw = G / Tweeks;
  const gainTarget = clamp(0.1, 1.5, gainTargetRaw);
  const D_timeline = clamp(0.9, 1.5, Math.pow(gainTarget / 0.5, 0.35));
  const D = D_base * D_phase * D_timeline;
  return { D, D_base, gainTarget, progress: p };
}

// ---- scoring.ts ----
function goalScore(D, A, O) {
  return K * D * (wA * A + wO * O);
}

function combineWeekScore(scores) {
  if (!scores.length) return 0;
  const maxScore = Math.max(...scores);
  const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  return 0.6 * maxScore + 0.4 * avgScore;
}

function coreCategoryCount(activeGoalIds) {
  const has = (ids) => activeGoalIds.some((id) => ids.includes(id));
  const workouts = has(['workouts', 'minutes']);
  const calories = has(['calorieDays']);
  const weight = has(['weightLoss', 'weightGain']);
  return (workouts ? 1 : 0) + (calories ? 1 : 0) + (weight ? 1 : 0);
}

function breadthFactor(coreCount) {
  const n = Math.max(0, Math.min(3, Math.round(coreCount)));
  const table = { 0: 0, 1: 0.8, 2: 0.92, 3: 1 };
  return table[n] ?? 1;
}

// ---- adherence.ts ----
// Two systems in one (2026-07-18): logging HABIT (any logged day = 0.5) +
// diet ADHERENCE (full 1.0 only in the band: cut/maintenance 75%-120% of
// budget; bulk >= budget). No budget: any logged day counts fully.
// Floor removed 2026-07-20 (punished sick/light days) — ceiling only.
const CAL_BAND_HIGH = 1.2;
const CAL_HABIT_CREDIT = 0.5;
// Activates at the start of this ISO week; earlier weeks keep legacy scoring
// so recomputes never restate closed weeks. Zero-padded ids compare safely.
const CAL_BAND_FROM_WEEK = '2026-W30';
function calorieBandActiveForWeek(weekId) {
  return typeof weekId === 'string' && weekId >= CAL_BAND_FROM_WEEK;
}
const LOW_CAL_THRESHOLD = 500;
const LOW_CAL_FLAG_DAYS = 5;
function countLowCalorieDays(totalsByDate) {
  return Object.values(totalsByDate).filter((t) => t > 0 && t < LOW_CAL_THRESHOLD).length;
}
function calorieDaysHitFromTotals(totalsByDate, dailyCalorieGoal, goalMode = null, useBand = true) {
  const hasBudget = dailyCalorieGoal != null && Number.isFinite(dailyCalorieGoal) && dailyCalorieGoal > 0;
  return Object.values(totalsByDate).reduce((sum, total) => {
    if (!(total > 0)) return sum;
    if (!hasBudget) return sum + 1;
    const budget = dailyCalorieGoal;
    if (!useBand) {
      if (goalMode === 'bulk' ? total < budget : total > budget) return sum;
      return sum + 1;
    }
    const full = goalMode === 'bulk'
      ? total >= budget
      : total <= CAL_BAND_HIGH * budget;
    return sum + (full ? 1 : CAL_HABIT_CREDIT);
  }, 0);
}

// ---- ranks.ts ----
const BANDS = [
  { tier: 'Iron', division: 4, min: 0, max: 249 },
  { tier: 'Iron', division: 3, min: 250, max: 499 },
  { tier: 'Iron', division: 2, min: 500, max: 749 },
  { tier: 'Iron', division: 1, min: 750, max: 999 },
  { tier: 'Bronze', division: 4, min: 1000, max: 1199 },
  { tier: 'Bronze', division: 3, min: 1200, max: 1399 },
  { tier: 'Bronze', division: 2, min: 1400, max: 1599 },
  { tier: 'Bronze', division: 1, min: 1600, max: 1799 },
  { tier: 'Silver', division: 4, min: 1800, max: 1999 },
  { tier: 'Silver', division: 3, min: 2000, max: 2199 },
  { tier: 'Silver', division: 2, min: 2200, max: 2399 },
  { tier: 'Silver', division: 1, min: 2400, max: 2599 },
  { tier: 'Gold', division: 4, min: 2600, max: 2799 },
  { tier: 'Gold', division: 3, min: 2800, max: 2999 },
  { tier: 'Gold', division: 2, min: 3000, max: 3249 },
  { tier: 'Gold', division: 1, min: 3250, max: 3499 },
  { tier: 'Platinum', division: 4, min: 3500, max: 3749 },
  { tier: 'Platinum', division: 3, min: 3750, max: 3999 },
  { tier: 'Platinum', division: 2, min: 4000, max: 4249 },
  { tier: 'Platinum', division: 1, min: 4250, max: 4499 },
  { tier: 'Diamond', division: 4, min: 4500, max: 4849 },
  { tier: 'Diamond', division: 3, min: 4850, max: 5199 },
  { tier: 'Diamond', division: 2, min: 5200, max: 5499 },
  { tier: 'Diamond', division: 1, min: 5500, max: 5799 },
  { tier: 'Master', min: 5800, max: 6999 },
  { tier: 'Challenger', min: 7000, max: 999999 },
];

function bandForMMR(mmr) {
  const x = Math.max(0, Math.round(mmr));
  return BANDS.find((b) => x >= b.min && x <= b.max) ?? BANDS[0];
}

function mpForMMR(mmr, band) {
  if (!band.division) return 0;
  const denom = Math.max(1, band.max - band.min);
  return clamp(0, 100, Math.round(100 * ((mmr - band.min) / denom)));
}

const DIV_DEMOTE_BUFFER = 40;
const TIER_DEMOTE_BUFFER = 120;

function bandIndex(b) {
  return BANDS.findIndex((x) => x.tier === b.tier && x.division === b.division && x.min === b.min && x.max === b.max);
}

function bandOrderIndex(b) {
  return bandIndex(b);
}

function isStrictlyHigher(a, b) {
  return bandIndex(a) > bandIndex(b);
}

function bandBelow(b) {
  const idx = bandIndex(b);
  if (idx <= 0) return null;
  return BANDS[idx - 1] ?? null;
}

function tierFloorBand(tier) {
  const divisionTier = BANDS.find((b) => b.tier === tier && b.division === 4);
  if (divisionTier) return divisionTier;
  return BANDS.find((b) => b.tier === tier && b.division == null) ?? bandForMMR(0);
}

function demotionThresholdForBand(oldBand) {
  const below = bandBelow(oldBand);
  const tierDemotion = below ? below.tier !== oldBand.tier : false;
  const buffer = tierDemotion ? TIER_DEMOTE_BUFFER : DIV_DEMOTE_BUFFER;
  return oldBand.min - buffer;
}

function applyRankWithDemotionRules({ oldBand, newMMR, tierShieldWeeksRemaining }) {
  const candidate = bandForMMR(newMMR);
  if (bandIndex(candidate) >= bandIndex(oldBand)) {
    return { band: candidate, mp: mpForMMR(newMMR, candidate) };
  }
  const tierDemotion = candidate.tier !== oldBand.tier;
  if (tierDemotion && tierShieldWeeksRemaining > 0) {
    const floored = tierFloorBand(oldBand.tier);
    return { band: floored, mp: mpForMMR(newMMR, floored) };
  }
  const threshold = demotionThresholdForBand(oldBand);
  if (newMMR > threshold) {
    return { band: oldBand, mp: mpForMMR(newMMR, oldBand) };
  }
  return { band: candidate, mp: mpForMMR(newMMR, candidate) };
}

// ---- progression.ts ----
function nextShieldWeeks({ shieldBefore, tierPromoted, completedWeek, consecutiveMissedWeeks }) {
  let shield = tierPromoted ? 2 : Math.max(0, shieldBefore);
  if (completedWeek && !tierPromoted && shield > 0) shield = shield - 1;
  if (consecutiveMissedWeeks >= 2) shield = 0;
  return shield;
}

const LOWER_TIERS = new Set(['Iron', 'Bronze', 'Silver', 'Gold']);
const LOWER_TIER_WEEK_BONUS = 50;

function lowerTierProgressBonus(tier, completedWeek) {
  if (!completedWeek) return 0;
  return LOWER_TIERS.has(tier) ? LOWER_TIER_WEEK_BONUS : 0;
}

// ---- time.ts ----
const DEFAULT_TZ = 'America/New_York';

function yyyyMmDdInTz(date, timeZone = DEFAULT_TZ) {
  return formatInTimeZone(date, timeZone, 'yyyy-MM-dd');
}

function isoWeekIdFromUtcNoon(dUtcNoon) {
  const d = new Date(dUtcNoon.getTime());
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const isoYear = d.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4, 12, 0, 0));
  const firstDay = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDay + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

function isoWeekIdInTz(date, timeZone = DEFAULT_TZ) {
  const yyyyMmDd = yyyyMmDdInTz(date, timeZone);
  const noonUtc = fromZonedTime(`${yyyyMmDd}T12:00:00`, timeZone);
  return isoWeekIdFromUtcNoon(noonUtc);
}

/**
 * Seasons are quarters, but they start on a MONDAY: a week belongs to the
 * quarter its Thursday falls in (the same rule ISO uses to give a week its
 * year). Weeks are the scoring unit, so a season that flipped on a Thursday
 * split a scored week in two. Q4 2026 starts Mon Sep 28; Q1 2027 Mon Jan 4.
 * Mirrored in src/mmr/time.ts.
 */
function seasonIdFromDate(date, timeZone = DEFAULT_TZ) {
  const yyyyMmDd = isoWeekDatesInTz(isoWeekIdInTz(date, timeZone), timeZone)[3];
  const m = Number(yyyyMmDd.slice(5, 7));
  const y = yyyyMmDd.slice(0, 4);
  const q = m <= 3 ? 'Q1' : m <= 6 ? 'Q2' : m <= 9 ? 'Q3' : 'Q4';
  return `${y}${q}`;
}

function isoWeekDatesInTz(weekId, timeZone = DEFAULT_TZ) {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekId.trim());
  if (!m) throw new Error('Invalid weekId');
  const isoYear = Number(m[1]);
  const week = Number(m[2]);
  if (!Number.isFinite(isoYear) || !Number.isFinite(week) || week < 1 || week > 53) throw new Error('Invalid weekId');
  const jan4 = fromZonedTime(`${isoYear}-01-04T12:00:00`, timeZone);
  const day = (jan4.getUTCDay() + 6) % 7;
  const week1Mon = new Date(jan4);
  week1Mon.setUTCDate(jan4.getUTCDate() - day);
  const mon = new Date(week1Mon);
  mon.setUTCDate(week1Mon.getUTCDate() + (week - 1) * 7);
  const out = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(mon);
    d.setUTCDate(mon.getUTCDate() + i);
    out.push(yyyyMmDdInTz(d, timeZone));
  }
  return out;
}

function isoWeekRangeInTz(weekId, timeZone = DEFAULT_TZ) {
  const dates = isoWeekDatesInTz(weekId, timeZone);
  return { start: dates[0], end: dates[dates.length - 1], dates };
}

function nextIsoWeekId(weekId, timeZone = DEFAULT_TZ) {
  const { start } = isoWeekRangeInTz(weekId, timeZone);
  const startUtc = fromZonedTime(`${start}T12:00:00`, timeZone);
  const next = addDays(startUtc, 7);
  return isoWeekIdInTz(next, timeZone);
}

function zonedNoonUtcFromYmd(yyyyMmDd, timeZone = DEFAULT_TZ) {
  return fromZonedTime(`${yyyyMmDd}T12:00:00`, timeZone);
}

/**
 * Holiday weeks for EVERYONE: scored like a vacation week. The week streak
 * holds (no reset, no freeze spent), no missed or partial penalty, and
 * anything logged still scores. Thanksgiving 2026 (W48, Nov 23-29). The
 * daily streak's matching rest days live in src/mmr/shields.ts.
 */
const HOLIDAY_WEEKS = new Set(['2026-W48']);

module.exports = {
  HOLIDAY_WEEKS,
  RULES_VERSION,
  K,
  wA,
  wO,
  STARTING_MMR,
  clamp,
  streakMultiplier,
  missedWeekPenalty,
  partialWeekPenalty,
  D_workouts,
  D_minutes,
  D_calDays,
  D_weightLoss,
  D_weightGain,
  goalScore,
  combineWeekScore,
  coreCategoryCount,
  breadthFactor,
  calorieDaysHitFromTotals,
  calorieBandActiveForWeek,
  weightV2ActiveForWeek,
  WEIGHT_V2_FROM_WEEK,
  weightV3ActiveForWeek,
  WEIGHT_V3_FROM_WEEK,
  weightCompletionBonus,
  WEIGHT_CHECKPOINTS,
  WEIGHT_CHECKPOINTS_FROM_WEEK,
  WORKOUT_DAYS_FROM_WEEK,
  LONG_WORKOUT_FROM_WEEK,
  longWorkoutActiveForWeek,
  longWorkoutShare,
  longWorkoutBoost,
  weekTimeBoost,
  FIRST_WEEK_GRACE_FROM_WEEK,
  firstWeekGrace,
  newYearLiveGoals,
  TIER_TAPER_FROM_WEEK,
  TIER_GAIN_FACTOR,
  tierGainFactor,
  workoutDaysActiveForWeek,
  checkpointsActiveForWeek,
  checkpointAward,
  checkpointLadder,
  checkpointsReached,
  WEIGHT_BONUS_CAP,
  WEIGHT_BONUS_PER_LB,
  countLowCalorieDays,
  LOW_CAL_THRESHOLD,
  LOW_CAL_FLAG_DAYS,
  CAL_BAND_FROM_WEEK,
  BANDS,
  bandForMMR,
  mpForMMR,
  bandOrderIndex,
  isStrictlyHigher,
  applyRankWithDemotionRules,
  demotionThresholdForBand,
  nextShieldWeeks,
  lowerTierProgressBonus,
  LOWER_TIER_WEEK_BONUS,
  DEFAULT_TZ,
  yyyyMmDdInTz,
  isoWeekIdInTz,
  seasonIdFromDate,
  isoWeekDatesInTz,
  isoWeekRangeInTz,
  nextIsoWeekId,
  zonedNoonUtcFromYmd,
};
