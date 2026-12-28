import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from '../firebase/firebase';
import type { WeightGoalPlan } from '../mmr/weightGoalPlan';
import { NEW_YEAR, type NewYearAnswers } from '../viewmodels/newYear';
import { modeOf, STEP, type FourWeeks, type Intent, type OnboardingScene } from '../viewmodels/onboarding';
import type { GoalMode } from '../utils/recommendedTargets';
import { DEFAULT_NOTIF_GROUPS, saveNotifLevelSettings, setAppNotificationSetting } from './appSettings';
import type { Invite } from './inviteLinks';
import { goalChangeTiming, saveWeightGoalPlan, upsertGoal } from './mmrGoals';
import { signJanuary, type NotifAnswers } from './newYear';
import { updateMyProfile } from './profile';
import { saveReminderStyle } from './reminderStyle';

export type BodyStats = { sex: 'male' | 'female' | 'other' | null; age: number | null; heightIn: number | null; weightLb: number | null };

/** Everything answered so far. Kept on the phone, so closing the app mid-way doesn't start over. */
export type OnboardingDraft = {
  scene: OnboardingScene;
  intent: Intent | null;
  goals: NewYearAnswers;
  units: 'imperial' | 'metric';
  stats: BodyStats;
  plan: WeightGoalPlan | null;
  notifs: NotifAnswers;
  /** The group a friend asked them into, and whether they said yes. */
  invite: Invite | null;
  coming: boolean;
  joined: { groupId: string; joinCode: string; name: string } | null;
  locked: boolean;
};

export const FRESH_NOTIFS: NotifAnswers = {
  settings: { level: 'standard', groups: { ...DEFAULT_NOTIF_GROUPS }, reminderTime: '18:00' },
  tone: 'friendly',
  nudges: true,
};

const DRAFT = (uid: string) => `onboardingDraft:${uid}`;
export const saveDraft = (uid: string, d: OnboardingDraft) => void AsyncStorage.setItem(DRAFT(uid), JSON.stringify(d)).catch(() => {});
export const clearDraft = (uid: string) => void AsyncStorage.removeItem(DRAFT(uid)).catch(() => {});
export async function loadDraft(uid: string): Promise<OnboardingDraft | null> {
  try {
    const d = JSON.parse((await AsyncStorage.getItem(DRAFT(uid))) ?? 'null');
    return d?.goals && d?.notifs && d?.stats && d.scene in STEP ? d : null;
  } catch {
    return null;
  }
}

const num = (v: unknown, lo: number, hi: number): number | null => {
  const n = Math.round(Number(v));
  return v != null && n >= lo && n <= hi ? n : null;
};

/** Someone sent back through onboarding keeps the goals they have. Null for a new member. */
export async function loadExisting(uid: string): Promise<{ goals: NewYearAnswers | null; units: 'imperial' | 'metric' | null; stats: BodyStats }> {
  const [user, goalSnap] = await Promise.all([getDoc(doc(db, 'users', uid)), getDocs(collection(db, 'users', uid, 'goals'))]);
  const u = (user.data() as any) ?? {};
  const raw: Record<string, any> = {};
  goalSnap.docs.forEach((d) => { raw[d.id] = d.data(); });
  const pos = (v: unknown) => (Number(v) > 0 ? Number(v) : null);
  return {
    goals: raw.workouts || raw.calorieDays
      ? {
          workouts: raw.workouts?.status === 'active',
          days: num(raw.workouts?.targetWorkoutsPerWeek, 1, 7) ?? 4,
          calories: raw.calorieDays?.status === 'active',
          kcal: num(u.dailyCalorieGoal, 800, 20000) ?? 2200,
          calorieDays: num(raw.calorieDays?.targetDaysPerWeek, 1, 7) ?? 5,
          weight: raw.weightLoss?.status === 'active' || raw.weightGain?.status === 'active',
          weighIns: num(u.logWeightDaysPerWeek, 1, 7) ?? 3,
        }
      : null,
    units: u.units === 'metric' || u.units === 'imperial' ? u.units : null,
    stats: { sex: u.sex ?? null, age: pos(u.age), heightIn: pos(u.height), weightLb: pos(u.weightCurrent) },
  };
}

