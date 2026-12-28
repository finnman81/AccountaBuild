import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import type { User } from 'firebase/auth';

import { auth, db } from '../../firebase/firebase';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getHealthSettingsFast, HEALTH_BG_ENABLED_KEY } from '../healthSettings';
import { noteBackgroundWake } from '../sessionDiag';
import { holdBackgroundTime } from './backgroundTime';

/**
 * Health sync with the app closed.
 *
 * Measured 2026-11-20: half of the Apple Health workouts reached the app more
 * than 16 hours after they ended, and 8% within 15 minutes. iOS does launch
 * the app when a workout lands in Health, but the launch did not finish a
 * sync. Three reasons, all handled here:
 *
 *  1. The HealthKit observer of our library only matches samples that START
 *     after it subscribes. A workout that woke a dead app started long before,
 *     so the observer cannot be relied on. A background launch now syncs by itself
 *     ('bg-launch'): the launch is the signal.
 *  2. The library tells iOS "done" the moment it hands the change to JS, so
 *     iOS could suspend the app mid-sync. holdBackgroundTime asks iOS for the
 *     ~30 seconds an app may take to finish (native, builds 41+).
 *  3. The wake spent its seconds on network reads (settings twice, auth wait
 *     of up to 15 s) before it touched Health. It now reads the phone's copy.
 *
 * Wakes, in order of how fast they are:
 *   hk-observer  HealthKit change while the process is alive
 *   bg-launch    iOS launched the app in the background (HealthKit or push)
 *   push         silent push from the server (functions/sync-wake.js)
 *   bgtask       the OS-scheduled periodic task, the last resort
 */
export const BACKGROUND_HEALTH_SYNC_TASK = 'accountabuild-background-health-sync';
/** Runs when a silent push arrives with the app in the background. */
export const SYNC_WAKE_TASK = 'accountabuild-sync-wake';

const isExpoGo = Constants.appOwnership === 'expo';

export type WakeTrigger = 'bgtask' | 'hk-observer' | 'bg-launch' | 'push';

/** When this JS bundle started, and what the app was doing then. */
const BOOT_AT = Date.now();
const BOOT_STATE = String(AppState.currentState ?? 'unknown');
/** iOS launched the app with no screen: nobody is looking. */
export const launchedInBackground = Platform.OS === 'ios' && BOOT_STATE === 'background';

// ---------------------------------------------------------------------------
// Wake trace. Every wake is written to the phone BEFORE it does anything, so a
// wake that iOS kills mid-way still shows (an entry with no end). The last 20
// go to users/{uid}.healthBgLog with the next wake that does finish.
// ---------------------------------------------------------------------------
const TRACE_KEY = 'healthBg:trace';
const TRACE_MAX = 20;

type WakeEntry = {
  id: string;
  trigger: WakeTrigger;
  /** ISO time the wake started. */
  at: string;
  /** App state at the wake: 'background' means the app was not on screen. */
  state: string;
  /** Milliseconds from JS boot to this wake. Small = a cold launch. */
  bootAgeMs: number;
  bootState: string;
  authMs?: number;
  settingsMs?: number;
  syncMs?: number;
  totalMs?: number;
  ok?: boolean;
  why?: string;
  workouts?: number;
  /** Workouts read, by app: { apple: 3, garmin: 1 }. */
  sources?: Record<string, number>;
  /** Seconds of background time iOS still allowed at the end (native builds). */
  bgLeft?: number | null;
};

