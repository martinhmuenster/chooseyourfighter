"use client";

import type { Arena } from "@/lib/arenas";
import type { BattleStateView, Side, TurnEvent } from "@/lib/battle-types";
import { HpBox } from "./HpBox";
import { PixelEmoji } from "./PixelEmoji";
import { TeamDots } from "./TeamDots";

// Which one-shot animation a sprite should play for the beat that has just
// landed. `side` on an event is the actor; `target` is who it happened to.
function animationFor(event: TurnEvent | null, side: Side, isPlayer: boolean): string {
  if (!event) return "";
  const lunge = isPlayer ? "sprite-lunge-right" : "sprite-lunge-left";
  switch (event.kind) {
    case "move":
      return event.side === side ? lunge : "";
    case "damage":
    case "status_damage":
      return event.target === side ? "sprite-hit" : "";
    case "heal":
    case "status_heal":
      return event.target === side ? "sprite-heal" : "";
    case "blocked":
      return event.target === side ? "sprite-block" : "";
    case "status_applied":
    case "skipped":
      return event.target === side ? "sprite-status" : "";
    case "faint":
      return event.target === side ? "sprite-faint" : "";
    case "switch":
      return event.side === side ? "sprite-enter" : "";
    default:
      return "";
  }
}

// Each backdrop is a sky gradient over a ground gradient, a platform colour,
// and a few CSS-only set dressings. Kept as data so adding one is one line.
type ArenaLook = { sky: string; ground: string; platform: string; dressing?: string };

const ARENA_LOOKS: Record<Arena, ArenaLook> = {
  grassland: {
    sky: "linear-gradient(180deg,#1e3a8a 0%,#2563eb 100%)",
    ground: "linear-gradient(180deg,#166534 0%,#14532d 100%)",
    platform: "#052e16",
    dressing: "radial-gradient(circle at 18% 30%, #fde68a 0 12px, transparent 13px)",
  },
  forest: {
    sky: "linear-gradient(180deg,#0f172a 0%,#1e3a3a 100%)",
    ground: "linear-gradient(180deg,#14532d 0%,#052e16 100%)",
    platform: "#022c22",
    dressing:
      "repeating-linear-gradient(90deg, transparent 0 60px, rgba(2,44,34,0.9) 60px 74px, transparent 74px 130px), linear-gradient(180deg, transparent 0 20%, rgba(6,78,59,0.75) 20% 46%, transparent 46%)",
  },
  city: {
    sky: "linear-gradient(180deg,#0f0a1e 0%,#3b1d5e 60%,#7c2d12 100%)",
    ground: "linear-gradient(180deg,#3f3f46 0%,#27272a 100%)",
    platform: "#18181b",
    dressing:
      "repeating-linear-gradient(90deg, rgba(24,24,27,0.95) 0 34px, transparent 34px 46px, rgba(24,24,27,0.95) 46px 70px, transparent 70px 92px), linear-gradient(180deg, transparent 0 14%, rgba(24,24,27,1) 14% 46%, transparent 46%)",
  },
  beach: {
    sky: "linear-gradient(180deg,#0ea5e9 0%,#7dd3fc 100%)",
    ground: "linear-gradient(180deg,#0369a1 0%,#fcd34d 34%,#fbbf24 100%)",
    platform: "#b45309",
    dressing: "radial-gradient(circle at 80% 22%, #fef3c7 0 16px, transparent 17px)",
  },
  cave: {
    sky: "linear-gradient(180deg,#0c0a09 0%,#1c1917 100%)",
    ground: "linear-gradient(180deg,#292524 0%,#1c1917 100%)",
    platform: "#0c0a09",
    dressing:
      "repeating-linear-gradient(100deg, rgba(68,64,60,0.6) 0 18px, transparent 18px 52px), linear-gradient(180deg, rgba(68,64,60,0.8) 0 12%, transparent 30%)",
  },
  snowfield: {
    sky: "linear-gradient(180deg,#cbd5e1 0%,#e2e8f0 100%)",
    ground: "linear-gradient(180deg,#f8fafc 0%,#e2e8f0 100%)",
    platform: "#94a3b8",
    dressing: "radial-gradient(circle at 25% 25%, rgba(255,255,255,0.9) 0 2px, transparent 3px)",
  },
  volcano: {
    sky: "linear-gradient(180deg,#1c0a0a 0%,#7f1d1d 100%)",
    ground: "linear-gradient(180deg,#450a0a 0%,#1c1917 100%)",
    platform: "#0c0a09",
    dressing: "radial-gradient(ellipse at 50% 100%, rgba(249,115,22,0.55) 0 30%, transparent 60%)",
  },
  space: {
    sky: "linear-gradient(180deg,#020617 0%,#1e1b4b 100%)",
    ground: "linear-gradient(180deg,#312e81 0%,#1e1b4b 100%)",
    platform: "#0f0a2e",
    dressing:
      "radial-gradient(circle at 12% 18%, #fff 0 1.5px, transparent 2px), radial-gradient(circle at 40% 8%, #fff 0 1px, transparent 2px), radial-gradient(circle at 70% 30%, #fff 0 1.5px, transparent 2px), radial-gradient(circle at 88% 12%, #fff 0 1px, transparent 2px), radial-gradient(circle at 55% 40%, #fff 0 1px, transparent 2px)",
  },
};

