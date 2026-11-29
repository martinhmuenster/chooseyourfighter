// Orchestration: who is allowed to act for which side, holding one side's
// choice until the other has chosen, and running the turn exactly once when
// both are in. Turn resolution itself lives in battle-turn.ts.
import type { Battle } from "@prisma/client";
import { prisma } from "./db";
import { getPresetMoves } from "./move-service";
import { toActiveStatus } from "./battle-status";
import { listOwnFeedback } from "./battle-feedback";
import { applySwitch, assertValidSwitchTarget, resolveTurn, type TurnActions } from "./battle-turn";
import {
  BattleEngineError,
  EventRecorder,
  SIDES,
  activeSlot,
  controllerOf,
  findActiveBattleFighter,
  getActiveBattleFighter,
  otherSide,
  type BattleAction,
  type BattleFighterWithFighter,
  type BattleMode,
  type BattleStateView,
  type BattleStatus,
  type BattleWithFighters,
  type EventBatch,
  type FighterSlotView,
  type Side,
  type SideView,
  type TurnEvent,
} from "./battle-types";
import { generateToken } from "./tokens";
import { isArena, randomArena } from "./arenas";
import { TEAM_SIZE } from "./constants";

export * from "./battle-types";
export { computeTurnOrder, applyDamageVariance } from "./battle-damage";

// A resolve lock older than this is assumed to belong to a request that died.
const RESOLVE_LOCK_STALE_MS = 60_000;

async function loadBattle(battleId: string): Promise<BattleWithFighters> {
  const battle = await prisma.battle.findUnique({
    where: { id: battleId },
    include: {
      fighters: {
        include: { fighter: true, statuses: { include: { status: { include: { effects: true } } } } },
      },
    },
  });
  if (!battle) throw new BattleEngineError("not_found");
  return battle;
}

function assertTeam(ids: number[]) {
  if (ids.length !== TEAM_SIZE || new Set(ids).size !== TEAM_SIZE || !ids.every(Number.isInteger)) {
    throw new BattleEngineError("invalid_team");
  }
}

async function createTeam(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  battleId: string,
  side: Side,
  fighterIds: number[]
) {
  const fighters = await tx.fighter.findMany({ where: { id: { in: fighterIds } } });
  const byId = new Map(fighters.map((f) => [f.id, f]));
  for (const [slot, fighterId] of fighterIds.entries()) {
    const fighter = byId.get(fighterId);
    if (!fighter) throw new BattleEngineError("invalid_team");
    await tx.battleFighter.create({
      data: {
        battleId,
        side,
        slot,
        fighterId,
        currentHp: fighter.hp,
        maxHp: fighter.hp,
        fainted: fighter.hp <= 0,
      },
    });
  }
}

export type CreateBattleOptions = {
  // Required for an AI battle. Optional for a pvp battle: the creator can
  // claim its seat and get a share link first, then draft in the lobby.
  teamA?: number[];
  // Required for an AI battle (the caller drafts the AI's team); absent for a
  // pvp battle, whose second team arrives with submitTeam.
  teamB?: number[];
  mode: BattleMode;
  goofyMode?: boolean;
  nameA?: string;
};

export type CreatedBattle = { battle: Battle; token: string };

export async function createBattle(options: CreateBattleOptions): Promise<CreatedBattle> {
  if (options.mode === "ai") {
    if (!options.teamA || !options.teamB) throw new BattleEngineError("invalid_team");
    assertTeam(options.teamA);
    assertTeam(options.teamB);
  } else if (options.teamA) {
    assertTeam(options.teamA);
  }
  const token = generateToken();

  const battle = await prisma.$transaction(async (tx) => {
    const created = await tx.battle.create({
      data: {
        goofyMode: options.goofyMode ?? false,
        status: options.mode === "ai" ? "in_progress" : "waiting_for_opponent",
        controllerB: options.mode === "ai" ? "ai" : "human",
        nameA: cleanName(options.nameA) ?? "Player 1",
        nameB: options.mode === "ai" ? "AI" : "Player 2",
        tokenA: token,
        arena: randomArena(),
      },
    });
    if (options.teamA) await createTeam(tx, created.id, "A", options.teamA);
    if (options.teamB) await createTeam(tx, created.id, "B", options.teamB);
    return created;
  });
  return { battle, token };
}

