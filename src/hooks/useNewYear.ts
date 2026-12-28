import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { DEFAULT_TZ, yyyyMmDdInTz } from '../mmr/time';
import { navigateToNewYear } from '../navigation/navigationRef';
import { newYearFor } from '../services/newYear';
import { NEW_YEAR, newYearOpen } from '../viewmodels/newYear';
import { todayYYYYMMDD } from '../utils/dates';

const waiting = new Set<() => void>();

/** The flow is over (or they left it): the weekly report and the news may show now. */
export function releaseNewYear(): void {
  waiting.forEach((f) => f());
}

/** Monday has to have come both for the season (ET) and where the member is. */
const openNow = () => newYearOpen(yyyyMmDdInTz(new Date(), DEFAULT_TZ)) && todayYYYYMMDD() >= NEW_YEAR.fromYmd;

/**
 * Opens the January 4 flow once. True while it may still be on screen, so the
 * other Monday pop-ups wait their turn.
 */
export function useNewYearHold(uid: string | undefined): boolean {
  const [held, setHeld] = useState(openNow);

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    let busy = false;
    let settled = false; // shown, or not for them: once per session
    const release = () => { if (alive) setHeld(false); };
    waiting.add(release);
    const check = () => {
      if (busy || settled || !openNow()) return;
      busy = true;
      setHeld(true);
      newYearFor(uid)
        .then((version) => {
          if (!alive) return;
          settled = true;
          if (version) navigateToNewYear({ version });
          else release();
        })
        .catch(release) // offline: try again the next time the app comes forward
        .finally(() => { busy = false; });
    };
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => {
      alive = false;
      waiting.delete(release);
      sub.remove();
    };
  }, [uid]);

  return held;
}
