import { recommendTargets, WORKOUTS_BY_INTENT, type GoalMode } from '../utils/recommendedTargets';
import { NEW_YEAR, type NewYearAnswers } from './newYear';

export type Intent = 'lose_weight' | 'build_muscle' | 'stay_consistent' | 'train_event';

export const INTENTS: Array<{ key: Intent; title: string; mode: GoalMode }> = [
  { key: 'lose_weight', title: 'Lose weight', mode: 'cut' },
  { key: 'build_muscle', title: 'Build muscle', mode: 'bulk' },
  { key: 'stay_consistent', title: 'Stay consistent', mode: 'maintenance' },
  { key: 'train_event', title: 'Train for an event', mode: 'maintenance' },
];

export const modeOf = (i: Intent | null): GoalMode => INTENTS.find((x) => x.key === i)?.mode ?? 'maintenance';

/**
 * Starting answers. Most members only track workouts, so calories and weight
 * start off unless the reason they came needs them.
 */
export function startingAnswers(intent: Intent | null): NewYearAnswers {
  const mode = modeOf(intent);
  const days = (intent && WORKOUTS_BY_INTENT[intent]) || 4;
  const body = mode !== 'maintenance';
  return {
    workouts: true,
    days,
    calories: body,
    kcal: recommendTargets({ goalMode: mode, workoutsPerWeek: days }).dailyCalorieGoal,
    calorieDays: 5,
    weight: body,
    weighIns: 3,
  };
}

const DAY = 86_400_000;
const at = (ymd: string) => Date.parse(`${ymd}T12:00:00Z`);
const ymdOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const short = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export type FourWeeks = {
  startYmd: string;
  /** "Monday, Jan 4" */
  starts: string;
  /** The Monday of each week. */
  labels: string[];
  /** Under the 4 on the dial. */
  range: string;
  /** It starts on a later day, so the days until then are extra. */
  warmUp: boolean;
};

/**
 * A new member's four weeks: whole weeks, so from today on a Monday and from
 * the next Monday otherwise. Never before Jan 4, 2027: the season turns that
 * day and week streaks go back to zero.
 */
export function fourWeeksFrom(today: string): FourWeeks {
  const t = at(today);
  const sinceMonday = (new Date(t).getUTCDay() + 6) % 7;
  const monday = Math.max(sinceMonday ? t + (7 - sinceMonday) * DAY : t, at(NEW_YEAR.fromYmd));
  const labels = [0, 1, 2, 3].map((w) => short(monday + w * 7 * DAY));
  return { startYmd: ymdOf(monday), starts: `Monday, ${labels[0]}`, labels, range: `weeks, ${labels[0]} to ${short(monday + 27 * DAY)}`, warmUp: monday > t };
}

export type OnboardingScene =
  | 'hello' | 'friend' | 'intent' | 'ranks' | 'workouts' | 'rule' | 'calories' | 'weight' | 'target'
  | 'group' | 'invite' | 'findable' | 'frequency' | 'when' | 'voice' | 'promise' | 'lock' | 'first';

/** Saved as onboarding.lastStep, so the funnel shows where people stop. */
export const STEP: Record<OnboardingScene, number> = {
  hello: 1, friend: 2, intent: 3, ranks: 4, workouts: 5, rule: 6, calories: 7, weight: 8, target: 9,
  group: 10, invite: 11, findable: 12, frequency: 13, when: 14, voice: 15, promise: 16, lock: 17, first: 18,
};

export function onboardingScenes(p: {
  goals: Pick<NewYearAnswers, 'workouts' | 'weight'>;
  level: string;
  /** Already in a group before this step. */
  hadGroup: boolean;
  /** In one now, so there is something to invite people to. */
  inGroup: boolean;
  /** Someone's invite is on the table. */
  invited?: boolean;
  /** They said yes to it: they join when their goals are saved, so no group question. */
  coming?: boolean;
  /** This phone's build can look for friends (services/friends.ts). */
  canFind?: boolean;
}): OnboardingScene[] {
  return [
    'hello',
    ...(p.invited && !p.hadGroup ? (['friend'] as const) : []),
    'intent', 'ranks', 'workouts',
    ...(p.goals.workouts ? (['rule'] as const) : []),
    'calories', 'weight',
    ...(p.goals.weight ? (['target'] as const) : []),
    ...(p.hadGroup || p.coming ? [] : (['group'] as const)),
    ...(p.inGroup ? (['invite'] as const) : []),
    ...(p.canFind ? (['findable'] as const) : []),
    'frequency',
    ...(p.level === 'standard' ? (['when'] as const) : []),
    // Quiet with no group: no reminders to voice, and nobody to nudge.
    ...(p.level === 'quiet' && !p.inGroup ? [] : (['voice'] as const)),
    'promise', 'lock', 'first',
  ];
}