// The second player of a pvp battle takes side B. Atomic: two people opening
// the same link at once cannot both become side B. The team can come along
// now or be drafted in the lobby afterwards; the battle starts once both
// sides have one.
export async function joinBattle(
  battleId: string,
  options: { teamB?: number[]; nameB?: string } = {}
): Promise<CreatedBattle> {
  if (options.teamB) assertTeam(options.teamB);
  const token = generateToken();

  const battle = await prisma.$transaction(async (tx) => {
    const existing = await tx.battle.findUnique({ where: { id: battleId } });
    if (!existing) throw new BattleEngineError("not_found");
    const claimed = await tx.battle.updateMany({
      where: { id: battleId, status: "waiting_for_opponent", tokenB: null, controllerB: "human" },
      data: { tokenB: token, nameB: cleanName(options.nameB) ?? "Player 2" },
    });
    if (claimed.count === 0) throw new BattleEngineError("already_joined");
    if (options.teamB) await createTeam(tx, battleId, "B", options.teamB);
    await startIfReady(tx, battleId);
    return { ...existing, tokenB: token };
  });
  return { battle, token };
}

// A seated player's team, drafted in the lobby. Each side sets its team once;
// the battle starts the moment both are in.
export async function submitTeam(battleId: string, side: Side, fighterIds: number[]): Promise<void> {
  assertTeam(fighterIds);
  await prisma.$transaction(async (tx) => {
    const battle = await tx.battle.findUnique({ where: { id: battleId } });
    if (!battle) throw new BattleEngineError("not_found");
    if (battle.status !== "waiting_for_opponent") throw new BattleEngineError("battle_started");
    const existing = await tx.battleFighter.count({ where: { battleId, side } });
    if (existing > 0) throw new BattleEngineError("team_already_set");
    await createTeam(tx, battleId, side, fighterIds);
    await startIfReady(tx, battleId);
  });
}

async function startIfReady(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], battleId: string) {
  const seated = await tx.battle.findUnique({ where: { id: battleId }, select: { tokenB: true } });
  if (!seated?.tokenB) return;
  const counts = await tx.battleFighter.groupBy({ by: ["side"], where: { battleId }, _count: { _all: true } });
  const has = (side: Side) => counts.some((row) => row.side === side && row._count._all === TEAM_SIZE);
  if (has("A") && has("B")) {
    await tx.battle.update({ where: { id: battleId }, data: { status: "in_progress" } });
  }
}

function cleanName(raw: string | undefined): string | undefined {
  const name = raw?.trim().replace(/\s+/g, " ").slice(0, 24);
  return name || undefined;
}

// Which side a credential speaks for, if any.
export function sideForToken(battle: Battle, token: string | null | undefined): Side | null {
  if (!token) return null;
  if (battle.tokenA && battle.tokenA === token) return "A";
  if (battle.tokenB && battle.tokenB === token) return "B";
  return null;
}

function toFighterSlotView(bf: BattleFighterWithFighter): FighterSlotView {
  return {
    slot: bf.slot,
    fighterId: bf.fighterId,
    name: bf.fighter.name,
    emoji: bf.fighter.emoji,
    maxHp: bf.maxHp,
    currentHp: bf.currentHp,
    hpPercent: bf.maxHp > 0 ? Math.round((bf.currentHp / bf.maxHp) * 100) : 0,
    fainted: bf.fainted,
    statuses: bf.statuses
      .slice()
      .sort((a, b) => a.id - b.id)
      .map(toActiveStatus),
  };
}

