"use client";

import { useEffect, useRef } from "react";
import type { EventBatch, TurnEvent } from "@/lib/battle-types";

function beatClass(kind: TurnEvent["kind"]): string {
  switch (kind) {
    case "faint":
    case "battle_end":
      return "font-semibold text-amber-300";
    case "move":
    case "switch":
      return "text-zinc-100";
    case "damage":
    case "status_damage":
      return "text-red-300";
    case "heal":
    case "status_heal":
      return "text-emerald-300";
    case "skipped":
    case "status_applied":
    case "status_removed":
    case "status_cleared":
    case "status_expired":
      return "text-violet-300";
    case "environment":
    case "environment_expired":
      return "text-sky-300";
    default:
      return "text-zinc-400";
  }
}

// The log renders the same beats it plays back, so a turn looks identical
// while it is landing and after it has settled. `history` is every batch the
// client has fully shown; `playback` is the batch in progress, beat by beat.
export function BattleLog({
  history,
  playback = [],
  className,
}: {
  history: EventBatch[];
  playback?: TurnEvent[];
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Pin to the newest line whenever content changes. Set directly rather than
  // via smooth scrollIntoView: beats land faster than a smooth scroll finishes
  // and each new call cancelled the last, leaving the log a few lines short.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history, playback]);

  const empty = history.length === 0 && playback.length === 0;

  return (
    <div className={`pixel-panel flex flex-col overflow-hidden ${className ?? ""}`}>
      <div className="border-b-2 border-zinc-600 px-3 py-2 font-pixel text-[10px] text-zinc-300">Battle log</div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-sm space-y-1">
        {empty && <p className="text-zinc-500">The battle begins...</p>}
        {history.map((batch, i) => (
          <div key={batch.id}>
            {batch.turnNumber > 0 && (i === 0 || history[i - 1].turnNumber !== batch.turnNumber) && (
              <p className="mb-1 mt-2 font-pixel text-[9px] text-zinc-500 first:mt-0">Turn {batch.turnNumber}</p>
            )}
            {batch.events.map((event, j) => (
              <p key={j} className={beatClass(event.kind)}>
                {event.text}
              </p>
            ))}
          </div>
        ))}
        {playback.map((event, i) => (
          <p key={`beat-${i}`} className={`animate-[fadeIn_150ms_ease-out] ${beatClass(event.kind)}`}>
            {event.text}
          </p>
        ))}
      </div>
    </div>
  );
}
