import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db } from '../firebase/firebase';

export type HealthSettings = {
  syncWorkouts: boolean;
  syncCalories: boolean;
  syncWeight: boolean;
  lastSyncAt?: unknown; // Firestore Timestamp
  healthKitAuthorized?: boolean;
  googleFitAuthorized?: boolean;
};

const DEFAULT_SETTINGS: HealthSettings = {
  syncWorkouts: false,
  syncCalories: false,
  syncWeight: false,
};

/**
 * The three sync switches, mirrored to the phone. A background wake has a few
 * seconds: it must not spend them on a network read to learn that sync is on.
 * HEALTH_BG_ENABLED_KEY is the same answer with no uid, readable before
 * Firebase Auth has restored.
 */
export const HEALTH_BG_ENABLED_KEY = 'healthBg:enabled';
const cacheKey = (uid: string) => `healthSettings:${uid}`;

function rememberSettings(uid: string, s: HealthSettings): void {
  const on = s.syncWorkouts || s.syncCalories || s.syncWeight;
  void AsyncStorage.multiSet([
    [cacheKey(uid), JSON.stringify({ syncWorkouts: s.syncWorkouts, syncCalories: s.syncCalories, syncWeight: s.syncWeight })],
    [HEALTH_BG_ENABLED_KEY, on ? '1' : '0'],
  ]).catch(() => {});
}

/** Settings for a background wake: the phone's copy first, the network only without one. */
export async function getHealthSettingsFast(uid: string): Promise<HealthSettings> {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(uid));
    if (raw) {
      const c = JSON.parse(raw);
      return { syncWorkouts: c.syncWorkouts === true, syncCalories: c.syncCalories === true, syncWeight: c.syncWeight === true };
    }
  } catch {
    /* fall through to the network */
  }
  return getHealthSettings(uid);
}

/**
 * Subscribe to user's health settings
 */
export function subscribeHealthSettings(
  uid: string,
  onChange: (settings: HealthSettings | null) => void,
  onError?: (err: unknown) => void,
) {
  return onSnapshot(
    doc(db, 'users', uid, 'healthSettings', 'settings'),
    (snap) => {
      if (!snap.exists()) {
        rememberSettings(uid, DEFAULT_SETTINGS);
        onChange(DEFAULT_SETTINGS);
        return;
      }
      const data = snap.data() as any;
      const next: HealthSettings = {
        syncWorkouts: data.syncWorkouts ?? false,
        syncCalories: data.syncCalories ?? false,
        syncWeight: data.syncWeight ?? false,
        lastSyncAt: data.lastSyncAt ?? null,
        healthKitAuthorized: data.healthKitAuthorized ?? false,
        googleFitAuthorized: data.googleFitAuthorized ?? false,
      };
      rememberSettings(uid, next);
      onChange(next);
    },
    onError,
  );
}

/** One-shot read of a user's health settings (for headless/background use). */
export async function getHealthSettings(uid: string): Promise<HealthSettings> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'healthSettings', 'settings'));
    if (!snap.exists()) return DEFAULT_SETTINGS;
    const data = snap.data() as any;
    const next: HealthSettings = {
      syncWorkouts: data.syncWorkouts ?? false,
      syncCalories: data.syncCalories ?? false,
      syncWeight: data.syncWeight ?? false,
      lastSyncAt: data.lastSyncAt ?? null,
      healthKitAuthorized: data.healthKitAuthorized ?? false,
      googleFitAuthorized: data.googleFitAuthorized ?? false,
    };
    rememberSettings(uid, next);
    return next;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/**
 * Update user's health settings
 */
export async function updateHealthSettings(
  uid: string,
  settings: Partial<HealthSettings>,
): Promise<void> {
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (settings.syncWorkouts !== undefined) patch.syncWorkouts = settings.syncWorkouts;
  if (settings.syncCalories !== undefined) patch.syncCalories = settings.syncCalories;
  if (settings.syncWeight !== undefined) patch.syncWeight = settings.syncWeight;
  if (settings.lastSyncAt !== undefined) patch.lastSyncAt = settings.lastSyncAt;
  if (settings.healthKitAuthorized !== undefined) patch.healthKitAuthorized = settings.healthKitAuthorized;
  if (settings.googleFitAuthorized !== undefined) patch.googleFitAuthorized = settings.googleFitAuthorized;

  await setDoc(doc(db, 'users', uid, 'healthSettings', 'settings'), patch, { merge: true });
}
