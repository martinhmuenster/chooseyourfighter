"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BattleStateView, TurnEvent, TurnResultView } from "@/lib/battle-engine";

type BattleAction = { type: "move"; text: string } | { type: "switch"; toSlot: number };

// How long each beat of a turn is held on screen. Short enough not to drag,
// long enough to read one line and watch a bar move.
const BEAT_MS = 850;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useBattle(battleId: string) {
  const [state, setState] = useState<BattleStateView | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The beats of the turn currently being played back, revealed one at a time.
  const [playback, setPlayback] = useState<TurnEvent[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  // Bumped on unmount and on every new submit so an in-flight playback stops
  // rather than writing state for a turn the player has moved on from.
  const playbackId = useRef(0);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/battles/${battleId}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error ?? `Request failed (${res.status})`);
        return;
      }
      setState(await res.json());
      setError(null);
    } catch {
      setError("Network error");
    } finally {
      setIsLoading(false);
    }
  }, [battleId]);

  useEffect(() => {
    // Fetch-on-mount: setIsLoading(true) runs synchronously before the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
  }, [refresh]);

  const submit = useCallback(
    async (action: BattleAction) => {
      setIsSubmitting(true);
      const runId = ++playbackId.current;
      try {
        const res = await fetch(`/api/battles/${battleId}/actions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? `Request failed (${res.status})`);
          return;
        }
        const result: TurnResultView = await res.json();
        setError(null);

        const events = result.events ?? [];
        if (events.length === 0) {
          setState(result);
          return;
        }

        // Reveal the turn one beat at a time. The final state is applied only
        // once the last beat has played, so HP bars and the log stay in step.
        setIsPlaying(true);
        setPlayback([]);
        setIsSubmitting(false);
        for (const event of events) {
          if (playbackId.current !== runId) return;
          setPlayback((shown) => [...shown, event]);
          await sleep(BEAT_MS);
        }
        if (playbackId.current !== runId) return;
        setState(result);
        setPlayback([]);
        setIsPlaying(false);
      } catch {
        setError("Network error");
      } finally {
        if (playbackId.current === runId) setIsSubmitting(false);
      }
    },
    [battleId]
  );

  const submitMove = useCallback((text: string) => submit({ type: "move", text }), [submit]);
  const submitSwitch = useCallback((toSlot: number) => submit({ type: "switch", toSlot }), [submit]);

  // Stop a playback that outlives the component.
  useEffect(() => () => { playbackId.current++; }, []);

  // While a turn is playing, the board shows the beat that has just landed
  // rather than the end-of-turn state, so the order of operations is visible.
  const latestBeat = playback[playback.length - 1];
  const displayState = state && latestBeat ? applyBeat(state, latestBeat) : state;

  // A turn that has already resolved server-side must not accept another
  // action until the player has seen it play out.
  const isBusy = isSubmitting || isPlaying;
  const isBattleOver = state != null && state.status !== "in_progress";
  const needsSwitch = !isPlaying && (state?.sideA.needsSwitch ?? false);

  return {
    state: displayState,
    isLoading,
    isSubmitting: isBusy,
    isPlaying,
    playback,
    error,
    submitMove,
    submitSwitch,
    isBattleOver,
    needsSwitch,
    refresh,
  };
}

// Rebuilds the board as it stood immediately after one beat: the active
// fighters' HP and which slot is out, with everything else left at the
// end-of-turn state. Faint styling is derived from the stepped HP so a
// fighter greys out on the beat it actually drops.
function applyBeat(state: BattleStateView, event: TurnEvent): BattleStateView {
  const patchSide = (side: BattleStateView["sideA"], key: "A" | "B") => ({
    ...side,
    activeSlot: event.activeSlot[key],
    fighters: side.fighters.map((f) => {
      if (f.slot !== event.activeSlot[key]) return f;
      const currentHp = Math.max(0, Math.min(f.maxHp, event.activeHp[key]));
      return {
        ...f,
        currentHp,
        hpPercent: f.maxHp > 0 ? Math.round((currentHp / f.maxHp) * 100) : 0,
        fainted: currentHp <= 0,
      };
    }),
  });
  return { ...state, sideA: patchSide(state.sideA, "A"), sideB: patchSide(state.sideB, "B") };
}
