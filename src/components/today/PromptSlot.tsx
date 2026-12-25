import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

/**
 * One prompt at a time on Today.
 *
 * Each prompt card decides for itself whether it applies, and several often
 * did at once: notifications, setup, a challenge and vacation stacked into a
 * page of asks. Now each asks for the slot with a priority (lower wins) and
 * only the winner draws. When the winner is done or put off, the slot stays
 * empty until the app is next opened: saying "Not now" must not be answered
 * with another ask.
 */
type Slot = { claim: (id: string, priority: number, wants: boolean) => void; winner: string | null };

const Ctx = createContext<Slot | null>(null);
const SETTLE_MS = 700; // let every card load its own state before picking
const MAX_WAIT_MS = 6000; // offline, `ready` may never come

/** `ready`: the server data the prompts depend on has arrived. Picking before then lets a lesser prompt win. */
export function PromptSlotProvider({ ready, children }: { ready: boolean; children: React.ReactNode }) {
  const wants = useRef(new Map<string, number>()).current;
  const [winner, setWinner] = useState<string | null>(null);
  const open = useRef(false);
  const used = useRef<string | null>(null);

  const pick = useCallback(() => {
    if (!open.current) return;
    if (!used.current) used.current = [...wants.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] ?? null;
    setWinner(used.current && wants.has(used.current) ? used.current : null);
  }, [wants]);

  useEffect(() => {
    const t = setTimeout(() => {
      open.current = true;
      pick();
    }, ready ? SETTLE_MS : MAX_WAIT_MS);
    return () => clearTimeout(t);
  }, [pick, ready]);

  const claim = useCallback((id: string, priority: number, want: boolean) => {
    if (want) wants.set(id, priority);
    else wants.delete(id);
    pick();
  }, [wants, pick]);

  const value = useMemo(() => ({ claim, winner }), [claim, winner]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** True when this card may draw. Outside a provider a card just follows `wants`. */
export function usePromptSlot(id: string, priority: number, wants: boolean): boolean {
  const slot = useContext(Ctx);
  const claim = slot?.claim;
  useEffect(() => claim?.(id, priority, wants), [claim, id, priority, wants]);
  useEffect(() => () => claim?.(id, priority, false), [claim, id, priority]);
  return wants && (!slot || slot.winner === id);
}
