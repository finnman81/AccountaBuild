import AsyncStorage from '@react-native-async-storage/async-storage';
import { deleteField, doc, getDoc, getDocs, collection, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';

import { db } from '../firebase/firebase';
import { DEFAULT_TZ, yyyyMmDdInTz } from '../mmr/time';
import type { Division, Tier } from '../mmr/types';
import { isGoalOutOfTime } from '../mmr/weightGoalPlan';
import {
  averageTrainingDays,
  goalsChanged,
  NEW_YEAR,
  newYearVersion,
  rankAfterReset,
  usualLogHour,
  type NewYearAnswers,
  type NewYearVersion,
  type RankLite,
} from '../viewmodels/newYear';
import {
  getAppNotificationSettings,
  getNotifLevelSettings,
  saveNotifLevelSettings,
  setAppNotificationSetting,
  type NotifLevelSettings,
} from './appSettings';
import { recomputeMyMmr } from './mmrRecompute';
import { updateMyProfile } from './profile';
import { getLocalReminderStyle, saveReminderStyle, type ReminderStyle } from './reminderStyle';
import { loadMyYear } from './yearRecap';

const DONE_KEY = (uid: string) => `newYear${NEW_YEAR.year}:${uid}`;
const num = (v: unknown, lo: number, hi: number, or: number) => {
  const n = Math.round(Number(v));
  return n >= lo && n <= hi ? n : or;
};
const ymdOf = (t: any): string | null => (typeof t?.toDate === 'function' ? yyyyMmDdInTz(t.toDate(), DEFAULT_TZ) : null);

/** Which version this member gets now, or null for none. Reads the server: a reinstall must not replay it. */
export async function newYearFor(uid: string): Promise<NewYearVersion | null> {
  if ((await AsyncStorage.getItem(DONE_KEY(uid)).catch(() => null)) === '1') return null;
  const [user, cfg] = await Promise.all([getDoc(doc(db, 'users', uid)), getDoc(doc(db, 'config', 'app'))]);
  // The off switch: config/app.newYearOff = true. No update needed.
  if ((cfg.data() as any)?.newYearOff === true) return null;
  const u = user.data() as any;
  if (!u || u.newYearFlow?.year === NEW_YEAR.year) return null;
  const setUp = [ymdOf(u.createdAt), ymdOf(u.onboarding?.completedAt)].filter((d): d is string => !!d).sort().pop() ?? null;
  return newYearVersion(setUp);
}

/** Accounts on the preview lane can open the flow early, from Settings. */
export async function isPreviewAccount(uid: string): Promise<boolean> {
  if (__DEV__) return true;
  const cfg = await getDoc(doc(db, 'config', 'app')).catch(() => null);
  const uids = (cfg?.data() as any)?.previewUids;
  return Array.isArray(uids) && uids.includes(uid);
}

export type NotifAnswers = { settings: NotifLevelSettings; tone: ReminderStyle; nudges: boolean };

export type NewYearData = {
  year: { days: number; grid: boolean[] } | null;
  finish: RankLite | null;
  start: RankLite | null;
  average: number | null;
  usualHour: number | null;
  loggedCalories: boolean;
  goals: NewYearAnswers;
  notifs: NotifAnswers;
  /** A weight goal that is on, or was paused with time left: "yes" keeps or resumes it. */
  weightGoal: { id: 'weightLoss' | 'weightGain'; startWeight: number; goalWeight: number; targetEndDate: string } | null;
  /** Setup already had them lock in these same four weeks. */
  lockedAtSetup: boolean;
  raw: Record<string, any>;
};

const rankOf = (r: any): RankLite | null => (r?.tier ? { tier: r.tier as Tier, division: (r.division ?? null) as Division | null } : null);

/** Everything the flow shows. The recap may fail and the flow goes on without it; goals may not. */
export async function loadNewYear(uid: string, groupIds: string[]): Promise<NewYearData> {
  const today = yyyyMmDdInTz(new Date(), DEFAULT_TZ);
  const slow = new Promise<null>((r) => setTimeout(() => r(null), 5000));
  const [userSnap, goalSnap, settings, tone, app, year] = await Promise.all([
    getDoc(doc(db, 'users', uid)),
    getDocs(collection(db, 'users', uid, 'goals')),
    getNotifLevelSettings(uid),
    getLocalReminderStyle(),
    getAppNotificationSettings(),
    Promise.race([loadMyYear(uid, groupIds, NEW_YEAR.year - 1).catch(() => null), slow]),
  ]);
  const u = (userSnap.data() as any) ?? {};
  const raw: Record<string, any> = {};
  goalSnap.docs.forEach((d) => { raw[d.id] = d.data(); });

  // The server turns the season over within six hours of midnight. Before
  // that, work out the same answer from today's rank.
  let finish = rankOf({ tier: u.rankTier, division: u.rankDivision });
  let start = typeof u.mmr === 'number' ? rankAfterReset(u.mmr) : null;
  if (u.currentSeasonId === NEW_YEAR.seasonId) {
    const [prev, cur] = await Promise.all([NEW_YEAR.prevSeasonId, NEW_YEAR.seasonId].map((id) => getDoc(doc(db, 'users', uid, 'seasons', id))));
    finish = rankOf((prev!.data() as any)?.endRank);
    start = rankOf((cur!.data() as any)?.startRank);
  }

  const w = ['weightLoss', 'weightGain']
    .map((id) => ({ id: id as 'weightLoss' | 'weightGain', ...raw[id] }))
    .filter((g) => Number(g.startWeight) > 0 && Number(g.goalWeight) > 0 && !isGoalOutOfTime(g, today));
  const live = w.find((g) => g.status === 'active');
  const weightGoal = live ?? w.find((g) => g.status === 'paused' && String(g.targetEndDate ?? '') > today) ?? null;

  const logs = year?.logs ?? [];
  return {
    year: year?.recap ? { days: year.recap.days, grid: year.recap.grid } : null,
    finish,
    start,
    average: averageTrainingDays(logs, today),
    usualHour: usualLogHour(logs),
    loggedCalories: !year || logs.some((l) => l.type === 'calories'),
    goals: {
      workouts: (raw.workouts?.status ?? 'active') === 'active',
      days: num(raw.workouts?.targetWorkoutsPerWeek, 1, 7, 3),
      calories: raw.calorieDays?.status === 'active',
      kcal: num(u.dailyCalorieGoal, 800, 20000, 2200),
      calorieDays: num(raw.calorieDays?.targetDaysPerWeek, 1, 7, 5),
      weight: !!live,
      weighIns: num(u.logWeightDaysPerWeek, 1, 7, 3),
    },
    notifs: { settings, tone, nudges: app.nudgesAllowed },
    weightGoal: weightGoal
      ? { id: weightGoal.id, startWeight: Number(weightGoal.startWeight), goalWeight: Number(weightGoal.goalWeight), targetEndDate: String(weightGoal.targetEndDate) }
      : null,
    lockedAtSetup: u.firstLock?.starts === NEW_YEAR.fromYmd,
    raw,
  };
}

/**
 * Goals picked here count from Monday, Jan 4, not from next week:
 * `newYearGoalsWeek` tells the scorer to use them for this week
 * (functions/mmr-core.js newYearLiveGoals). ONE batch, like the Goals page.
 */
async function saveGoals(uid: string, d: NewYearData, a: NewYearAnswers): Promise<void> {
  const batch = writeBatch(db);
  const put = (id: string, patch: Record<string, unknown>) =>
    batch.set(doc(db, 'users', uid, 'goals', id), { type: id, ...patch, updatedAt: serverTimestamp() }, { merge: true });
  put('workouts', { status: a.workouts ? 'active' : 'paused', targetWorkoutsPerWeek: a.days, profileFromWeek: deleteField() });
  if (d.raw.minutes) put('minutes', { status: a.workouts ? 'active' : 'paused' });
  put('calorieDays', { status: a.calories ? 'active' : 'paused', targetDaysPerWeek: a.calorieDays });
  if (a.weight) {
    if (d.weightGoal && !d.goals.weight) put(d.weightGoal.id, { status: 'active' });
  } else {
    for (const id of ['weightLoss', 'weightGain']) if (d.raw[id]?.status === 'active') put(id, { status: 'paused' });
  }
  batch.set(
    doc(db, 'users', uid),
    { goalsEffectiveWeekId: NEW_YEAR.weekId, newYearGoalsWeek: NEW_YEAR.weekId, updatedAt: serverTimestamp() },
    { merge: true },
  );
  await batch.commit();
  // Drives the daily streak and the group's goal board.
  await updateMyProfile({
    uid,
    ...(a.calories ? { dailyCalorieGoal: a.kcal } : {}),
    workoutsPerWeek: a.workouts ? a.days : 0,
    logCaloriesDaysPerWeek: a.calories ? a.calorieDays : 0,
    logWeightDaysPerWeek: a.weight ? a.weighIns : 0,
  });
}

export async function finishNewYear(p: {
  uid: string;
  groupIds: string[];
  data: NewYearData;
  goals: NewYearAnswers;
  notifs: NotifAnswers;
  /** They went through the notification questions, so what stands is their choice. */
  notifsAnswered: boolean;
  locked: boolean;
}): Promise<void> {
  const { uid, data, goals, notifs } = p;
  // A target from the old January goal card may still be waiting to reach the profile.
  const changed = goalsChanged(data.goals, goals) || !!data.raw.workouts?.profileFromWeek;
  if (changed) await saveGoals(uid, data, goals);
  if (p.notifsAnswered) {
    await saveNotifLevelSettings(uid, notifs.settings);
    if (notifs.tone !== data.notifs.tone) await saveReminderStyle(uid, notifs.tone);
    if (notifs.nudges !== data.notifs.nudges) await setAppNotificationSetting(uid, 'nudgesAllowed', notifs.nudges);
  }
  if (p.locked) await Promise.all(p.groupIds.map((g) => signJanuary(g, uid)));
  await setDoc(doc(db, 'users', uid), { newYearFlow: { year: NEW_YEAR.year, locked: p.locked, doneAt: serverTimestamp() } }, { merge: true });
  await AsyncStorage.setItem(DONE_KEY(uid), '1').catch(() => {});
  if (changed) void recomputeMyMmr('week').catch(() => {});
}

/** The same write-once signature the weekly commitment used: nobody can sign for you, or unsign. */
export async function signJanuary(groupId: string, uid: string): Promise<void> {
  const ref = doc(db, 'groups', groupId, 'signatures', `${NEW_YEAR.commitId}_${uid}`);
  // A retry after a half-finished save: the signature may be there already, and it can't be written twice.
  if ((await getDoc(ref)).exists()) return;
  await setDoc(ref, { uid, weekId: NEW_YEAR.commitId, signedOn: yyyyMmDdInTz(new Date(), DEFAULT_TZ), signedAt: serverTimestamp() });
}
