// Shared shapes for the battle engine, kept apart from the engine modules so
// that turn resolution, orchestration, and the client views can all import
// them without importing each other.
import type {
  Battle,
  BattleFighter,
  BattleFighterStatus,
  Fighter,
  Status,
  StatusEffect as StatusEffectRow,
} from "@prisma/client";
import type { ActiveEnvironment, ActiveStatus } from "./llm";
import type { Arena } from "./arenas";
import type { TurnEventKind } from "./battle-narrative";

export type Side = "A" | "B";
export const SIDES: readonly Side[] = ["A", "B"];

export function otherSide(side: Side): Side {
  return side === "A" ? "B" : "A";
}

export type Controller = "human" | "ai";
export type BattleMode = "ai" | "pvp";

// waiting_for_opponent: a pvp battle that has not started — a seat is still
// empty or a seated player is still drafting.
export type BattleStatus = "waiting_for_opponent" | "in_progress" | "team_a_won" | "team_b_won" | "draw";

export type BattleAction = { type: "move"; text: string } | { type: "switch"; toSlot: number };

export class BattleEngineError extends Error {
  constructor(
    public code:
      | "not_found"
      | "not_started"
      | "battle_over"
      | "must_switch"
      | "invalid_switch_target"
      | "invalid_action"
      | "not_your_side"
      | "resolving"
      | "stale_turn"
      | "already_chosen"
      | "already_joined"
      | "battle_started"
      | "team_already_set"
      | "invalid_team"
  ) {
    super(code);
  }
}

export type BattleFighterWithFighter = BattleFighter & {
  fighter: Fighter;
  statuses: (BattleFighterStatus & { status: Status & { effects: StatusEffectRow[] } })[];
};
export type BattleWithFighters = Battle & { fighters: BattleFighterWithFighter[] };

export function controllerOf(battle: Battle, side: Side): Controller {
  return (side === "A" ? battle.controllerA : battle.controllerB) as Controller;
}

export function nameOf(battle: Battle, side: Side): string {
  return side === "A" ? battle.nameA : battle.nameB;
}

export function activeSlot(battle: Battle, side: Side): number {
  return side === "A" ? battle.activeSlotA : battle.activeSlotB;
}

export function findActiveBattleFighter(
  battle: BattleWithFighters,
  side: Side
): BattleFighterWithFighter | undefined {
  const slot = activeSlot(battle, side);
  return battle.fighters.find((f) => f.side === side && f.slot === slot);
}

export function getActiveBattleFighter(battle: BattleWithFighters, side: Side): BattleFighterWithFighter {
  const bf = findActiveBattleFighter(battle, side);
  if (!bf) throw new Error(`No active BattleFighter for side ${side} slot ${activeSlot(battle, side)}`);
  return bf;
}

// One beat of a turn, in the order it actually resolved. The client plays
// these back with a pause between each so the order of operations is visible
// instead of the whole turn landing at once. `side` is the actor, `target`
// is the fighter the beat happened to (what gets animated), and `activeHp` /
// `activeSlot` are snapshots taken immediately after the beat so HP bars can
// step in time with the text.
export type TurnEvent = {
  kind: TurnEventKind;
  text: string;
  side: Side | null;
  target: Side | null;
  activeHp: Record<Side, number>;
  activeSlot: Record<Side, number>;
  // Both active fighters' condition lists as they stood right after this
  // beat, present only on beats that changed them (a condition landing,
  // being cured, shaken off, or expiring). The client applies the latest one
  // it has seen to the fighters in `activeSlot`, so a badge appears on the
  // beat that inflicted it rather than when the whole turn settles.
  statuses?: Record<Side, ActiveStatus[]>;
  // The field as it stood right after this beat, present only on beats that
  // changed it (a move setting or clearing it, or it running out), so the
  // weather on screen changes when the move lands rather than when the turn
  // settles. Null means the field is clear.
  environment?: ActiveEnvironment | null;
};

// What a beat can carry beyond its text and the HP/slot snapshot.
export type TurnEventExtra = Pick<TurnEvent, "statuses" | "environment">;

// Accumulates beats while a turn resolves, capturing the live HP and slot at
// the moment each one lands.
export class EventRecorder {
  readonly events: TurnEvent[] = [];
  readonly hp: Record<Side, number>;
  readonly slot: Record<Side, number>;

  constructor(hp: Record<Side, number>, slot: Record<Side, number>) {
    this.hp = { ...hp };
    this.slot = { ...slot };
  }

  record(kind: TurnEventKind, text: string, side: Side | null, target: Side | null = side, extra: TurnEventExtra = {}) {
    this.events.push({
      kind,
      text,
      side,
      target,
      activeHp: { ...this.hp },
      activeSlot: { ...this.slot },
      ...(extra.statuses ? { statuses: extra.statuses } : {}),
      ...(extra.environment !== undefined ? { environment: extra.environment } : {}),
    });
  }
}

export type FighterSlotView = {
  slot: number;
  fighterId: number;
  name: string;
  emoji: string;
  maxHp: number;
  currentHp: number;
  hpPercent: number;
  fainted: boolean;
  statuses: ActiveStatus[];
};

export type SideView = {
  activeSlot: number;
  fighters: FighterSlotView[];
  needsSwitch: boolean;
};

export type LogEntryView = {
  turnNumber: number;
  actorSide: Side;
  actorName: string;
  actionType: string;
  actionText: string;
  targetName: string | null;
  damageDealt: number | null;
  narrative: string;
};

// A persisted resolution's beats. Clients keep the id of the last batch they
// have played and ask for anything newer.
// `createdAt` is server time (epoch ms). Clients start playing a fresh batch a
// fixed lead after it, so every viewer sees the same beat at the same moment
// whichever way the batch reached them.
export type EventBatch = { id: number; turnNumber: number; createdAt: number; events: TurnEvent[] };

export type BattleStateView = {
  id: string;
  status: BattleStatus;
  mode: BattleMode;
  turnNumber: number;
  goofyMode: boolean;
  arena: Arena;
  // The field-wide condition currently set (it may only take effect next turn).
  environment: ActiveEnvironment | null;
  winner: Side | null;
  names: Record<Side, string>;
  controllers: Record<Side, Controller>;
  // Which side the caller controls, from the token it presented; null for a
  // spectator.
  you: Side | null;
  // Whether each seat is taken: A always is, B once someone has opened the
  // link (or the AI holds it). A seat can be taken before its team is drafted;
  // `sideX.fighters` is empty until then.
  joined: Record<Side, boolean>;
  // Whether each side has chosen its action for the coming turn. Never what
  // it chose.
  pending: Record<Side, boolean>;
  sideA: SideView;
  sideB: SideView;
  log: LogEntryView[];
  // Every resolution so far, oldest first: what the battle log renders.
  history: EventBatch[];
  // Beat indexes this caller has already commented on, keyed by batch id, so
  // the log can mark them. Empty for a spectator, who cannot be identified.
  commented: Record<number, number[]>;
  latestBatchId: number;
  // Server clock (epoch ms) when this view was built, so a client can map
  // batch timestamps onto its own clock.
  serverTime: number;
  // Batches newer than the cursor the caller passed (all of them if none).
  batches: EventBatch[];
};
