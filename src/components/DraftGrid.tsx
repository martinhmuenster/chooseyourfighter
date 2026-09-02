"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FighterCard } from "./FighterCard";
import { TEAM_SIZE } from "@/lib/constants";

type PoolFighter = { id: number; name: string; emoji: string; hp: number; speed: number };

export function DraftGrid({ onConfirm }: { onConfirm: (fighterIds: number[]) => void }) {
  const [pool, setPool] = useState<PoolFighter[] | null>(null);
  const [customFighters, setCustomFighters] = useState<PoolFighter[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [customName, setCustomName] = useState("");
  const [addingCustom, setAddingCustom] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/fighters/pool")
      .then((res) => res.json())
      .then((body) => setPool(body.fighters))
      .catch(() => setError("Network error"));
  }, []);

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
    try {
      const res = await fetch("/api/fighters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const body = await res.json();
      if (!res.ok) {
        setCustomError(body.error ?? `Request failed (${res.status})`);
        return;
      }

      const fighter: PoolFighter = body.fighter;
      setCustomFighters((prev) => (prev.some((f) => f.id === fighter.id) ? prev : [...prev, fighter]));
      setSelected((current) => {
        if (current.includes(fighter.id) || current.length >= TEAM_SIZE) return current;
        return [...current, fighter.id];
      });
      setCustomName("");
    } catch {
      setCustomError("Network error");
    } finally {
      setAddingCustom(false);
    }
  }

  if (error) return <p className="text-red-400">{error}</p>;
  if (!pool) return <p className="text-zinc-500">Loading fighters...</p>;

  return (
    <div className="flex flex-col items-center gap-6">
      <p className="text-zinc-400 text-sm">
        Pick {TEAM_SIZE} fighters ({selected.length}/{TEAM_SIZE})
      </p>
      <div className="grid grid-cols-4 gap-3 max-w-2xl">
        {pool.map((fighter) => (
          <FighterCard
            key={fighter.id}
            name={fighter.name}
            emoji={fighter.emoji}
            selected={selected.includes(fighter.id)}
            onClick={() => toggle(fighter.id)}
          />
        ))}
      </div>

      <form onSubmit={addCustomFighter} className="flex flex-col items-center gap-1 w-full max-w-sm">
        <div className="flex gap-2 w-full">
          <input
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            disabled={addingCustom}
            placeholder="Add your own fighter..."
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={addingCustom || !customName.trim()}
            className="rounded-lg bg-zinc-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-30 hover:bg-zinc-600"
          >
            {addingCustom ? "Creating..." : "Add"}
          </button>
        </div>
        {addingCustom && (
          <p className="text-zinc-600 text-xs">Asking the AI to judge this fighter — may take a few seconds...</p>
        )}
        {customError && <p className="text-red-400 text-xs">{customError}</p>}
      </form>

      {customFighters.length > 0 && (
        <div className="flex flex-col items-center gap-2">
          <p className="text-zinc-500 text-xs">Your fighters</p>
          <div className="flex flex-wrap justify-center gap-3">
            {customFighters.map((fighter) => (
              <FighterCard
                key={fighter.id}
                name={fighter.name}
                emoji={fighter.emoji}
                selected={selected.includes(fighter.id)}
                onClick={() => toggle(fighter.id)}
              />
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        disabled={selected.length !== TEAM_SIZE}
        onClick={() => onConfirm(selected)}
        className="rounded-lg bg-emerald-600 px-6 py-2 font-semibold text-white disabled:opacity-30 disabled:cursor-not-allowed hover:bg-emerald-500 transition"
      >
        Start Battle
      </button>
    </div>
  );
}
