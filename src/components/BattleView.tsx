"use client";

import Link from "next/link";
import { useBattle } from "@/hooks/use-battle";
import { ActionPanel } from "./ActionPanel";
import { BattleField } from "./BattleField";
import { BattleLog } from "./BattleLog";
import { DevPanel } from "./DevPanel";
import { FeedbackButton } from "./FeedbackButton";
import { Lobby } from "./Lobby";
import { TeamDots } from "./TeamDots";

export function BattleView({ battleId }: { battleId: string }) {
  const battle = useBattle(battleId);
  const { state, settledState, isLoading, error, token } = battle;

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
  const mine = state[battle.mySide === "A" ? "sideA" : "sideB"];
  const theirs = state[battle.theirSide === "A" ? "sideA" : "sideB"];
  const inArena = state.status !== "waiting_for_opponent";

  // On a phone the whole battle fits one screen: the main column is exactly
  // the viewport tall and the log takes whatever the field and action panel
  // leave, scrolling inside itself. Only if that leaves the log under its
  // minimum does the page itself scroll. Wide screens keep the page flow.
  return (
    <main className="flex h-dvh flex-col items-center gap-2 overflow-y-auto p-2 sm:gap-4 sm:p-6 lg:h-auto lg:flex-1 lg:overflow-visible">
      <header className="flex w-full max-w-6xl shrink-0 items-center justify-between">
        <Link href="/" className="font-pixel text-[11px] text-zinc-300 hover:text-white">
          Choose Your Fighter
        </Link>
        <div className="flex items-center gap-3 font-pixel text-[9px] text-zinc-500">
          {state.goofyMode && <span className="text-amber-300">goofy mode</span>}
          {state.mode === "pvp" && <span>{isPlayer ? "vs a friend" : "spectating"}</span>}
          <span>{state.arena}</span>
          {state.status === "in_progress" && <span>turn {state.turnNumber + 1}</span>}
          <FeedbackButton battleId={state.id} token={token} />
        </div>
      </header>

      {/* Phones: the bench rows and trainer names sit above the field so the
          field itself has room for both sprites and their condition badges. */}
      {inArena && (
        <div className="flex w-full max-w-6xl shrink-0 items-center justify-between gap-3 sm:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <TeamDots fighters={theirs.fighters} activeSlot={theirs.activeSlot} align="left" />
            <span className="truncate font-pixel text-[8px] text-zinc-400">{state.names[battle.theirSide]}</span>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-pixel text-[8px] text-zinc-400">{state.names[battle.mySide]}</span>
            <TeamDots fighters={mine.fighters} activeSlot={mine.activeSlot} align="right" />
          </div>
        </div>
      )}

      {state.status === "waiting_for_opponent" ? (
        <div className="w-full max-w-4xl">
          {isPlayer ? (
            <Lobby state={state} mySide={battle.mySide} token={token} onTeamSubmitted={battle.refresh} />
          ) : (
            <div className="pixel-panel p-6">
              <p className="font-pixel text-[11px] leading-relaxed">This battle hasn&apos;t started yet.</p>
              {!state.joined.B && (
                <Link href={`/battle/${state.id}/join`} className="mt-4 inline-block font-pixel text-[10px] text-emerald-300 underline">
                  Join as the challenger
                </Link>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid min-h-0 w-full max-w-6xl flex-1 grid-rows-[auto_minmax(6rem,1fr)] gap-2 sm:gap-4 lg:flex-none lg:grid-cols-[minmax(0,3fr)_minmax(260px,1.2fr)] lg:grid-rows-none">
          <div className="flex flex-col gap-2 sm:gap-4">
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
          <div className="relative min-h-0 lg:h-auto lg:min-h-[420px]">
            <BattleLog
              history={battle.history}
              playback={battle.playback}
              playbackTurn={battle.playbackTurn}
              className="h-full lg:absolute lg:inset-0"
              battleId={state.id}
              token={token}
              commented={state.commented}
            />
          </div>
        </div>
      )}

      {process.env.NODE_ENV === "development" && <DevPanel battleId={battleId} onReset={battle.refresh} />}
    </main>
  );
}