function toSideView(battle: BattleWithFighters, side: Side): SideView {
  const fighters = battle.fighters
    .filter((f) => f.side === side)
    .sort((a, b) => a.slot - b.slot)
    .map(toFighterSlotView);
  const active = findActiveBattleFighter(battle, side);
  return {
    activeSlot: activeSlot(battle, side),
    fighters,
    needsSwitch: battle.status === "in_progress" && (active?.fainted ?? false),
  };
}

export type StateOptions = { token?: string | null; afterBatchId?: number };

export async function getBattleState(battleId: string, options: StateOptions = {}): Promise<BattleStateView> {
  const battle = await loadBattle(battleId);
  const you = sideForToken(battle, options.token);
  const [log, batchRows] = await Promise.all([
    prisma.battleLogEntry.findMany({
      where: { battleId },
      orderBy: [{ turnNumber: "asc" }, { id: "asc" }],
      include: {
        actorBattleFighter: { include: { fighter: true } },
        targetBattleFighter: { include: { fighter: true } },
      },
    }),
    prisma.battleEventBatch.findMany({ where: { battleId }, orderBy: { id: "asc" } }),
  ]);
  const history = batchRows.map(
    (row): EventBatch => ({
      id: row.id,
      turnNumber: row.turnNumber,
      createdAt: row.createdAt.getTime(),
      events: JSON.parse(row.eventsJson) as TurnEvent[],
    })
  );
  const after = options.afterBatchId;

  const status = battle.status as BattleStatus;
  return {
    id: battle.id,
    status,
    mode: battle.controllerB === "ai" ? "ai" : "pvp",
    turnNumber: battle.turnNumber,
    goofyMode: battle.goofyMode,
    arena: isArena(battle.arena) ? battle.arena : "grassland",
    environment: battle.environment ? { name: battle.environment, turnsRemaining: battle.environmentTurnsRemaining } : null,
    winner: status === "team_a_won" ? "A" : status === "team_b_won" ? "B" : null,
    names: { A: battle.nameA, B: battle.nameB },
    controllers: { A: controllerOf(battle, "A"), B: controllerOf(battle, "B") },
    you,
    joined: { A: true, B: battle.tokenB != null || controllerOf(battle, "B") === "ai" },
    pending: { A: battle.pendingActionA != null, B: battle.pendingActionB != null },
    sideA: toSideView(battle, "A"),
    sideB: toSideView(battle, "B"),
    log: log.map((entry) => ({
      turnNumber: entry.turnNumber,
      actorSide: entry.actorBattleFighter.side as Side,
      actorName: entry.actorBattleFighter.fighter.name,
      actionType: entry.actionType,
      actionText: entry.actionText,
      targetName: entry.targetBattleFighter?.fighter.name ?? null,
      damageDealt: entry.damageDealt,
      narrative: entry.narrative,
    })),
    history,
    commented: await listOwnFeedback(battleId, you),
    latestBatchId: history[history.length - 1]?.id ?? 0,
    serverTime: Date.now(),
    batches: after === undefined ? history : history.filter((b) => b.id > after),
  };
}

// A cheap fingerprint of everything a state view shows, for the live stream to
// poll without building the whole view. Every change a viewer can see writes
// the Battle row (bumping updatedAt), adds a batch, or (a first team drafted
// in the lobby, which leaves the Battle row alone) adds fighters. Null if the
// battle is gone.
export async function getBattleVersion(battleId: string): Promise<string | null> {
  const [battle, latest, fighters] = await Promise.all([
    prisma.battle.findUnique({ where: { id: battleId }, select: { updatedAt: true } }),
    prisma.battleEventBatch.findFirst({ where: { battleId }, orderBy: { id: "desc" }, select: { id: true } }),
    prisma.battleFighter.count({ where: { battleId } }),
  ]);
  return battle ? `${battle.updatedAt.getTime()}:${latest?.id ?? 0}:${fighters}` : null;
}

