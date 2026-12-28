import { collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query } from 'firebase/firestore';

import { db } from '../firebase/firebase';
import { DEFAULT_TZ, yyyyMmDdInTz } from '../mmr/time';
import { buildYearRecap, type YearRecap } from '../viewmodels/yearRecap';
import { fetchMyLogsInRange, type GroupLog } from './logs';
import type { MmrWeeklySummary } from './mmrWeekly';

/** "Your 2026". Opened and closed from config/app.yearRecap: no OTA needed. */
export type YearRecapWindow = { year: number; openYmd: string; untilYmd: string };

// Debug builds always show it, so it can be tested without touching live config.
const DEV_WINDOW: YearRecapWindow | null = __DEV__ ? { year: 2026, openYmd: '2026-01-01', untilYmd: '2099-01-01' } : null;

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function subscribeYearRecapWindow(onChange: (w: YearRecapWindow | null) => void): () => void {
  return onSnapshot(
    doc(db, 'config', 'app'),
    (snap) => {
      const w = snap.exists() ? (snap.data() as any)?.yearRecap : null;
      const ok = !!w && Number(w.year) > 2025 && YMD.test(String(w.openYmd)) && YMD.test(String(w.untilYmd));
      onChange(ok ? { year: Number(w.year), openYmd: w.openYmd, untilYmd: w.untilYmd } : DEV_WINDOW);
    },
    () => onChange(null),
  );
}

export type MyYearRecap = YearRecap & { bestStreak: number };

/**
 * Reads every group's copy of my logs for the year. Throws if any read fails:
 * a recap that quietly missed a group would show someone a smaller year.
 */
export async function loadMyYear(uid: string, groupIds: string[], year: number): Promise<{ recap: MyYearRecap | null; logs: GroupLog[] }> {
  const today = yyyyMmDdInTz(new Date(), DEFAULT_TZ);
  const lastDay = `${year}-12-31`;
  const through = today < lastDay ? today : lastDay;
  const [logs, weekly, pub] = await Promise.all([
    Promise.all(groupIds.map((groupId) => fetchMyLogsInRange({ groupId, uid, startDate: `${year}-01-01`, endDate: through }))),
    getDocs(query(collection(db, 'users', uid, 'weekly'), orderBy('weekId', 'desc'), limit(60))),
    getDoc(doc(db, 'publicUsers', uid)),
  ]);
  const weeks = weekly.docs.map((d) => ({ ...(d.data() as object), weekId: String((d.data() as any)?.weekId ?? d.id) }) as MmrWeeklySummary);
  const mine = [...new Map(logs.flat().map((l) => [l.id, l])).values()]; // one copy per log, not one per group
  const recap = buildYearRecap({ year, through, logs: mine, weeks });
  if (!recap) return { recap: null, logs: mine };
  const p = pub.data() as any;
  return { recap: { ...recap, bestStreak: Math.max(Number(p?.bestStreakDaysPublic) || 0, Number(p?.streakDaysPublic) || 0) }, logs: mine };
}

export async function loadMyYearRecap(uid: string, groupIds: string[], year: number): Promise<MyYearRecap | null> {
  return (await loadMyYear(uid, groupIds, year)).recap;
}
