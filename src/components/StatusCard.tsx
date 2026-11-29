"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { ActiveStatus } from "@/lib/llm/types";
import { explainEffect } from "@/lib/status-effects";

// What a condition does, opened by tapping its badge in an HP box. Badges
// only had a hover title before, which a phone never shows. Rendered in a
// portal because the arena clips its overflow: a bottom sheet on a phone, a
// centred card on a wider screen.
export function StatusCard({
  status,
  fighterName,
  onClose,
}: {
  status: ActiveStatus;
  fighterName: string;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // The parent passes a fresh onClose every render, and the board re-renders
  // on every playback beat; reading it through a ref keeps this effect to one
  // run, so focus is taken once on open and never yanked back mid-turn.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isBoon = status.valence === "boon";
  const lasts =
    status.turnsRemaining === null
      ? `Lasts until a move cures it${
          status.clearChance > 0 ? `, or it wears off (${status.clearChance}% chance each turn)` : ""
        }.`
      : `${status.turnsRemaining} more turn${status.turnsRemaining === 1 ? "" : "s"}.`;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="status-card-title"
        className="pixel-panel w-full max-w-sm p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="status-card-title" className="font-pixel text-[11px] leading-snug break-words text-white">
              {status.name}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">on {fighterName}</p>
          </div>
          <span
            className={`shrink-0 border px-1.5 py-0.5 font-pixel text-[8px] ${
              isBoon ? "border-emerald-500/70 text-emerald-300" : "border-amber-500/70 text-amber-300"
            }`}
          >
            {isBoon ? "HELPS IT" : "HURTS IT"}
          </span>
        </div>

        <p className="mt-3 text-sm text-zinc-200">{lasts}</p>

        {status.effects.length > 0 ? (
          <ul className="mt-3 space-y-1.5 text-sm text-zinc-200">
            {status.effects.map((e) => (
              <li key={e.kind} className="flex gap-2">
                <span aria-hidden className={isBoon ? "text-emerald-400" : "text-amber-400"}>
                  ▸
                </span>
                <span>{explainEffect(e)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-zinc-300">No fixed effect of its own.</p>
        )}

        <p className="mt-3 text-xs leading-relaxed text-zinc-400">
          The referee also weighs it against each move, like electricity against something soaked. Switching
          out clears it.
        </p>

        <div className="mt-4 flex justify-end">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="font-pixel text-[9px] border-2 border-zinc-400 bg-zinc-800 px-3 py-1.5 text-zinc-100 hover:bg-zinc-700"
          >
            CLOSE
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
