import { doc, onSnapshot } from 'firebase/firestore';

import { db } from '../firebase/firebase';

/**
 * An app-wide challenge every group can join with one tap (January Lockdown).
 * Lives in config/app.featuredChallenge, so it is switched on, reworded or
 * pulled with a Firestore write: no build, no OTA.
 *
 * Joining just sets the group's normal challenge (services/challenges.ts)
 * with `eventId`, so standings, the start and end pushes and the Today row
 * all come from the existing challenge machinery.
 */
export type FeaturedChallenge = {
  id: string;
  name: string;
  /** Monday the challenge starts (YYYY-MM-DD). */
  startYmd: string;
  durationWeeks: number;
  /** First day the Today card shows. */
  showFromYmd: string;
  /** Last day a group can join. */
  joinUntilYmd: string;
  /** One line under the title. */
  blurb?: string;
};

function isValid(f: any): f is FeaturedChallenge {
  return (
    !!f &&
    typeof f.id === 'string' &&
    typeof f.name === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(f.startYmd)) &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(f.showFromYmd)) &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(f.joinUntilYmd)) &&
    Number(f.durationWeeks) >= 1
  );
}

export function subscribeFeaturedChallenge(onChange: (f: FeaturedChallenge | null) => void): () => void {
  return onSnapshot(
    doc(db, 'config', 'app'),
    (snap) => {
      const f = snap.exists() ? (snap.data() as any)?.featuredChallenge : null;
      onChange(isValid(f) ? { ...f, durationWeeks: Math.round(Number(f.durationWeeks)) } : null);
    },
    () => onChange(null),
  );
}

/** Is the join window open today? */
export function featuredOpen(f: FeaturedChallenge | null, today: string): f is FeaturedChallenge {
  return !!f && today >= f.showFromYmd && today <= f.joinUntilYmd;
}