async function readTrace(): Promise<WakeEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(TRACE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function saveEntry(entry: WakeEntry): Promise<WakeEntry[]> {
  const list = (await readTrace()).filter((e) => e && e.id !== entry.id);
  list.push(entry);
  const trimmed = list.slice(-TRACE_MAX);
  await AsyncStorage.setItem(TRACE_KEY, JSON.stringify(trimmed)).catch(() => {});
  return trimmed;
}

/**
 * Prod-visible wake telemetry: users/{uid}.healthBg (the last wake) and
 * healthBgLog (the last 20, with timings). Without it there is no way to tell
 * from data whether background execution happens at all.
 */
function uploadTrace(uid: string, entry: WakeEntry, list: WakeEntry[]): void {
  void setDoc(
    doc(db, 'users', uid),
    {
      healthBg: {
        lastWakeAt: serverTimestamp(),
        lastTrigger: entry.trigger,
        lastSynced: entry.ok === true,
        lastState: entry.state,
        lastWhy: entry.why ?? null,
        // Only a wake that could READ Health counts. The server keeps nudging a
        // phone until this moves (functions/sync-wake.js).
        ...(entry.ok ? { lastReadAt: serverTimestamp() } : {}),
      },
      healthBgLog: list,
    },
    { merge: true },
  ).catch(() => {});
}

/** The signed-in user, from the session Firebase keeps on the phone. No network. */
async function restoredUser(timeoutMs = 8000): Promise<User | null> {
  if (auth.currentUser) return auth.currentUser;
  const a: any = auth;
  try {
    if (typeof a.authStateReady === 'function') {
      await Promise.race([a.authStateReady(), new Promise((r) => setTimeout(r, timeoutMs))]);
    } else {
      await new Promise((r) => setTimeout(r, Math.min(timeoutMs, 3000)));
    }
  } catch {
    /* fall through: currentUser decides */
  }
  return auth.currentUser ?? null;
}

let inFlight: Promise<boolean> | null = null;

/**
 * One headless sync: resolve user, group and settings from the phone, sync,
 * record the wake. Calls that overlap share one run.
 */
export function runHeadlessSync(trigger: WakeTrigger): Promise<boolean> {
  if (inFlight) return inFlight;
  inFlight = headlessSync(trigger).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function headlessSync(trigger: WakeTrigger): Promise<boolean> {
  const started = Date.now();
  const entry: WakeEntry = {
    id: `${started}-${Math.random().toString(36).slice(2, 7)}`,
    trigger,
    at: new Date(started).toISOString(),
    state: String(AppState.currentState ?? 'unknown'),
    bootAgeMs: started - BOOT_AT,
    bootState: BOOT_STATE,
  };
  // Ask iOS for time to finish BEFORE the first await that could let it suspend us.
  const hold = holdBackgroundTime('health-sync');
  await saveEntry(entry);

  let uid: string | null = null;
  const finish = async (ok: boolean, why?: string): Promise<boolean> => {
    entry.ok = ok;
    if (why) entry.why = why.slice(0, 200);
    entry.totalMs = Date.now() - started;
    entry.bgLeft = await hold.remaining();
    const list = await saveEntry(entry);
    if (uid) uploadTrace(uid, entry, list);
    return ok;
  };

  try {
    const user = await restoredUser();
    entry.authMs = Date.now() - started;
    noteBackgroundWake(!!user);
    if (!user) return await finish(false, 'no-user');
    uid = user.uid;

    const t1 = Date.now();
    const groupId = await AsyncStorage.getItem(`activeGroupId:${uid}`);
    if (!groupId) return await finish(false, 'no-group');
    const settings = await getHealthSettingsFast(uid);
    entry.settingsMs = Date.now() - t1;
    if (!settings.syncWorkouts && !settings.syncCalories && !settings.syncWeight) return await finish(false, 'sync-off');

    // A locked iPhone encrypts Health: every read fails and looks like "no
    // workouts". Found 2026-12-28: 3 in 4 background wakes "synced" nothing,
    // most of them overnight. Say so, so the server tries again later.
    const { isHealthLocked } = await import('./healthService');
    if (await isHealthLocked()) return await finish(false, 'locked');

    const t2 = Date.now();
    const { syncHealthData } = await import('../healthSync');
    const result = await syncHealthData(uid, groupId, settings);
    entry.syncMs = Date.now() - t2;
    entry.workouts = result?.workoutsSynced ?? 0;
    if (result?.sources) entry.sources = result.sources;
    // Locked while we were reading: what we got cannot be trusted as "nothing new".
    if (!entry.workouts && (await isHealthLocked())) return await finish(false, 'locked');
    return await finish(true, result?.errors?.length ? `errors: ${result.errors.join('; ')}` : undefined);
  } catch (e) {
    return await finish(false, `threw: ${String(e)}`);
  } finally {
    hold.end();
  }
}

// Define the tasks at import time (required by expo-task-manager). No-op in Expo Go.
if (!isExpoGo && Platform.OS !== 'web') {
  TaskManager.defineTask(BACKGROUND_HEALTH_SYNC_TASK, async () => {
    try {
      await runHeadlessSync('bgtask');
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (e) {
      console.error('[BackgroundHealthSync] task failed:', e);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });

  // Silent push from the server. The task's promise is what keeps iOS from
  // suspending the app, so it must resolve only when the sync is done.
  TaskManager.defineTask(SYNC_WAKE_TASK, async () => {
    try {
      await runHeadlessSync('push');
    } catch (e) {
      console.error('[BackgroundHealthSync] push wake failed:', e);
    }
  });

  if (Platform.OS === 'ios') {
    /**
     * REACT-FREE, at module scope: runs on every bundle boot, including a
     * launch with no screen. Nothing here waits on the network or on Auth
     * before it subscribes; the switch comes from the phone's copy.
     */
    let lastRun = 0;
    void (async () => {
      try {
        const enabled = await AsyncStorage.getItem(HEALTH_BG_ENABLED_KEY);
        // No copy yet (first launch after this update): the foreground path
        // writes one within seconds. '0' = the member turned sync off.
        if (enabled === '0') return;

        // The launch is the signal. Do not wait for an observer to fire.
        if (launchedInBackground) {
          lastRun = Date.now();
          void runHeadlessSync('bg-launch').catch(() => {});
        }

        const HS = await import('./healthService');
        await HS.setupBackgroundObservers(() => {
          const now = Date.now();
          if (now - lastRun < 60_000) return; // debounce bursts of HK changes
          lastRun = now;
          void runHeadlessSync('hk-observer').catch(() => {});
        });
        console.log('[BackgroundHealthSync] headless HK observers registered');
      } catch (e) {
        console.warn('[BackgroundHealthSync] headless observer setup failed:', e);
      }
    })();
  }
}

/** Register the background wakes (idempotent). Call once on app start. */
export async function registerBackgroundHealthSync(): Promise<void> {
  if (isExpoGo || Platform.OS === 'web') return;
  // ANDROID: off until Health Connect sync works. The periodic task has never
  // synced anything there (healthBg.lastSynced false on every wake), and the
  // sign-out diagnostic (10/26, Regmong) caught the session vanishing at the
  // exact second this task ran headless: storage intact, auth key present at
  // boot, Firebase restored signed-out. Headless Firebase init + the foreground
  // launch in the same process is the prime suspect. iOS is unaffected.
  if (Platform.OS === 'android') {
    await unregisterBackgroundHealthSync();
    return;
  }
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status === BackgroundTask.BackgroundTaskStatus.Restricted) {
      console.log('[BackgroundHealthSync] background tasks restricted by OS');
    } else {
      await BackgroundTask.registerTaskAsync(BACKGROUND_HEALTH_SYNC_TASK, { minimumInterval: 15 });
      console.log('[BackgroundHealthSync] registered');
    }
  } catch (e) {
    console.warn('[BackgroundHealthSync] register failed:', e);
  }
  // Silent-push wake. Needs the remote-notification background mode, which
  // ships in build 41+. On older builds this throws and nothing changes.
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Notifications = require('expo-notifications');
    if (!(await TaskManager.isTaskRegisteredAsync(SYNC_WAKE_TASK))) {
      await Notifications.registerTaskAsync(SYNC_WAKE_TASK);
    }
  } catch (e) {
    console.log('[BackgroundHealthSync] push wake not available on this build:', String(e));
  }
}

export async function unregisterBackgroundHealthSync(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (await TaskManager.isTaskRegisteredAsync(BACKGROUND_HEALTH_SYNC_TASK)) {
      await BackgroundTask.unregisterTaskAsync(BACKGROUND_HEALTH_SYNC_TASK);
    }
  } catch {
    /* non-fatal */
  }
}
