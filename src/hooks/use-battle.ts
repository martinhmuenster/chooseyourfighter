"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BattleAction, BattleStateView, EventBatch, Side, TurnEvent } from "@/lib/battle-types";
import { otherSide } from "@/lib/battle-types";
import { api } from "@/lib/client/api";
import { loadIdentity, type BattleIdentity } from "@/lib/client/battle-identity";
import { readBattleStream } from "@/lib/client/battle-stream";

// How long each beat of a turn is held on screen. Short enough not to drag,
// long enough to read one line and watch a bar move.
const BEAT_MS = 900;

// News arrives over a server-sent event stream (see the stream route). These
// are the fallback: how soon to poll after a stream fails (backing off on
// repeated failures, up to the cap), and how often a hidden tab, which
// holds no stream open, checks in.
const POLL_MS = 2500;
const POLL_MAX_MS = 10_000;
const POLL_HIDDEN_MS = 6000;

// In a two-player battle every viewer starts a fresh batch this long after
// the server wrote it (in server time). The player whose action resolved
// the turn has the batch in their own response at once; the other side's
// stream needs up to one server check plus the round trip. Waiting a fixed
// lead after the write puts both on the same beat at the same moment.
const SYNC_LEAD_MS = 800;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A server response that still has beats to show: the batches are played
// first, and only then does the settled state land. `align` holds playback
// to the shared start time (two-player battles only: against the AI there is
// nobody to keep in step, so it would only add lag).
type Pending = { batches: EventBatch[]; state: BattleStateView; align: boolean };

export function useBattle(battleId: string) {
  const [identity, setIdentity] = useState<BattleIdentity | null>(null);
  const [state, setState] = useState<BattleStateView | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The battle does not exist (a stale link, or a database that was reseeded),
  // as opposed to a load that merely failed.
  const [notFound, setNotFound] = useState(false);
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
  // serverTime of the newest view applied. A response built earlier than one
  // already shown (a stream frame or poll that was in flight while this
  // player's own action went through) must not put the old board back: that
  // is what re-enabled the move buttons after a move had been chosen.
  const newestView = useRef(0);
  // Server clock minus this client's clock, from the latest response, so a
  // batch's server timestamp can be read on the local clock. Off by the
  // one-way latency, which every viewer shares roughly equally.
  const serverOffset = useRef(0);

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

  // The turn number of the settled board, sent with every action so the
  // server can refuse a choice made on a board that has since moved on.
  const turnRef = useRef(0);
  useEffect(() => {
    if (state) turnRef.current = state.turnNumber;
  }, [state]);

  const drain = useCallback(async () => {
    if (draining.current) return;
    draining.current = true;
    setIsPlaying(true);
    try {
      while (queue.current.length) {
        const item = queue.current.shift()!;
        for (const batch of item.batches) {
          if (item.align) {
            const wait = batch.createdAt + SYNC_LEAD_MS - (Date.now() + serverOffset.current);
            // Capped, so a skewed clock can never stall the board.
            if (wait > 0) await sleep(Math.min(wait, SYNC_LEAD_MS));
            if (!alive.current) return;
          }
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
      if (typeof next.serverTime === "number") serverOffset.current = next.serverTime - Date.now();
      const fresh = next.batches.filter((b) => b.id > cursor.current);
      cursor.current = Math.max(cursor.current, next.latestBatchId, ...fresh.map((b) => b.id));
      const stale = next.serverTime < newestView.current;
      newestView.current = Math.max(newestView.current, next.serverTime);
      if (fresh.length === 0) {
        if (stale) return;
        // Nothing to play. If a turn is mid-playback this response is stale
        // relative to what is queued, so leave the settled state alone.
        if (!draining.current) setState(next);
        return;
      }
      queue.current.push({ batches: fresh, state: next, align: next.mode === "pvp" });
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
      setNotFound(result.status === 404);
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

  // Stay connected while the battle can still change. The stream stays open
  // through playback and submits too: `ingest` queues whatever it brings and
  // drops what it has already seen, so news is never held back waiting for
  // an animation to finish. A hidden tab drops its stream and polls slowly;
  // a failed stream falls back to a poll and retries with a backoff.
  const live = state != null && (state.status === "in_progress" || state.status === "waiting_for_opponent");
  useEffect(() => {
    if (!live) return;
    let stopped = false;
    let current: AbortController | null = null;
    let wake: (() => void) | null = null;
    // A sleep that a visibility change cuts short.
    const nap = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(done, ms);
        function done() {
          clearTimeout(timer);
          wake = null;
          resolve();
        }
        wake = done;
      });
    const onVisibility = () => {
      if (document.visibilityState === "visible") wake?.();
      else current?.abort();
    };
    document.addEventListener("visibilitychange", onVisibility);

    void (async () => {
      let failures = 0;
      while (!stopped) {
        if (document.visibilityState !== "visible") {
          await nap(POLL_HIDDEN_MS);
          if (!stopped) await poll();
          continue;
        }
        current = new AbortController();
        const outcome = await readBattleStream(
          `/api/battles/${battleId}/stream?after=${cursor.current}`,
          token,
          ingest,
          current.signal
        );
        current = null;
        if (stopped) return;
        if (outcome === "failed") {
          failures++;
          await poll();
          await nap(Math.min(POLL_MS * failures, POLL_MAX_MS));
        } else {
          failures = 0;
        }
      }
    })();

    return () => {
      stopped = true;
      current?.abort();
      wake?.();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [live, battleId, token, ingest, poll]);

  const submit = useCallback(
    async (action: BattleAction) => {
      if (!token) {
        setError("You are watching this battle, not playing in it.");
        return;
      }
      setIsSubmitting(true);
      const result = await api<BattleStateView>(`/api/battles/${battleId}/actions`, {
        body: { ...action, forTurn: turnRef.current },
        token,
      });
      if (!alive.current) return;
      if (!result.ok) {
        const benign = result.status === 409 && ["resolving", "stale_turn", "already_chosen"].includes(result.error);
        setError(benign ? null : result.error);
        // The board this choice was made on is out of date: show the real one.
        if (benign && result.error !== "resolving") void poll();
      } else {
        setError(null);
        ingest(result.body);
      }
      setIsSubmitting(false);
    },
    [battleId, token, ingest, poll]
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
    notFound,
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
