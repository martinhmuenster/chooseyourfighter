"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FighterCard } from "./FighterCard";
import { DRAFT_GRID_SIZE, DRAFT_GRID_SIZE_MOBILE, TEAM_SIZE } from "@/lib/constants";
import { api } from "@/lib/client/api";

import type { PoolFighter } from "./FighterCard";

const button =
  "font-pixel text-[10px] border-2 px-4 py-2.5 transition disabled:cursor-not-allowed disabled:opacity-30 active:translate-y-px";

// The team picker used by both the creator and the joiner: the curated pool
// plus any fighter the player invents on the spot. Reports the picked ids up;
// the parent decides what to do with them.
export function DraftGrid({
  confirmLabel,
  busy,
  onConfirm,
}: {
  confirmLabel: string;
  busy?: boolean;
  onConfirm: (fighterIds: number[]) => void;
}) {
  const [pool, setPool] = useState<PoolFighter[] | null>(null);
  const [customFighters, setCustomFighters] = useState<PoolFighter[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [customName, setCustomName] = useState("");
  const [addingCustom, setAddingCustom] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  const [shuffling, setShuffling] = useState(false);

  useEffect(() => {
    api<{ fighters: PoolFighter[] }>("/api/fighters/pool").then((res) => {
      if (res.ok) setPool(res.body.fighters);
      else setError(res.error);
    });
  }, []);

  // Swap the grid for a random draw from every fighter in the database.
  // Fighters already picked stay where they are so a shuffle never loses a
  // choice; only the unpicked tiles change.
  async function shuffle() {
    if (!pool || shuffling) return;
    setShuffling(true);
    const pinned = pool.filter((f) => selected.includes(f.id));
    const res = await api<{ fighters: PoolFighter[] }>(
      `/api/fighters/random?count=${DRAFT_GRID_SIZE - pinned.length}&exclude=${selected.join(",")}`
    );
    if (res.ok) setPool([...pinned, ...res.body.fighters]);
    else setError(res.error);
    setShuffling(false);
  }

  function toggle(id: number) {
    setSelected((current) => {
      if (current.includes(id)) return current.filter((f) => f !== id);
      if (current.length >= TEAM_SIZE) return current;
      return [...current, id];
    });
  }

  async function addCustomFighter(e: FormEvent) {
    e.preventDefault();
    const name = customName.trim();
    if (!name || addingCustom) return;

    setAddingCustom(true);
    setCustomError(null);
    const res = await api<{ fighter: PoolFighter }>("/api/fighters", { body: { name } });
    if (!res.ok) {
      setCustomError(res.error);
    } else {
      const fighter = res.body.fighter;
      setCustomFighters((prev) => (prev.some((f) => f.id === fighter.id) ? prev : [...prev, fighter]));
      setSelected((current) => {
        if (current.includes(fighter.id) || current.length >= TEAM_SIZE) return current;
        return [...current, fighter.id];
      });
      setCustomName("");
    }
    setAddingCustom(false);
  }

  if (error) return <p className="text-red-400">{error}</p>;
  if (!pool) return <p className="font-pixel text-[10px] text-zinc-500">Loading fighters...</p>;

  const pick = (id: number) => {
    const i = selected.indexOf(id);
    return i === -1 ? undefined : i + 1;
  };

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="flex items-center gap-4">
        <p className="font-pixel text-[10px] text-zinc-400">
          Pick {TEAM_SIZE} fighters ({selected.length}/{TEAM_SIZE})
        </p>
        <button
          type="button"
          onClick={shuffle}
          disabled={shuffling}
          className={`${button} border-zinc-500 bg-zinc-900 px-3 py-1.5 text-zinc-300 hover:border-zinc-200 hover:text-white`}
        >
          {shuffling ? "..." : "Shuffle"}
        </button>
      </div>
      <div className="grid w-full grid-cols-3 gap-2 sm:w-auto sm:grid-cols-6 sm:gap-3">
        {pool.map((fighter, i) => {
          const isSelected = selected.includes(fighter.id);
          // Past the phone cut-off a tile is hidden below sm, unless it is
          // picked: a choice never vanishes. `contents` keeps the wrapper out
          // of the grid's layout.
          const phoneHidden = i >= DRAFT_GRID_SIZE_MOBILE && !isSelected;
          return (
            <div key={fighter.id} className={phoneHidden ? "hidden sm:contents" : "contents"}>
              <FighterCard
                fighter={fighter}
                selected={isSelected}
                pickNumber={pick(fighter.id)}
                onClick={() => toggle(fighter.id)}
              />
            </div>
          );
        })}
      </div>

      <form onSubmit={addCustomFighter} className="flex w-full max-w-md flex-col items-center gap-1">
        <div className="flex w-full gap-2">
          <input
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            disabled={addingCustom}
            maxLength={40}
            placeholder="Invent a fighter..."
            className="flex-1 border-2 border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-200 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={addingCustom || !customName.trim()}
            className={`${button} border-zinc-400 bg-zinc-800 text-zinc-100 hover:bg-zinc-700`}
          >
            {addingCustom ? "..." : "Add"}
          </button>
        </div>
        {addingCustom && (
          <p className="text-xs text-zinc-500">Asking the AI to judge this fighter — a few seconds...</p>
        )}
        {customError && <p className="text-xs text-red-400">{customError}</p>}
      </form>

      {customFighters.length > 0 && (
        <div className="flex flex-col items-center gap-2">
          <p className="font-pixel text-[9px] text-zinc-500">Your fighters</p>
          <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-center sm:gap-3">
            {customFighters.map((fighter) => (
              <FighterCard
                key={fighter.id}
                fighter={fighter}
                selected={selected.includes(fighter.id)}
                pickNumber={pick(fighter.id)}
                onClick={() => toggle(fighter.id)}
              />
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        disabled={selected.length !== TEAM_SIZE || busy}
        onClick={() => onConfirm(selected)}
        className={`${button} border-emerald-300 bg-emerald-700 text-white hover:bg-emerald-600`}
      >
        {busy ? "Starting..." : confirmLabel}
      </button>
    </div>
  );
}
