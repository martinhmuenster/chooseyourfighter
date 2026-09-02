"use client";

import { useState } from "react";
import { useBattle } from "@/hooks/use-battle";
import type { BattleStateView } from "@/lib/battle-engine";
import { FighterCard } from "./FighterCard";
import { BattleLog } from "./BattleLog";
import { MoveInput } from "./MoveInput";
import { SwitchPanel } from "./SwitchPanel";
import { DevPanel } from "./DevPanel";

function SideSummary({ label, side }: { label: string; side: BattleStateView["sideA"] }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <p className="text-sm text-zinc-400">{label}</p>
      <div className="flex gap-2">
        {side.fighters.map((f) => (
          <FighterCard
            key={f.slot}
            name={f.name}
            emoji={f.emoji}
            hpPercent={f.hpPercent}
            currentHp={f.currentHp}
            maxHp={f.maxHp}
            fainted={f.fainted}
            active={f.slot === side.activeSlot}
            statuses={f.statuses}
          />
        ))}
      </div>
    </div>
  );
}

export function BattleView({ battleId }: { battleId: string }) {
  const {
    state,
    isLoading,
    isSubmitting,
    playback,
    error,
    submitMove,
    submitSwitch,
    isBattleOver,
    needsSwitch,
    refresh,
  } = useBattle(battleId);
  const [voluntarySwitch, setVoluntarySwitch] = useState(false);

  if (isLoading && !state) {
    return (
      <main className="flex-1 flex items-center justify-center bg-zinc-950 text-white">
        Loading battle...
      </main>
    );
  }
  if (!state) {
    return (
      <main className="flex-1 flex items-center justify-center bg-zinc-950 text-red-400">
        {error ?? "Battle not found"}
      </main>
    );
  }

  const activeA = state.sideA.fighters[state.sideA.activeSlot];
  const showSwitchPanel = needsSwitch || voluntarySwitch;

  return (
    <main className="flex-1 flex flex-col items-center gap-6 bg-zinc-950 text-white p-6">
      <div className="flex w-full max-w-3xl justify-around gap-8">
        <SideSummary label="You" side={state.sideA} />
        <SideSummary label="Opponent" side={state.sideB} />
      </div>

      <BattleLog entries={state.log} playback={playback} />

      {isBattleOver ? (
        <p className="text-xl font-bold">{state.winner === "A" ? "You win!" : "You lose."}</p>
      ) : showSwitchPanel ? (
        <SwitchPanel
          fighters={state.sideA.fighters}
          activeSlot={state.sideA.activeSlot}
          forced={needsSwitch}
          disabled={isSubmitting}
          onSwitch={(slot) => {
            submitSwitch(slot);
            setVoluntarySwitch(false);
          }}
          onCancel={needsSwitch ? undefined : () => setVoluntarySwitch(false)}
        />
      ) : (
        <div className="flex flex-col gap-2 w-full max-w-md">
          <MoveInput fighterId={activeA.fighterId} disabled={isSubmitting} onSubmit={submitMove} />
          <button
            type="button"
            onClick={() => setVoluntarySwitch(true)}
            className="self-start text-xs text-zinc-500 hover:text-zinc-300"
          >
            Switch fighter instead
          </button>
        </div>
      )}

      {error && <p className="text-red-400 text-sm">{error}</p>}

      {process.env.NODE_ENV === "development" && <DevPanel battleId={battleId} onReset={refresh} />}
    </main>
  );
}
