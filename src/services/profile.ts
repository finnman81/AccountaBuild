import { doc, onSnapshot, serverTimestamp, setDoc, getDoc } from 'firebase/firestore';

import { db } from '../firebase/firebase';
import { upsertMyPublicUser } from './publicUsers';

export type UserProfile = {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string | null;
  height: number | null;
  age: number | null;
  weightCurrent: number | null;
  weightGoal: number | null;
  /** Display-units preference (weight is always STORED in lb regardless). */
  units?: 'imperial' | 'metric' | null;
  // User-level goals (persist across groups)
  dailyCalorieGoal?: number | null;
  workoutsPerWeek?: number | null;
  logCaloriesDaysPerWeek?: number | null;
  logWeightDaysPerWeek?: number | null;
  /**
   * The member's first scored week (server-written). Goal edits count right
   * away until it ends. It was never mapped here, so every screen read it as
   * missing = "still in the first week": the Monday lock on the Goals page
   * was off for everyone (found 2026-11-23).
   */
  firstWeekId?: string | null;
};

export function subscribeMyProfile(
  uid: string,
  onChange: (profile: UserProfile | null) => void,
  onError?: (err: unknown) => void,
) {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      const data = snap.data() as any;
      onChange({
        uid,
        email: data.email ?? null,
        displayName: data.displayName ?? null,
        photoURL: data.photoURL ?? null,
        height: data.height ?? null,
        age: data.age ?? null,
        weightCurrent: data.weightCurrent ?? null,
        weightGoal: data.weightGoal ?? null,
        units: data.units === 'metric' ? 'metric' : data.units === 'imperial' ? 'imperial' : null,
        dailyCalorieGoal: typeof data.dailyCalorieGoal === 'number' ? data.dailyCalorieGoal : null,
        workoutsPerWeek: typeof data.workoutsPerWeek === 'number' ? data.workoutsPerWeek : null,
        logCaloriesDaysPerWeek: typeof data.logCaloriesDaysPerWeek === 'number' ? data.logCaloriesDaysPerWeek : null,
        logWeightDaysPerWeek: typeof data.logWeightDaysPerWeek === 'number' ? data.logWeightDaysPerWeek : null,
        firstWeekId: typeof data.firstWeekId === 'string' ? data.firstWeekId : null,
      });
    },
    onError,
  );
}

export async function updateMyProfile(params: {
  uid: string;
  displayName?: string | null;
  photoURL?: string | null;
  height?: number | null;
  age?: number | null;
  weightCurrent?: number | null;
  weightGoal?: number | null;
  dailyCalorieGoal?: number | null;
  workoutsPerWeek?: number | null;
  logCaloriesDaysPerWeek?: number | null;
  logWeightDaysPerWeek?: number | null;
}) {
  // Important: treat `undefined` as "no change". Only explicit `null` clears a field.
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (params.displayName !== undefined) patch.displayName = params.displayName;
  if (params.photoURL !== undefined) patch.photoURL = params.photoURL;
  if (params.height !== undefined) patch.height = params.height;
  if (params.age !== undefined) patch.age = params.age;
  if (params.weightCurrent !== undefined) patch.weightCurrent = params.weightCurrent;
  if (params.weightGoal !== undefined) patch.weightGoal = params.weightGoal;
  if (params.dailyCalorieGoal !== undefined) patch.dailyCalorieGoal = params.dailyCalorieGoal;
  if (params.workoutsPerWeek !== undefined) patch.workoutsPerWeek = params.workoutsPerWeek;
  if (params.logCaloriesDaysPerWeek !== undefined) patch.logCaloriesDaysPerWeek = params.logCaloriesDaysPerWeek;
  if (params.logWeightDaysPerWeek !== undefined) patch.logWeightDaysPerWeek = params.logWeightDaysPerWeek;

  await setDoc(doc(db, 'users', params.uid), patch, { merge: true });

  // Keep a restricted “public” copy for group members to read without duplicating per-group.
  const publicPatch: Record<string, unknown> = { uid: params.uid };
  if (params.displayName !== undefined) publicPatch.displayName = params.displayName;
  if (params.photoURL !== undefined) publicPatch.photoURL = params.photoURL;
  if (params.height !== undefined) publicPatch.height = params.height;
  if (params.age !== undefined) publicPatch.age = params.age;
  if (params.weightCurrent !== undefined) publicPatch.weightCurrent = params.weightCurrent;
  if (params.weightGoal !== undefined) publicPatch.weightGoal = params.weightGoal;
  if (params.dailyCalorieGoal !== undefined) publicPatch.dailyCalorieGoal = params.dailyCalorieGoal;
  if (params.workoutsPerWeek !== undefined) publicPatch.workoutsPerWeek = params.workoutsPerWeek;
  if (params.logCaloriesDaysPerWeek !== undefined) publicPatch.logCaloriesDaysPerWeek = params.logCaloriesDaysPerWeek;
  if (params.logWeightDaysPerWeek !== undefined) publicPatch.logWeightDaysPerWeek = params.logWeightDaysPerWeek;

  await upsertMyPublicUser(params.uid, publicPatch);

  // The weight GOAL is not built from profile fields. It used to be: a goal
  // weight or target date saved here created a goal from anchors kept on the
  // profile, months out of date. The weight goal flow owns it now
  // (services/mmrGoals.ts saveWeightGoalPlan); profile.weightGoal is a
  // display mirror that flow writes.
}

export type PublicMemberProfile = {
  displayName: string | null;
  photoURL?: string | null;
  height: number | null;
  age: number | null;
  weightCurrent: number | null;
  weightGoal: number | null;
};

export async function syncMyMemberProfileToAllGroups(uid: string) {
  // Back-compat shim: previously this function denormalized user profile into every group.
  // We now keep a restricted universal `publicUsers/{uid}` doc instead.
  const userSnap = await getDoc(doc(db, 'users', uid));
  const data = (userSnap.exists() ? (userSnap.data() as any) : {}) as any;
  // Important: do NOT write nulls for missing fields — that can unintentionally wipe profile info.
  // Only propagate fields that exist on the source doc. (Explicit `null` remains supported.)
  const patch: Record<string, unknown> = { uid };
  if (data.displayName !== undefined) patch.displayName = data.displayName;
  if (data.photoURL !== undefined) patch.photoURL = data.photoURL;
  if (data.height !== undefined) patch.height = data.height;
  if (data.age !== undefined) patch.age = data.age;
  if (data.weightCurrent !== undefined) patch.weightCurrent = data.weightCurrent;
  if (data.weightGoal !== undefined) patch.weightGoal = data.weightGoal;
  if (data.dailyCalorieGoal !== undefined) patch.dailyCalorieGoal = data.dailyCalorieGoal;
  if (data.workoutsPerWeek !== undefined) patch.workoutsPerWeek = data.workoutsPerWeek;
  if (data.logCaloriesDaysPerWeek !== undefined) patch.logCaloriesDaysPerWeek = data.logCaloriesDaysPerWeek;
  if (data.logWeightDaysPerWeek !== undefined) patch.logWeightDaysPerWeek = data.logWeightDaysPerWeek;
  await upsertMyPublicUser(uid, patch);
}


