"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BattleAction, BattleStateView, EventBatch, Side, TurnEvent } from "@/lib/battle-types";
import { otherSide } from "@/lib/battle-types";
import { api } from "@/lib/client/api";
import { loadIdentity, type BattleIdentity } from "@/lib/client/battle-identity";

// How long each beat of a turn is held on screen. Short enough not to drag,
// long enough to read one line and watch a bar move.
const BEAT_MS = 900;

// How often a waiting client asks the server for news. A battle waiting on a
// human choosing a move is idle most of the time, so this is deliberately
// lazy, and lazier still when the tab is hidden.
const POLL_MS = 2500;
const POLL_HIDDEN_MS = 6000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A server response that still has beats to show: the batches are played
// first, and only then does the settled state land.
type Pending = { batches: EventBatch[]; state: BattleStateView };

export function useBattle(battleId: string) {
  const [identity, setIdentity] = useState<BattleIdentity | null>(null);
  const [state, setState] = useState<BattleStateView | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The beats of the batch currently being played back, revealed one at a time.
  const [playback, setPlayback] = useState<TurnEvent[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  // A monotonically increasing counter so the same animation can fire twice
  // in a row (two hits on the same fighter) and still restart.
  const [beatSerial, setBeatSerial] = useState(0);
  // The id of the newest batch that has finished playing: the log shows
  // history up to here, plus the partial batch in `playback`.
  const [playedBatchId, setPlayedBatchId] = useState(0);
  // The turn number of the batch in `playback`, so the log can file its beats
  // under the right heading while they land.
  const [playbackTurn, setPlaybackTurn] = useState<number | null>(null);

  // The id of the newest batch this client has taken in (queued for playback
  // or already shown); anything newer is news. Advanced on arrival, not after
  // playback, so a poll that lands mid-turn cannot queue the same batch twice.
  const cursor = useRef(0);
  const queue = useRef<Pending[]>([]);
  const draining = useRef(false);
  // Bumped on unmount so a playback in flight stops writing state.
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    // Reading localStorage has to wait for the client.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIdentity(loadIdentity(battleId));
    return () => {
      alive.current = false;
    };
  }, [battleId]);

  const token = identity?.token ?? null;

  const drain = useCallback(async () => {
    if (draining.current) return;
    draining.current = true;
    setIsPlaying(true);
    try {
      while (queue.current.length) {
        const item = queue.current.shift()!;
        for (const batch of item.batches) {
          setPlayback([]);
          setPlaybackTurn(batch.turnNumber);
          for (const event of batch.events) {
            if (!alive.current) return;
            setPlayback((shown) => [...shown, event]);
            setBeatSerial((n) => n + 1);
            await sleep(BEAT_MS);
          }
          if (!alive.current) return;
          // Promote the batch to settled history before the next one starts,
          // so the log never blanks between batches.
          setState((current) =>
            current && !current.history.some((b) => b.id === batch.id)
              ? { ...current, history: [...current.history, batch] }
              : current
          );
          setPlayedBatchId(batch.id);
          setPlayback([]);
        }
        if (!alive.current) return;
        setState(item.state);
      }
    } finally {
      draining.current = false;
      if (alive.current) setIsPlaying(false);
    }
  }, []);

  // Every server response goes through here, whether it came from a poll or
  // from the player's own action.
  const ingest = useCallback(
    (next: BattleStateView) => {
      const fresh = next.batches.filter((b) => b.id > cursor.current);
      cursor.current = Math.max(cursor.current, next.latestBatchId, ...fresh.map((b) => b.id));
      if (fresh.length === 0) {
        // Nothing to play. If a turn is mid-playback this response is stale
        // relative to what is queued, so leave the settled state alone.
        if (!draining.current) setState(next);
        return;
      }
      queue.current.push({ batches: fresh, state: next });
      void drain();
    },
    [drain]
  );

  const load = useCallback(async () => {
    setIsLoading(true);
    const result = await api<BattleStateView>(`/api/battles/${battleId}`, { token });
    if (!alive.current) return;
    if (!result.ok) {
      setError(result.error);
    } else {
      // History is not replayed on arrival: start from where the battle is.
      cursor.current = result.body.latestBatchId;
      setPlayedBatchId(result.body.latestBatchId);
      setState({ ...result.body, batches: [] });
      setError(null);
    }
    setIsLoading(false);
  }, [battleId, token]);

  useEffect(() => {
    if (identity === null && loadIdentity(battleId)) return; // identity still resolving
    // Fetch-on-mount: setIsLoading(true) runs synchronously before the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, identity, battleId]);

  const poll = useCallback(async () => {
    const result = await api<BattleStateView>(`/api/battles/${battleId}?after=${cursor.current}`, { token });
    if (!alive.current || !result.ok) return;
    ingest(result.body);
  }, [battleId, token, ingest]);

  // Poll while the battle can still change and nothing is being shown.
  const live = state != null && (state.status === "in_progress" || state.status === "waiting_for_opponent");
  useEffect(() => {
    if (!live || isPlaying || isSubmitting) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await poll();
        if (!stopped) schedule();
      }, document.visibilityState === "visible" ? POLL_MS : POLL_HIDDEN_MS);
    };
    // Coming back to the tab should show the latest state at once, not after
    // the slow background interval runs out.
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void poll().then(() => {
          if (!stopped) schedule();
        });
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [live, isPlaying, isSubmitting, poll]);

  const submit = useCallback(
    async (action: BattleAction) => {
      if (!token) {
        setError("You are watching this battle, not playing in it.");
        return;
      }
      setIsSubmitting(true);
      const result = await api<BattleStateView>(`/api/battles/${battleId}/actions`, { body: action, token });
      if (!alive.current) return;
      if (!result.ok) {
        setError(result.status === 409 && result.error === "resolving" ? null : result.error);
      } else {
        setError(null);
        ingest(result.body);
      }
      setIsSubmitting(false);
    },
    [battleId, token, ingest]
  );

  const submitMove = useCallback((text: string) => submit({ type: "move", text }), [submit]);
  const submitSwitch = useCallback((toSlot: number) => submit({ type: "switch", toSlot }), [submit]);

  // While a turn is playing, the board shows the beat that has just landed
  // rather than the end-of-turn state, so the order of operations is visible.
  const latestBeat = playback[playback.length - 1];
  const displayState = state && latestBeat ? applyBeats(state, playback) : state;
  // Settled history: batches this client has fully played. A batch that is
  // queued but not yet shown must not appear in the log ahead of its beats.
  const history = state ? state.history.filter((b) => b.id <= playedBatchId) : [];

  const mySide: Side = state?.you ?? identity?.side ?? "A";
  const theirSide = otherSide(mySide);
  const isSpectator = state != null && state.you === null;
  const isBattleOver = state != null && state.status !== "in_progress" && state.status !== "waiting_for_opponent";
  const needsSwitch = !isPlaying && (state?.[mySide === "A" ? "sideA" : "sideB"].needsSwitch ?? false);
  const opponentNeedsSwitch = !isPlaying && (state?.[theirSide === "A" ? "sideA" : "sideB"].needsSwitch ?? false);
  const hasChosen = !isPlaying && (state?.pending[mySide] ?? false);

  return {
    state: displayState,
    settledState: state,
    token,
    isLoading,
    // A turn that has already resolved server-side must not accept another
    // action until the player has seen it play out.
    isBusy: isSubmitting || isPlaying,
    isPlaying,
    playback,
    playbackTurn,
    history,
    latestBeat: latestBeat ?? null,
    beatSerial,
    error,
    mySide,
    theirSide,
    isSpectator,
    isBattleOver,
    needsSwitch,
    opponentNeedsSwitch,
    hasChosen,
    submitMove,
    submitSwitch,
    refresh: load,
  };
}

