import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';

/**
 * Apple's own rating sheet, asked right after a win.
 *
 * It must be the system sheet: App Store rules don't allow a home-made
 * "rate us" pop-up. The native module ships with the next build. On every
 * build before that `requireOptionalNativeModule` returns null and this does
 * nothing, so the code is safe to send by OTA. (Don't import
 * expo-store-review itself: it throws at load where the module is missing.)
 *
 * iOS shows the sheet at most 3 times a year and never says whether it did,
 * so the gap here is what keeps us from wasting an ask.
 */
type StoreReviewModule = { isAvailableAsync?: () => Promise<boolean>; requestReview?: () => Promise<void> };

const KEY = 'ratingAskedAt';
const GAP_MS = 120 * 24 * 60 * 60 * 1000;

let asking = false;

export async function askForRatingAfterWin(): Promise<void> {
  if (asking) return;
  asking = true;
  try {
    const mod = requireOptionalNativeModule<StoreReviewModule>('ExpoStoreReview');
    if (!mod?.requestReview) return;
    const last = Number(await AsyncStorage.getItem(KEY)) || 0;
    if (Date.now() - last < GAP_MS) return;
    if (mod.isAvailableAsync && !(await mod.isAvailableAsync())) return;
    // Let the screen that celebrated the win finish closing first.
    await new Promise((r) => setTimeout(r, 900));
    await mod.requestReview();
    await AsyncStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* a rating is never worth an error */
  } finally {
    asking = false;
  }
}