// Field conditions are free text, so the overlay is chosen by keyword.
// Anything unmatched still gets the chip, just no weather on screen.
function environmentOverlay(name: string | null | undefined): string {
  if (!name) return "";
  if (/rain|storm|drizzle|downpour|monsoon/.test(name)) return "env-rain";
  if (/snow|blizzard|hail/.test(name)) return "env-snow";
  if (/dark|night|eclipse|shadow|gloom/.test(name)) return "env-dark";
  if (/sun|scorch|heat|bright|blaz/.test(name)) return "env-sun";
  if (/fog|mist|smoke|haze|cloud/.test(name)) return "env-fog";
  if (/flood|water|wet|soak/.test(name)) return "env-flood";
  if (/sand|dust/.test(name)) return "env-sand";
  return "";
}

function Platform({ className, colour }: { className?: string; colour: string }) {
  return (
    <div
      className={`pointer-events-none absolute h-10 w-44 rounded-[100%] ${className ?? ""}`}
      style={{ backgroundColor: colour, opacity: 0.8, boxShadow: `inset 0 -6px 0 rgba(0,0,0,0.35)` }}
    />
  );
}

// Fainted sprites stay hidden, except while their own hit or faint animation
// is playing: the drop off the platform is what hides them, not the hit.
function spriteClass(anim: string, fainted: boolean): string {
  const hidden = fainted && anim !== "sprite-faint" && anim !== "sprite-hit";
  return `sprite relative ${anim} ${hidden ? "sprite-fainted" : ""}`;
}