// Rebuilds the board as it stood immediately after the latest beat: the
// active fighters' HP and which slot is out, plus their condition lists from
// the most recent beat in this batch that changed them, with everything else
// left at the pre-turn state. Faint styling is derived from the stepped HP so
// a fighter greys out on the beat it actually drops, a condition badge
// appears on the beat that inflicted it, and the field changes on the beat
// of the move that set it. A snapshot is applied to the slot
// that was active when it was taken: a fighter sent out later in the same
// batch arrives with no conditions, which the pre-turn state already says.
function applyBeats(state: BattleStateView, playback: TurnEvent[]): BattleStateView {
  const event = playback[playback.length - 1];
  let snapshot: TurnEvent | undefined;
  let weather: TurnEvent | undefined;
  for (let i = playback.length - 1; i >= 0 && !(snapshot && weather); i--) {
    if (!snapshot && playback[i].statuses) snapshot = playback[i];
    if (!weather && playback[i].environment !== undefined) weather = playback[i];
  }
  const patchSide = (side: BattleStateView["sideA"], key: Side) => ({
    ...side,
    activeSlot: event.activeSlot[key],
    fighters: side.fighters.map((f) => {
      let patched = f;
      if (snapshot?.statuses && f.slot === snapshot.activeSlot[key]) {
        patched = { ...patched, statuses: snapshot.statuses[key] };
      }
      if (f.slot !== event.activeSlot[key]) return patched;
      const currentHp = Math.max(0, Math.min(f.maxHp, event.activeHp[key]));
      return {
        ...patched,
        currentHp,
        hpPercent: f.maxHp > 0 ? Math.round((currentHp / f.maxHp) * 100) : 0,
        fainted: currentHp <= 0,
      };
    }),
  });
  return {
    ...state,
    sideA: patchSide(state.sideA, "A"),
    sideB: patchSide(state.sideB, "B"),
    // The weather changes on the beat that set or ended it.
    ...(weather ? { environment: weather.environment ?? null } : {}),
  };
}
