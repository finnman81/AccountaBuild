import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/**
 * Ask iOS for time to finish (UIApplication.beginBackgroundTask, ~30 s).
 *
 * WHY: a HealthKit wake hands the change to JS and tells iOS "done" in the
 * same breath, so iOS may suspend the app before the sync has written
 * anything. The sync then finished whenever the member next opened the app:
 * the 16-hour median of 2026-11-20.
 *
 * The native half is the local module modules/ab-background-time. Builds
 * before 41 do not have it: everything here is then a no-op.
 */
type Native = {
  begin(name: string): Promise<number>;
  end(id: number): Promise<void>;
  remaining(): Promise<number>;
};

const native: Native | null = Platform.OS === 'ios' ? requireOptionalNativeModule<Native>('AbBackgroundTime') : null;

export const hasBackgroundTime = native != null;

export function holdBackgroundTime(name: string): { end: () => void; remaining: () => Promise<number | null> } {
  if (!native) return { end: () => {}, remaining: async () => null };
  const id = native.begin(name).catch(() => 0);
  return {
    end: () => {
      void id.then((n) => (n ? native.end(n) : undefined)).catch(() => {});
    },
    /** Seconds iOS still allows. Huge while the app is on screen: reported as -1. */
    remaining: async () => {
      try {
        const s = await native.remaining();
        return Number.isFinite(s) && s < 100000 ? Math.round(s) : -1;
      } catch {
        return null;
      }
    },
  };
}
