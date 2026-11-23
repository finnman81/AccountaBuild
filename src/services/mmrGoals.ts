import { collection, deleteField, doc, onSnapshot, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';

import { db } from '../firebase/firebase';
import { firstWeekGrace } from '../mmr/adherence';
import { carryCheckpoints } from '../mmr/difficulty';
import { DEFAULT_TZ, isoWeekIdInTz, nextIsoWeekId } from '../mmr/time';
import type { WeightGoalPlan } from '../mmr/weightGoalPlan';
import { upsertMyPublicUser } from './publicUsers';

/**
 * 'ended' = a weight goal whose date ran out before the goal weight. The
 * server sets it (functions/notif-logic.js endOverdueWeightGoals). An ended
 * goal is not scored; the member picks the next one from Today.
 */
export type GoalStatus = 'active' | 'paused' | 'completed' | 'ended';

export type GlobalGoal =
  | { id: 'workouts'; type: 'workouts'; status: GoalStatus; targetWorkoutsPerWeek: number }
  | { id: 'minutes'; type: 'minutes'; status: GoalStatus; targetMinutesPerWeek: number }
  | { id: 'calorieDays'; type: 'calorieDays'; status: GoalStatus; targetDaysPerWeek: number }
  | {
      id: 'weightLoss';
      type: 'weightLoss';
      status: GoalStatus;
      startWeight: number;
      goalWeight: number;
      startDate: string; // YYYY-MM-DD
      targetEndDate: string; // YYYY-MM-DD
      completionBonusAwarded?: boolean;
    }
  | {
      id: 'weightGain';
      type: 'weightGain';
      status: GoalStatus;
      startWeight: number;
      goalWeight: number;
      startDate: string; // YYYY-MM-DD
      targetEndDate: string; // YYYY-MM-DD
      completionBonusAwarded?: boolean;
    };

export function subscribeMyMmrGoals(uid: string, onChange: (goals: Record<string, any>) => void) {
  return onSnapshot(collection(db, 'users', uid, 'goals'), (snap) => {
    const out: Record<string, any> = {};
    for (const d of snap.docs) out[d.id] = d.data();
    onChange(out);
  });
}

export async function upsertGoal(uid: string, goalId: string, patch: Record<string, unknown>) {
  await setDoc(
    doc(db, 'users', uid, 'goals', goalId),
    { ...patch, updatedAt: serverTimestamp() },
    { merge: true },
  );
}


/**
 * Start a weight goal from a plan. ONE batch: the goal, the other direction
 * paused, and the week it counts from all land together or not at all (the
 * old save wrote them one by one and could stop half way).
 *
 * Every plan starts from today's weight, so every save is a new goal: the
 * completion bonus re-arms, and carryCheckpoints keeps rungs already paid for
 * from paying twice.
 */
export async function saveWeightGoalPlan(params: {
  uid: string;
  plan: WeightGoalPlan;
  /** The member's goal docs as they are now (for the checkpoint ledger). */
  prevGoals: Record<string, any>;
  /** Week the change counts from (see MMRGoalsScreen effectiveWeekId). */
  effectiveWeekId: string;
  /** Set when weigh-ins were off, so the weight category is fully on. */
  weighDays?: number;
}) {
  const { uid, plan } = params;
  const activeId = plan.type;
  const inactiveId = activeId === 'weightLoss' ? 'weightGain' : 'weightLoss';
  const prev = params.prevGoals?.[activeId] ?? null;
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'users', uid, 'goals', activeId),
    {
      type: activeId,
      status: 'active',
      startWeight: plan.startWeight,
      goalWeight: plan.goalWeight,
      startDate: plan.startDate,
      targetEndDate: plan.targetEndDate,
      completionBonusAwarded: false,
      completionDate: null,
      checkpointsAwarded: carryCheckpoints(prev, { startWeight: plan.startWeight, goalWeight: plan.goalWeight }),
      endedAt: deleteField(),
      endedWeight: deleteField(),
      endedNudges: deleteField(),
      deadlineNudgedAt: deleteField(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  batch.set(doc(db, 'users', uid, 'goals', inactiveId), { type: inactiveId, status: 'paused', updatedAt: serverTimestamp() }, { merge: true });
  batch.set(
    doc(db, 'users', uid),
    {
      goalsEffectiveWeekId: params.effectiveWeekId,
      weightGoal: plan.goalWeight, // display mirror (Profile tile, group view)
      ...(params.weighDays != null ? { logWeightDaysPerWeek: params.weighDays } : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  await batch.commit();
  // Public mirror: display only, never blocks the save.
  void upsertMyPublicUser(uid, {
    weightGoal: plan.goalWeight,
    ...(params.weighDays != null ? { logWeightDaysPerWeek: params.weighDays } : {}),
  }).catch(() => {});
}

/**
 * The week a goal change counts from: this week during a member's first week
 * (goals are still being dialed in and the week cannot cost FP), next week
 * after that, so a week in flight keeps the goals it started with.
 */
export function goalChangeTiming(firstWeekId: string | null | undefined, now: Date = new Date()): { weekId: string; rightAway: boolean } {
  const thisWeek = isoWeekIdInTz(now, DEFAULT_TZ);
  const rightAway = firstWeekGrace(thisWeek, firstWeekId);
  return { weekId: rightAway ? thisWeek : nextIsoWeekId(thisWeek, DEFAULT_TZ), rightAway };
}