// The arena: the opponent up and to the right, the player down and to the
// left, facing each other across the field like a link battle. Sprites are
// pixel-scaled emoji; the player's is mirrored so the two square up.
export function BattleField({
  state,
  mySide,
  theirSide,
  latestBeat,
  beatSerial,
}: {
  state: BattleStateView;
  mySide: Side;
  theirSide: Side;
  latestBeat: TurnEvent | null;
  beatSerial: number;
}) {
  const mine = state[mySide === "A" ? "sideA" : "sideB"];
  const theirs = state[theirSide === "A" ? "sideA" : "sideB"];
  const myActive = mine.fighters[mine.activeSlot];
  const theirActive = theirs.fighters[theirs.activeSlot];

  const myAnim = animationFor(latestBeat, mySide, true);
  const theirAnim = animationFor(latestBeat, theirSide, false);
  const look = ARENA_LOOKS[state.arena] ?? ARENA_LOOKS.grassland;
  const overlay = environmentOverlay(state.environment?.name);

  return (
    <div
      className="relative w-full overflow-hidden border-4 border-zinc-700"
      style={{ aspectRatio: "16 / 10", background: `${look.sky}` }}
    >
      {/* Ground and set dressing. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[54%]" style={{ background: look.ground }} />
      {look.dressing && <div className="pointer-events-none absolute inset-0" style={{ background: look.dressing }} />}
      {/* Weather, if a move set any. */}
      {overlay && <div className={`pointer-events-none absolute inset-0 ${overlay}`} />}
      {/* Scanline texture for the CRT feel. */}
      <div className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,rgba(0,0,0,0.12)_0px,rgba(0,0,0,0.12)_2px,transparent_2px,transparent_4px)]" />

      {/* Opponent: top-left status box, top-right sprite. */}
      <div className="absolute left-2 top-2 flex flex-col gap-2 sm:left-5 sm:top-5">
        {/* On phones the bench row lives above the field (see BattleView). */}
        <div className="hidden sm:block">
          <TeamDots fighters={theirs.fighters} activeSlot={theirs.activeSlot} align="left" />
        </div>
        {theirActive && <HpBox fighter={theirActive} align="left" />}
      </div>
      <div className="absolute right-[8%] top-[12%] flex flex-col items-center sm:right-[16%] sm:top-[14%]">
        <Platform className="top-[52px] sm:top-[84px]" colour={look.platform} />
        {theirActive && (
          <div
            key={`${theirActive.fighterId}-${theirAnim ? beatSerial : "idle"}`}
            className={spriteClass(theirAnim, theirActive.fainted)}
          >
            <PixelEmoji emoji={theirActive.emoji} size={88} grid={22} className="sm:hidden" />
            <PixelEmoji emoji={theirActive.emoji} size={128} grid={26} className="hidden sm:block" />
          </div>
        )}
      </div>

      {/* Player: bottom-left sprite (mirrored to face right), bottom-right status box. */}
      <div className="absolute bottom-[8%] left-[6%] flex flex-col items-center sm:bottom-[10%] sm:left-[14%]">
        <Platform className="top-[70px] sm:top-[112px]" colour={look.platform} />
        {myActive && (
          <div key={`${myActive.fighterId}-${myAnim ? beatSerial : "idle"}`} className={spriteClass(myAnim, myActive.fainted)}>
            <PixelEmoji emoji={myActive.emoji} size={104} grid={24} flip className="sm:hidden" />
            <PixelEmoji emoji={myActive.emoji} size={160} grid={30} flip className="hidden sm:block" />
          </div>
        )}
      </div>
      <div className="absolute bottom-2 right-2 flex flex-col items-end gap-2 sm:bottom-5 sm:right-5">
        <div className="hidden sm:block">
          <TeamDots fighters={mine.fighters} activeSlot={mine.activeSlot} align="right" />
        </div>
        {myActive && <HpBox fighter={myActive} align="right" />}
      </div>

      {/* The field condition, front and centre so both players see it. On a
          phone the centre is where the opponent's box ends, so it tucks into
          the top-right corner above the opponent's sprite instead. */}
      {state.environment && (
        <div className="absolute right-2 top-1 border-2 sm:left-1/2 sm:right-auto sm:top-3 sm:-translate-x-1/2 border-sky-300/80 bg-sky-950/80 px-2 py-1 font-pixel text-[9px] text-sky-100">
          {state.environment.name} · {state.environment.turnsRemaining}
        </div>
      )}

      {/* Trainer names, small, in the corners; on phones they sit in the bench row instead. */}
      <span className="absolute left-3 bottom-2 hidden font-pixel text-[9px] text-zinc-100/80 drop-shadow sm:block">{state.names[mySide]}</span>
      <span className="absolute right-3 top-2 hidden font-pixel text-[9px] text-zinc-100/80 drop-shadow sm:block">{state.names[theirSide]}</span>
    </div>
  );
}