async function recordBatch(battleId: string, turnNumber: number, events: TurnEvent[]): Promise<void> {
  if (events.length === 0) return;
  await prisma.battleEventBatch.create({ data: { battleId, turnNumber, eventsJson: JSON.stringify(events) } });
}

export async function pickAiAction(aiFighterId: number, rng: () => number = Math.random): Promise<BattleAction> {
  const presets = await getPresetMoves(aiFighterId);
  const text = presets[Math.floor(rng() * presets.length)] ?? presets[0];
  return { type: "move", text };
}

export function pickAiSwitchTarget(battle: BattleWithFighters, side: Side): number {
  const candidate = battle.fighters
    .filter((f) => f.side === side && !f.fainted)
    .sort((a, b) => a.slot - b.slot)[0];
  if (!candidate) throw new Error(`Side ${side} has no non-fainted fighters left`);
  return candidate.slot;
}

function parsePendingAction(raw: string | null): BattleAction | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as BattleAction;
  } catch {
    return null;
  }
}

function isResolving(battle: Battle): boolean {
  return battle.resolvingSince != null && Date.now() - battle.resolvingSince.getTime() < RESOLVE_LOCK_STALE_MS;
}

// Replacing a just-fainted fighter is free: it doesn't consume a turn or let
// the opponent act. It's bookkeeping attached to the turn that already
// happened and caused the faint, not a new turn of its own.
async function freeSwitch(battle: BattleWithFighters, side: Side, toSlot: number): Promise<void> {
  assertValidSwitchTarget(battle, side, toSlot);
  const recorder = new EventRecorder(
    { A: findActiveBattleFighter(battle, "A")?.currentHp ?? 0, B: findActiveBattleFighter(battle, "B")?.currentHp ?? 0 },
    { A: battle.activeSlotA, B: battle.activeSlotB }
  );
  await applySwitch(battle, side, toSlot, battle.turnNumber, recorder);
  await recordBatch(battle.id, battle.turnNumber, recorder.events);
}

// A side's choice for the coming turn. Held until the other side has chosen
// too (or, for an AI opponent, chosen on the spot), then the turn runs.
//
// `forTurn` is the turn number the client was looking at when it chose. A
// choice made on a stale board (the turn resolved while the buttons were
// still up) is refused rather than silently becoming next turn's move, and so
// is a second choice for a turn this side has already chosen for.
export async function submitAction(
  battleId: string,
  side: Side,
  action: BattleAction,
  rng: () => number = Math.random,
  options: { forTurn?: number } = {}
): Promise<BattleStateView> {
  const battle = await loadBattle(battleId);
  if (battle.status === "waiting_for_opponent") throw new BattleEngineError("not_started");
  if (battle.status !== "in_progress") throw new BattleEngineError("battle_over");
  if (controllerOf(battle, side) !== "human") throw new BattleEngineError("not_your_side");
  if (isResolving(battle)) throw new BattleEngineError("resolving");
  if (options.forTurn !== undefined && options.forTurn !== battle.turnNumber) {
    throw new BattleEngineError("stale_turn");
  }

  const active = getActiveBattleFighter(battle, side);
  if (active.fainted) {
    if (action.type !== "switch") throw new BattleEngineError("must_switch");
    await freeSwitch(battle, side, action.toSlot);
    return getBattleState(battleId, { token: side === "A" ? battle.tokenA : battle.tokenB });
  }

  if ((side === "A" ? battle.pendingActionA : battle.pendingActionB) != null) {
    throw new BattleEngineError("already_chosen");
  }
  if (action.type === "switch") assertValidSwitchTarget(battle, side, action.toSlot);
  if (action.type === "move" && !action.text.trim()) throw new BattleEngineError("invalid_action");

  await prisma.battle.update({
    where: { id: battleId },
    data: side === "A" ? { pendingActionA: JSON.stringify(action) } : { pendingActionB: JSON.stringify(action) },
  });
  await resolveIfReady(battleId, rng);
  return getBattleState(battleId, { token: side === "A" ? battle.tokenA : battle.tokenB });
}

