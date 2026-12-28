import { useEffect, useMemo, useState } from 'react';

import { subscribeGroupChallenge, type GroupChallenge } from '../services/challenges';
import { subscribeGroupMemberUids } from '../services/leaderboard';
import { subscribePublicUsers, type PublicUser } from '../services/publicUsers';
import { subscribeWeekSignatures } from '../services/signatures';
import { subscribeMyCanSeeUids } from '../services/visibility';
import { friendlyNameFromDisplayName } from '../utils/formatters';
import { NEW_YEAR } from '../viewmodels/newYear';

export type Seat = { uid: string; name: string; photoURL: string | null; locked: boolean };

/** Everyone else in the group and who has locked in January. */
export function useJanuarySeats(groupId: string | null, uid: string) {
  const [members, setMembers] = useState<string[]>([]);
  const [canSee, setCanSee] = useState<Set<string>>(new Set());
  const [people, setPeople] = useState<Record<string, PublicUser>>({});
  const [signed, setSigned] = useState<Set<string>>(new Set());
  const [challenge, setChallenge] = useState<GroupChallenge | null>(null);

  useEffect(() => (uid ? subscribeMyCanSeeUids(uid, setCanSee) : undefined), [uid]);
  useEffect(() => {
    if (!groupId) return;
    const subs = [
      subscribeGroupMemberUids(groupId, setMembers),
      subscribeWeekSignatures(groupId, NEW_YEAR.commitId, setSigned, () => {}),
      subscribeGroupChallenge(groupId, setChallenge, () => {}),
    ];
    return () => subs.forEach((f) => f());
  }, [groupId]);

  const others = useMemo(() => members.filter((m) => m !== uid), [members, uid]);
  const visible = others.filter((m) => canSee.has(m)).sort().join(',');
  useEffect(() => (uid ? subscribePublicUsers([uid, ...(visible ? visible.split(',') : [])], setPeople) : undefined), [uid, visible]);

  const seats: Seat[] = others
    .map((m) => ({
      uid: m,
      name: people[m]?.displayName ? friendlyNameFromDisplayName(people[m]!.displayName, m) : 'Teammate',
      photoURL: people[m]?.photoURL ?? null,
      locked: signed.has(m),
    }))
    .sort((a, b) => Number(b.locked) - Number(a.locked) || a.name.localeCompare(b.name));
  const me = { name: people[uid]?.displayName ?? 'You', photoURL: people[uid]?.photoURL ?? null };
  return { seats, me, inLockdown: challenge?.status === 'active' && String(challenge.eventId ?? '').startsWith('lockdown-2027') };
}
