import { deleteField, doc, serverTimestamp, writeBatch } from 'firebase/firestore';

import { db } from '../firebase/firebase';
import { JANUARY_GOAL } from '../viewmodels/januaryGoal';
import { upsertGoal } from './mmrGoals';
import { updateMyProfile } from './profile';

/** Save the goal for scoring from Monday. The profile copy waits (see viewmodels/januaryGoal). */
export async function saveJanuaryGoal(uid: string, workoutsPerWeek: number): Promise<void> {
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'users', uid, 'goals', 'workouts'),
    { type: 'workouts', status: 'active', targetWorkoutsPerWeek: workoutsPerWeek, profileFromWeek: JANUARY_GOAL.startsWeek, updatedAt: serverTimestamp() },
    { merge: true },
  );
  batch.set(doc(db, 'users', uid), { goalsEffectiveWeekId: JANUARY_GOAL.startsWeek, updatedAt: serverTimestamp() }, { merge: true });
  await batch.commit();
}

export async function applyJanuaryGoalToProfile(uid: string, workoutsPerWeek: number): Promise<void> {
  await updateMyProfile({ uid, workoutsPerWeek });
  await upsertGoal(uid, 'workouts', { profileFromWeek: deleteField() });
}