// Runs the turn if every side has an action. An AI side's action is chosen
// here, on the spot. Guarded by a lock so two requests that both see a full
// set of actions resolve it once between them.
async function resolveIfReady(battleId: string, rng: () => number): Promise<void> {
  const battle = await loadBattle(battleId);
  if (battle.status !== "in_progress") return;

  const actions: Partial<Record<Side, BattleAction>> = {};
  for (const side of SIDES) {
    if (controllerOf(battle, side) === "human") {
      const pending = parsePendingAction(side === "A" ? battle.pendingActionA : battle.pendingActionB);
      if (!pending) return;
      actions[side] = pending;
    } else {
      const ai = getActiveBattleFighter(battle, side);
      // The AI's move pick draws from its own randomness rather than the
      // injected rng, so a test's hand-verified damage draws line up the same
      // whether or not an AI side is choosing.
      actions[side] = ai.fainted
        ? { type: "switch", toSlot: pickAiSwitchTarget(battle, side) }
        : await pickAiAction(ai.fighterId);
    }
  }

  const staleBefore = new Date(Date.now() - RESOLVE_LOCK_STALE_MS);
  const locked = await prisma.battle.updateMany({
    where: { id: battleId, OR: [{ resolvingSince: null }, { resolvingSince: { lt: staleBefore } }] },
    data: { resolvingSince: new Date(), pendingActionA: null, pendingActionB: null },
  });
  if (locked.count === 0) return;

  try {
    const fresh = await loadBattle(battleId);
    const events = await resolveTurn(fresh, actions as TurnActions, rng);

    // An AI side has no UI to wait on a forced replacement — do it now, as
    // part of the same batch of beats.
    const post = await loadBattle(battleId);
    if (post.status === "in_progress") {
      const recorder = new EventRecorder(
        { A: getActiveBattleFighter(post, "A").currentHp, B: getActiveBattleFighter(post, "B").currentHp },
        { A: post.activeSlotA, B: post.activeSlotB }
      );
      for (const side of SIDES) {
        if (controllerOf(post, side) !== "ai") continue;
        if (!getActiveBattleFighter(post, side).fainted) continue;
        await applySwitch(post, side, pickAiSwitchTarget(post, side), post.turnNumber, recorder);
      }
      events.push(...recorder.events);
    }
    await recordBatch(battleId, fresh.turnNumber + 1, events);
  } finally {
    await prisma.battle.update({ where: { id: battleId }, data: { resolvingSince: null } });
  }
}

// Convenience for the single-human case (AI battles and tests): act for
// whichever side a person controls.
export async function submitTurnAction(
  battleId: string,
  action: BattleAction,
  rng: () => number = Math.random
): Promise<BattleStateView> {
  const battle = await prisma.battle.findUnique({ where: { id: battleId } });
  if (!battle) throw new BattleEngineError("not_found");
  const humanSide: Side = battle.controllerA === "human" ? "A" : "B";
  const opponent = otherSide(humanSide);
  if (controllerOf(battle, opponent) === "human") {
    throw new Error("submitTurnAction is for battles with one human side; use submitAction with a side");
  }
  return submitAction(battleId, humanSide, action, rng);
}

// Dev/test teardown. Everything hangs off the battle row.
export async function deleteBattle(battleId: string): Promise<void> {
  await prisma.$transaction([
    prisma.battleFeedback.deleteMany({ where: { battleId } }),
    prisma.battleTurnContext.deleteMany({ where: { battleId } }),
    prisma.battleLogEntry.deleteMany({ where: { battleId } }),
    prisma.battleEventBatch.deleteMany({ where: { battleId } }),
    prisma.battleFighterStatus.deleteMany({ where: { battleFighter: { battleId } } }),
    prisma.battleFighter.deleteMany({ where: { battleId } }),
    prisma.battle.deleteMany({ where: { id: battleId } }),
  ]);
}