/** Where they are, for the signup funnel. Never blocks the flow. */
export function markStep(uid: string, scene: OnboardingScene, first: boolean): void {
  void setDoc(
    doc(db, 'users', uid),
    { onboarding: { lastStep: STEP[scene], lastScene: scene, ...(first ? { startedAt: serverTimestamp() } : {}) }, updatedAt: serverTimestamp() },
    { merge: true },
  ).catch(() => {});
}

/**
 * The goals, before the group step: a member must never be in a group without
 * the goal docs (users/{uid}/goals) the scorer reads, or they earn nothing.
 * 'paused' is how a goal that is off is recorded: never scored, never a cost.
 */
export async function saveOnboardingGoals(uid: string, d: Pick<OnboardingDraft, 'intent' | 'goals' | 'units' | 'stats' | 'plan'>): Promise<void> {
  const { goals: a, stats } = d;
  const mode: GoalMode = modeOf(d.intent);
  const plan = a.weight ? d.plan : null;
  await setDoc(
    doc(db, 'users', uid),
    { ...(d.intent ? { goalMode: mode, trainingIntent: d.intent } : {}), units: d.units, ...(stats.sex ? { sex: stats.sex } : {}), updatedAt: serverTimestamp() },
    { merge: true },
  );
  const weight = stats.weightLb ?? plan?.startWeight ?? null;
  await updateMyProfile({
    uid,
    ...(a.calories ? { dailyCalorieGoal: a.kcal } : {}),
    workoutsPerWeek: a.workouts ? a.days : 0,
    logCaloriesDaysPerWeek: a.calories ? a.calorieDays : 0,
    logWeightDaysPerWeek: a.weight ? a.weighIns : 0,
    ...(weight != null ? { weightCurrent: weight } : {}),
    ...(stats.age != null ? { age: stats.age } : {}),
    ...(stats.heightIn != null ? { height: stats.heightIn } : {}),
  });
  await upsertGoal(uid, 'workouts', { type: 'workouts', status: a.workouts ? 'active' : 'paused', targetWorkoutsPerWeek: a.days });
  await upsertGoal(uid, 'calorieDays', { type: 'calorieDays', status: a.calories ? 'active' : 'paused', targetDaysPerWeek: a.calorieDays });
  if (a.weight && !plan) return; // no goal weight yet: Today's setup card asks for it
  const prev: Record<string, any> = {};
  for (const id of ['weightLoss', 'weightGain'] as const) {
    const g = await getDoc(doc(db, 'users', uid, 'goals', id));
    if (g.exists()) prev[id] = g.data();
  }
  if (plan) {
    const live = prev[plan.type];
    // Saved again at the end: the same goal is not a new goal.
    const same = live?.status === 'active' && live.goalWeight === plan.goalWeight && live.targetEndDate === plan.targetEndDate && live.startWeight === plan.startWeight;
    if (!same) await saveWeightGoalPlan({ uid, plan, prevGoals: prev, effectiveWeekId: goalChangeTiming(null).weekId });
  } else {
    for (const id of Object.keys(prev)) if (prev[id].status === 'active') await upsertGoal(uid, id, { type: id, status: 'paused' });
  }
}

/** Everything once more at the lock (answers can be edited from there), then the promise itself. */
export async function finishAnswers(uid: string, d: OnboardingDraft, groupIds: string[], weeks: FourWeeks, locked: boolean): Promise<void> {
  await saveOnboardingGoals(uid, d);
  await saveNotifLevelSettings(uid, d.notifs.settings);
  await saveReminderStyle(uid, d.notifs.tone);
  await setAppNotificationSetting(uid, 'nudgesAllowed', d.notifs.nudges);
  if (!locked) return;
  // Four weeks from Jan 4 are the same four the January flow asks for, so
  // teammates see it there too, and that flow won't ask them to lock in twice.
  if (weeks.startYmd === NEW_YEAR.fromYmd) await Promise.all(groupIds.map((g) => signJanuary(g, uid)));
  await setDoc(doc(db, 'users', uid), { firstLock: { starts: weeks.startYmd, at: serverTimestamp() }, updatedAt: serverTimestamp() }, { merge: true });
}
