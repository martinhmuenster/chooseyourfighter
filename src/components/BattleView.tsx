"use client";

import Link from "next/link";
import { useBattle } from "@/hooks/use-battle";
import { ActionPanel } from "./ActionPanel";
import { BattleField } from "./BattleField";
import { BattleLog } from "./BattleLog";
import { DevPanel } from "./DevPanel";
import { Lobby } from "./Lobby";

export function BattleView({ battleId }: { battleId: string }) {
  const battle = useBattle(battleId);
  const { state, settledState, isLoading, error } = battle;

  if (isLoading && !state) {
    return (
      <main className="flex-1 flex items-center justify-center font-pixel text-[11px] text-zinc-400">
        Loading battle...
      </main>
    );
  }
  if (!state) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center gap-4 text-red-400">
        <p>{error ?? "Battle not found"}</p>
        <Link href="/" className="font-pixel text-[10px] text-zinc-300 underline">
          Back to the draft
        </Link>
      </main>
    );
  }

  const isPlayer = !battle.isSpectator;

  return (
    <main className="flex-1 flex flex-col items-center gap-4 p-3 sm:p-6">
      <header className="flex w-full max-w-6xl items-center justify-between">
        <Link href="/" className="font-pixel text-[11px] text-zinc-300 hover:text-white">
          Choose Your Fighter
        </Link>
        <div className="flex items-center gap-3 font-pixel text-[9px] text-zinc-500">
          {state.goofyMode && <span className="text-amber-300">goofy mode</span>}
          {state.mode === "pvp" && <span>{isPlayer ? "vs a friend" : "spectating"}</span>}
          <span>{state.arena}</span>
          {state.status === "in_progress" && <span>turn {state.turnNumber + 1}</span>}
        </div>
      </header>

      {state.status === "waiting_for_opponent" ? (
        <div className="w-full max-w-2xl">
          {isPlayer ? (
            <Lobby state={state} />
          ) : (
            <div className="pixel-panel p-6">
              <p className="font-pixel text-[11px] leading-relaxed">This battle hasn&apos;t started yet.</p>
              <Link href={`/battle/${state.id}/join`} className="mt-4 inline-block font-pixel text-[10px] text-emerald-300 underline">
                Join as the challenger
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="grid w-full max-w-6xl gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(260px,1.2fr)]">
          <div className="flex flex-col gap-4">
            <BattleField
              state={state}
              mySide={battle.mySide}
              theirSide={battle.theirSide}
              latestBeat={battle.latestBeat}
              beatSerial={battle.beatSerial}
            />
            <ActionPanel
              state={settledState ?? state}
              mySide={battle.mySide}
              theirSide={battle.theirSide}
              isBusy={battle.isBusy}
              isSpectator={battle.isSpectator}
              isBattleOver={battle.isBattleOver}
              needsSwitch={battle.needsSwitch}
              opponentNeedsSwitch={battle.opponentNeedsSwitch}
              hasChosen={battle.hasChosen}
              onMove={battle.submitMove}
              onSwitch={battle.submitSwitch}
            />
            {error && <p className="text-sm text-red-400">{error}</p>}
          </div>
          {/* On wide screens the log takes the height of the field column and
              scrolls inside it rather than stretching the page. */}
          <div className="relative h-64 lg:h-auto lg:min-h-[420px]">
            <BattleLog history={battle.history} playback={battle.playback} className="h-full lg:absolute lg:inset-0" />
          </div>
        </div>
      )}

      {process.env.NODE_ENV === "development" && <DevPanel battleId={battleId} onReset={battle.refresh} />}
    </main>
  );
}
