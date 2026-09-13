"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { PixelEmoji } from "./PixelEmoji";

export type PoolFighter = { id: number; name: string; emoji: string; hp: number; speed: number };

// Sample moves are fetched the first time a tile is hovered and kept for the
// page's lifetime, so hovering back and forth costs one request per fighter.
const movesCache = new Map<number, string[]>();

function useSampleMoves(fighterId: number, wanted: boolean): string[] | null {
  const [moves, setMoves] = useState<string[] | null>(() => movesCache.get(fighterId) ?? null);
  useEffect(() => {
    if (!wanted || movesCache.has(fighterId)) return;
    let cancelled = false;
    api<{ presets: string[] }>(`/api/fighters/${fighterId}/presets`).then((res) => {
      const list = res.ok ? (res.body.presets ?? []) : [];
      movesCache.set(fighterId, list);
      if (!cancelled) setMoves(list);
    });
    return () => {
      cancelled = true;
    };
  }, [fighterId, wanted]);
  return moves;
}

// A draft-pool tile: sprite, name, and a pick state. Stats and a sample of
// the fighter's moves live in a tooltip so the grid stays clean.
export function FighterCard({
  fighter,
  selected,
  pickNumber,
  onClick,
}: {
  fighter: PoolFighter;
  selected?: boolean;
  pickNumber?: number;
  onClick?: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const moves = useSampleMoves(fighter.id, hovered);

  return (
    <div
      className="relative"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={!onClick}
        aria-label={`${fighter.name}: HP ${fighter.hp}, speed ${fighter.speed}`}
        className={[
          "relative flex w-full min-w-0 flex-col items-center gap-1.5 border-2 p-2 text-center transition sm:w-28",
          selected ? "border-emerald-400 bg-emerald-950/40" : "border-zinc-700 bg-zinc-900 hover:border-zinc-400",
          onClick ? "cursor-pointer" : "cursor-default",
        ].join(" ")}
      >
        {pickNumber !== undefined && (
          <span className="absolute -left-2 -top-2 flex h-6 w-6 items-center justify-center border-2 border-emerald-300 bg-emerald-600 font-pixel text-[9px] text-white">
            {pickNumber}
          </span>
        )}
        <PixelEmoji emoji={fighter.emoji} size={56} grid={18} />
        <span className="w-full break-words font-pixel text-[8px] leading-tight text-zinc-200">{fighter.name}</span>
      </button>

      {hovered && (
        <div
          role="tooltip"
          className="pixel-panel pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-44 -translate-x-1/2 p-2.5 text-left"
        >
          <p className="font-pixel text-[9px] text-zinc-100">{fighter.name}</p>
          <p className="mt-1 font-pixel text-[8px] text-zinc-400">
            HP <span className="text-emerald-300">{fighter.hp}</span> · SPD{" "}
            <span className="text-sky-300">{fighter.speed}</span>
          </p>
          <ul className="mt-1.5 space-y-0.5 text-[11px] text-zinc-300">
            {moves === null && <li className="text-zinc-500">loading moves...</li>}
            {moves?.length === 0 && <li className="text-zinc-500">no moves yet</li>}
            {moves?.map((m) => (
              <li key={m} className="truncate">
                · {m}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
