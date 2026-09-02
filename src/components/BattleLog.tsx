"use client";

import { useEffect, useRef } from "react";
import type { LogEntryView, TurnEvent } from "@/lib/battle-engine";

export function BattleLog({
  entries,
  playback = [],
}: {
  entries: LogEntryView[];
  playback?: TurnEvent[];
}) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries.length, playback.length]);

  // Mid-playback the settled log is one turn behind, so the beats revealed so
  // far are appended live and replaced wholesale once the turn lands.
  const isPlaying = playback.length > 0;

  return (
    <div className="h-48 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-sm space-y-1">
      {entries.length === 0 && !isPlaying && <p className="text-zinc-600">The battle begins...</p>}
      {entries.map((entry, i) => (
        <p key={i} className="text-zinc-300">
          {entry.narrative}
        </p>
      ))}
      {playback.map((event, i) => (
        <p
          key={`beat-${i}`}
          className={[
            "animate-[fadeIn_150ms_ease-out]",
            event.kind === "faint" || event.kind === "battle_end"
              ? "font-semibold text-amber-300"
              : event.kind === "move" || event.kind === "switch"
                ? "text-zinc-200"
                : "text-zinc-400",
          ].join(" ")}
        >
          {event.text}
        </p>
      ))}
      <div ref={bottomRef} />
    </div>
  );
}
