"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { BattleStateView, FighterSlotView, Side } from "@/lib/battle-types";
import { api } from "@/lib/client/api";
import { PixelEmoji } from "./PixelEmoji";

const button =
  "font-pixel text-[10px] leading-tight min-w-0 break-words border-2 border-zinc-300 bg-zinc-800 px-3 py-2.5 text-left text-zinc-100 hover:bg-zinc-700 hover:border-white active:translate-y-px disabled:opacity-40 disabled:hover:bg-zinc-800 disabled:hover:border-zinc-300";

function Prompt({ children }: { children: React.ReactNode }) {
  return <p className="font-pixel text-[11px] leading-relaxed text-zinc-200">{children}</p>;
}

function TeamPicker({
  fighters,
  activeSlot,
  disabled,
  onPick,
}: {
  fighters: FighterSlotView[];
  activeSlot: number;
  disabled: boolean;
  onPick: (slot: number) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {fighters.map((f) => {
        const unavailable = f.fainted || f.slot === activeSlot || disabled;
        return (
          <button
            key={f.slot}
            type="button"
            disabled={unavailable}
            onClick={() => onPick(f.slot)}
            className={`${button} flex items-center gap-2 min-w-0`}
          >
            <PixelEmoji emoji={f.emoji} size={28} grid={14} className="shrink-0" />
            <span className="flex flex-col gap-1 min-w-0">
              <span className="break-words leading-snug">{f.name}</span>
              <span className="text-[8px] text-zinc-400">
                {f.fainted ? "fainted" : f.slot === activeSlot ? "active" : `${f.currentHp}/${f.maxHp} HP`}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

// The bottom panel: the "What will X do?" box with move buttons, free-text
// entry, switching, forced replacement, waiting, and the end of the battle.
export function ActionPanel({
  state,
  mySide,
  theirSide,
  isBusy,
  isSpectator,
  isBattleOver,
  needsSwitch,
  opponentNeedsSwitch,
  hasChosen,
  onMove,
  onSwitch,
}: {
  state: BattleStateView;
  mySide: Side;
  theirSide: Side;
  isBusy: boolean;
  isSpectator: boolean;
  isBattleOver: boolean;
  needsSwitch: boolean;
  opponentNeedsSwitch: boolean;
  hasChosen: boolean;
  onMove: (text: string) => void;
  onSwitch: (slot: number) => void;
}) {
  const mine = state[mySide === "A" ? "sideA" : "sideB"];
  const active = mine.fighters[mine.activeSlot];
  const [switching, setSwitching] = useState(false);
  const [text, setText] = useState("");
  const [presets, setPresets] = useState<string[]>([]);

  const fighterId = active?.fighterId;
  // Bumped by the dice button: each fetch is a fresh random draw from every
  // move this fighter has ever used.
  const [presetRoll, setPresetRoll] = useState(0);
  useEffect(() => {
    if (fighterId === undefined || isSpectator) return;
    let cancelled = false;
    // Clear stale presets before fetching the new fighter's, synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPresets([]);
    api<{ presets: string[] }>(`/api/fighters/${fighterId}/presets`).then((res) => {
      if (!cancelled && res.ok) setPresets(res.body.presets ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [fighterId, isSpectator, presetRoll]);

  function submitText(value: string) {
    const trimmed = value.trim();
    if (!trimmed) return;
    onMove(trimmed);
    setText("");
  }

  let body: React.ReactNode;
  if (isBattleOver) {
    const iWon = state.winner === mySide;
    body = (
      <div className="flex flex-col gap-3">
        <Prompt>
          {state.status === "draw"
            ? "It's a draw!"
            : isSpectator
              ? `${state.names[state.winner ?? "A"]} wins!`
              : iWon
                ? "You win!"
                : `${state.names[theirSide]} wins. Better luck next time.`}
        </Prompt>
        <Link
          href="/"
          className="w-fit font-pixel text-[10px] border-2 border-emerald-300 bg-emerald-700 px-4 py-2.5 text-white transition hover:bg-emerald-600 active:translate-y-px"
        >
          Start a new battle
        </Link>
      </div>
    );
  } else if (isSpectator) {
    body = <Prompt>You are watching this battle.</Prompt>;
  } else if (needsSwitch) {
    body = (
      <div className="flex flex-col gap-3">
        <Prompt>{active?.name} fainted! Choose a replacement.</Prompt>
        <TeamPicker fighters={mine.fighters} activeSlot={mine.activeSlot} disabled={isBusy} onPick={onSwitch} />
      </div>
    );
  } else if (hasChosen) {
    body = (
      <Prompt>
        Waiting for {state.names[theirSide]}
        {opponentNeedsSwitch ? " to send out a new fighter" : " to choose"}...
      </Prompt>
    );
  } else if (switching) {
    body = (
      <div className="flex flex-col gap-3">
        <Prompt>Switch to which fighter?</Prompt>
        <TeamPicker
          fighters={mine.fighters}
          activeSlot={mine.activeSlot}
          disabled={isBusy}
          onPick={(slot) => {
            onSwitch(slot);
            setSwitching(false);
          }}
        />
        <button type="button" onClick={() => setSwitching(false)} className={`${button} w-fit`}>
          Cancel
        </button>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <Prompt>
          What will {active?.name} do?
          {opponentNeedsSwitch && (
            <span className="block text-[9px] text-zinc-400 mt-1">
              {state.names[theirSide]} is choosing a replacement.
            </span>
          )}
        </Prompt>
        {/* Phones: two equal columns, the dice and Switch sharing the fourth
            cell, so no move name is squeezed into a sliver. Wider screens
            lay all five out in one row (`sm:contents` dissolves the pair). */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(3,1fr)_auto_auto]">
          {presets.map((preset) => (
            <button key={preset} type="button" disabled={isBusy} onClick={() => submitText(preset)} className={button}>
              {preset}
            </button>
          ))}
          <div className="flex gap-2 sm:contents">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setPresetRoll((n) => n + 1)}
              title="Roll three different moves"
              aria-label="Roll three different moves"
              className={`${button} px-3 text-base leading-none`}
            >
              🎲
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setSwitching(true)}
              className={`${button} flex-1 text-zinc-400 sm:flex-none`}
            >
              Switch
            </button>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitText(text);
          }}
          className="flex gap-2"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={isBusy}
            maxLength={80}
            placeholder="or type any move..."
            className="flex-1 border-2 border-zinc-500 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-200 focus:outline-none disabled:opacity-50"
          />
          <button type="submit" disabled={isBusy || !text.trim()} className={`${button} border-emerald-400 text-emerald-200`}>
            Go
          </button>
        </form>
      </div>
    );
  }

  return <div className="pixel-panel p-3 sm:p-4">{body}</div>;
}
