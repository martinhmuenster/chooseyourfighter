import type { Battle, BattleFighter, BattleFighterStatus, Fighter, Status } from "@prisma/client";
import { prisma } from "./db";
import { getLLMProvider } from "./llm";
import type {
  ActiveStatus,
  Magnitude,
  TurnActionOutcome,
  TurnResolutionContext,
  TurnResolutionSide,
} from "./llm";
import { getOrCreateMoveCapability, getPresetMoves } from "./move-service";
import {
  applyStatusChanges,
  clearStatuses,
  decrementStatuses,
  resolveStatusesForApplication,
  tickStatuses,
  type StatusChange,
} from "./battle-status";
import { composeMoveBeats, composeMoveNarrative, type TurnEventKind } from "./battle-narrative";
import { isDev } from "./utils";
import { TEAM_SIZE } from "./constants";

export type Side = "A" | "B";

export class BattleEngineError extends Error {
  constructor(public code: "battle_over" | "must_switch" | "invalid_switch_target" | "not_found") {
    super(code);
  }
}

export type BattleAction = { type: "move"; text: string } | { type: "switch"; toSlot: number };

type BattleFighterWithFighter = BattleFighter & {
  fighter: Fighter;
  statuses: (BattleFighterStatus & { status: Status })[];
};
type BattleWithFighters = Battle & { fighters: BattleFighterWithFighter[] };

const FALLBACK_CAPABILITY = 40;
const FALLBACK_CRITICAL_HIT_RATE = 15;
const FALLBACK_GOOFINESS = 40;

function otherSide(side: Side): Side {
  return side === "A" ? "B" : "A";
}

// v1 always has exactly one human-controlled side; this is the seam a future
// hotseat/network mode would replace (both sides could be "human").
function getHumanSide(battle: Battle): Side {
  if (battle.controllerA === "human") return "A";
  if (battle.controllerB === "human") return "B";
  throw new Error("Battle has no human-controlled side");
}

function activeSlot(battle: Battle, side: Side): number {
  return side === "A" ? battle.activeSlotA : battle.activeSlotB;
}

function getActiveBattleFighter(battle: BattleWithFighters, side: Side): BattleFighterWithFighter {
  const slot = activeSlot(battle, side);
  const bf = battle.fighters.find((f) => f.side === side && f.slot === slot);
  if (!bf) throw new Error(`No active BattleFighter for side ${side} slot ${slot}`);
  return bf;
}

async function loadBattle(battleId: string): Promise<BattleWithFighters> {
  const battle = await prisma.battle.findUnique({
    where: { id: battleId },
    include: { fighters: { include: { fighter: true, statuses: { include: { status: true } } } } },
  });
  if (!battle) throw new BattleEngineError("not_found");
  return battle;
}

export async function createBattle(
  playerFighterIds: number[],
  aiFighterIds: number[],
  goofyMode = false
): Promise<Battle> {
  if (playerFighterIds.length !== TEAM_SIZE || new Set(playerFighterIds).size !== TEAM_SIZE) {
    throw new Error(`playerFighterIds must be ${TEAM_SIZE} distinct fighter ids`);
  }
  if (aiFighterIds.length !== TEAM_SIZE || new Set(aiFighterIds).size !== TEAM_SIZE) {
    throw new Error(`aiFighterIds must be ${TEAM_SIZE} distinct fighter ids`);
  }

  const fighters = await prisma.fighter.findMany({
    where: { id: { in: [...playerFighterIds, ...aiFighterIds] } },
  });
  const byId = new Map(fighters.map((f) => [f.id, f]));

  return prisma.$transaction(async (tx) => {
    const battle = await tx.battle.create({ data: { goofyMode } });

    const rows: { side: Side; ids: number[] }[] = [
      { side: "A", ids: playerFighterIds },
      { side: "B", ids: aiFighterIds },
    ];
    for (const { side, ids } of rows) {
      for (const [slot, fighterId] of ids.entries()) {
        const fighter = byId.get(fighterId);
        if (!fighter) throw new Error(`Unknown fighter id ${fighterId}`);
        await tx.battleFighter.create({
          data: {
            battleId: battle.id,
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
    return battle;
  });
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

// One beat of a turn, in the order it actually resolved. The client plays
// these back with a pause between each so the order of operations is visible
// instead of the whole turn landing at once. `activeHp` and `activeSlot` are
// snapshots taken immediately after the beat, so HP bars can step in time
// with the text.
export type TurnEvent = {
  kind: TurnEventKind;
  text: string;
  side: Side | null;
  activeHp: { A: number; B: number };
  activeSlot: { A: number; B: number };
};

export type TurnResultView = BattleStateView & { events: TurnEvent[] };

export type BattleStateView = {
  id: string;
  status: string;
  turnNumber: number;
  goofyMode: boolean;
  winner: Side | null;
  sideA: SideView;
  sideB: SideView;
  log: LogEntryView[];
};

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
      .map((s) => ({ name: s.status.name, turnsRemaining: s.turnsRemaining })),
  };
}

function toSideView(battle: BattleWithFighters, side: Side): SideView {
  const fighters = battle.fighters
    .filter((f) => f.side === side)
    .sort((a, b) => a.slot - b.slot)
    .map(toFighterSlotView);
  const active = getActiveBattleFighter(battle, side);
  return {
    activeSlot: activeSlot(battle, side),
    fighters,
    needsSwitch: battle.status === "in_progress" && active.fainted,
  };
}

export async function getBattleState(battleId: string): Promise<BattleStateView> {
  const battle = await loadBattle(battleId);
  const log = await prisma.battleLogEntry.findMany({
    where: { battleId },
    orderBy: [{ turnNumber: "asc" }, { id: "asc" }],
    include: {
      actorBattleFighter: { include: { fighter: true } },
      targetBattleFighter: { include: { fighter: true } },
    },
  });

  return {
    id: battle.id,
    status: battle.status,
    turnNumber: battle.turnNumber,
    goofyMode: battle.goofyMode,
    winner:
      battle.status === "team_a_won" ? "A" : battle.status === "team_b_won" ? "B" : null,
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
  };
}

// Higher Speed acts first; ties broken by a coin flip. `rng` is injectable so
// tests can force a deterministic outcome.
export function computeTurnOrder(speedA: number, speedB: number, rng: () => number = Math.random): Side {
  if (speedA > speedB) return "A";
  if (speedB > speedA) return "B";
  return rng() < 0.5 ? "A" : "B";
}

export async function pickAiAction(
  aiFighterId: number,
  rng: () => number = Math.random
): Promise<BattleAction> {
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

async function applySwitch(
  battle: BattleWithFighters,
  side: Side,
  toSlot: number,
  turnNumber: number,
  sentOutBy: "human" | "ai"
): Promise<BattleFighterWithFighter> {
  const target = battle.fighters.find((f) => f.side === side && f.slot === toSlot);
  if (!target || target.fainted) throw new BattleEngineError("invalid_switch_target");

  // Conditions don't follow a fighter off the field.
  const outgoing = getActiveBattleFighter(battle, side);
  if (outgoing.id !== target.id) await clearStatuses(outgoing.id);

  if (side === "A") {
    await prisma.battle.update({ where: { id: battle.id }, data: { activeSlotA: toSlot } });
  } else {
    await prisma.battle.update({ where: { id: battle.id }, data: { activeSlotB: toSlot } });
  }

  const narrative =
    sentOutBy === "ai"
      ? `The opponent sends out ${target.fighter.name}!`
      : `${target.fighter.name} was sent out.`;
  await prisma.battleLogEntry.create({
    data: {
      battleId: battle.id,
      turnNumber,
      actorBattleFighterId: target.id,
      actionType: "switch",
      actionText: `switch to ${target.fighter.name}`,
      narrative,
    },
  });

  return target;
}

// Every landed hit is scaled down toward this mean so repeated uses of the
// "same" matchup don't feel robotic, and clamped so a Gaussian tail can't
// zero out or wildly inflate a hit — "slight", per the design ask.
const DAMAGE_REDUCTION_MEAN = 0.85;
const DAMAGE_REDUCTION_STDDEV = 0.08;
const DAMAGE_REDUCTION_MIN = 0.6;
const DAMAGE_REDUCTION_MAX = 1.05;

const CRIT_MULTIPLIER_MIN = 1.3;
const CRIT_MULTIPLIER_MAX = 2.0;

// Box-Muller transform: two uniform samples in, one standard-normal sample out.
function sampleNormal(mean: number, stddev: number, rng: () => number): number {
  const u1 = Math.max(rng(), Number.EPSILON);
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z * stddev;
}

export type DamageVarianceResult = { damage: number; isCrit: boolean };

// Applies the "slight randomization and reduction" (normal distribution
// centered on DAMAGE_REDUCTION_MEAN) and then, separately, the fighter's own
// critical-hit chance for this move (a 1.3x-2.0x boost on top). `rng` is
// injectable so tests can force a specific draw.
export function applyDamageVariance(
  rawDamage: number,
  criticalHitRate: number,
  rng: () => number = Math.random
): DamageVarianceResult {
  if (rawDamage <= 0) return { damage: 0, isCrit: false };

  const factor = Math.min(
    DAMAGE_REDUCTION_MAX,
    Math.max(DAMAGE_REDUCTION_MIN, sampleNormal(DAMAGE_REDUCTION_MEAN, DAMAGE_REDUCTION_STDDEV, rng))
  );
  const isCrit = rng() * 100 < criticalHitRate;
  const critMultiplier = isCrit ? CRIT_MULTIPLIER_MIN + rng() * (CRIT_MULTIPLIER_MAX - CRIT_MULTIPLIER_MIN) : 1;

  return { damage: Math.max(0, Math.round(rawDamage * factor * critMultiplier)), isCrit };
}

// Turns one of the LLM's percentages into an HP number. Naming the basis is
// what lets a single shape express an ordinary attack (capability), a
// self-destruct (maxHp), and drain or recoil (damageDealt).
export type MagnitudeContext = { capability: number; maxHp: number; damageDealt: number };

export function resolveMagnitude(magnitude: Magnitude | null, ctx: MagnitudeContext): number {
  if (!magnitude) return 0;
  const basis =
    magnitude.of === "capability" ? ctx.capability : magnitude.of === "maxHp" ? ctx.maxHp : ctx.damageDealt;
  return Math.max(0, Math.round((basis * magnitude.percent) / 100));
}

// Goofy mode: a battle-wide toggle chosen at draft time that rewards absurd
// moves and punishes po-faced ones. Goofiness is a property of the move itself
// (the Move table), so a pie to the face hits hard for everyone. The curve is
// centred rather than a pure bonus — a maximally serious move is halved and a
// maximally absurd one lands at 1.5x — so switching the mode on changes which
// moves are good without inflating damage across the board. Inert in a normal
// battle.
export const MAX_GOOFINESS = 127;
export const GOOFY_MIN_MULTIPLIER = 0.5;
export const GOOFY_MAX_MULTIPLIER = 1.5;

export function goofyMultiplier(goofiness: number, goofyMode: boolean): number {
  if (!goofyMode) return 1;
  const clamped = Math.min(MAX_GOOFINESS, Math.max(0, goofiness));
  return (
    GOOFY_MIN_MULTIPLIER +
    (clamped / MAX_GOOFINESS) * (GOOFY_MAX_MULTIPLIER - GOOFY_MIN_MULTIPLIER)
  );
}

// The single knob for battle pacing. Capability tops out at 127 while even a
// very tough fighter has ~70 HP, so an unscaled capability-based hit deletes a
// health bar in one or two turns. At 0.4 an ordinary exchange (capability ~70
// judged in the effective band) runs about four turns to a knockout. Lower it
// for longer battles, raise it for shorter ones.
export const ATTACK_DAMAGE_SCALE = 0.4;

// Only the capability basis needs that reconciliation. A maxHp-based hit is
// already expressed relative to the target's own health, and a damageDealt
// one is derived from an already-scaled number.
export function resolveAttackDamage(magnitude: Magnitude | null, ctx: MagnitudeContext): number {
  const raw = resolveMagnitude(magnitude, ctx);
  if (magnitude?.of !== "capability") return raw;
  return Math.round(raw * ATTACK_DAMAGE_SCALE);
}

function assertValidSwitchTarget(battle: BattleWithFighters, side: Side, toSlot: number) {
  const current = activeSlot(battle, side);
  if (toSlot === current) throw new BattleEngineError("invalid_switch_target");
  const target = battle.fighters.find((f) => f.side === side && f.slot === toSlot);
  if (!target || target.fainted) throw new BattleEngineError("invalid_switch_target");
}

// One side's move after the engine has turned percentages into HP.
type AppliedOutcome = {
  actionOccurred: boolean;
  isCrit: boolean;
  opponentDamage: number;
  opponentHeal: number;
  selfDamage: number;
  selfHeal: number;
  // The LLM's raw reported percentage against the opponent, kept purely as an
  // internal diagnostic (see the BattleLogEntry.effectiveness schema comment).
  reportedPercent: number | null;
  outcome: TurnActionOutcome;
};

export async function submitTurnAction(
  battleId: string,
  humanAction: BattleAction,
  rng: () => number = Math.random
): Promise<TurnResultView> {
  const battle = await loadBattle(battleId);
  if (battle.status !== "in_progress") throw new BattleEngineError("battle_over");

  const humanSide = getHumanSide(battle);
  const aiSide = otherSide(humanSide);

  // Beats accumulate in resolution order. `hp`/`slot` below are mutated as the
  // turn proceeds, so each beat captures the state at the moment it happened.
  const events: TurnEvent[] = [];
  const liveHp: Record<Side, number> = { A: 0, B: 0 };
  const liveSlot: Record<Side, number> = { A: battle.activeSlotA, B: battle.activeSlotB };
  const record = (kind: TurnEventKind, text: string, side: Side | null) => {
    events.push({
      kind,
      text,
      side,
      activeHp: { ...liveHp },
      activeSlot: { ...liveSlot },
    });
  };

  const humanActive = getActiveBattleFighter(battle, humanSide);

  if (humanActive.fainted) {
    // Replacing a just-fainted fighter is free: it doesn't consume a turn or
    // let the opponent act. It's bookkeeping attached to the turn that
    // already happened and caused the faint, not a new turn of its own —
    // exactly like the AI's own post-faint replacement further below.
    if (humanAction.type !== "switch") throw new BattleEngineError("must_switch");
    assertValidSwitchTarget(battle, humanSide, humanAction.toSlot);
    const sentOut = await applySwitch(battle, humanSide, humanAction.toSlot, battle.turnNumber, "human");
    liveSlot[humanSide] = sentOut.slot;
    liveHp[humanSide] = sentOut.currentHp;
    liveHp[aiSide] = getActiveBattleFighter(battle, aiSide).currentHp;
    record("switch", `${sentOut.fighter.name} was sent out.`, humanSide);
    return { ...(await getBattleState(battle.id)), events };
  }
  if (humanAction.type === "switch") {
    assertValidSwitchTarget(battle, humanSide, humanAction.toSlot);
  }

  const aiActive = getActiveBattleFighter(battle, aiSide);
  const aiAction: BattleAction = aiActive.fainted
    ? { type: "switch", toSlot: pickAiSwitchTarget(battle, aiSide) }
    : await pickAiAction(aiActive.fighterId);

  const turnNumber = battle.turnNumber + 1;
  const actionBySide: Record<Side, BattleAction> = {
    [humanSide]: humanAction,
    [aiSide]: aiAction,
  } as Record<Side, BattleAction>;

  // Switches resolve immediately, before any LLM call — a switch preempts
  // the incoming attack, which now targets the newly-active fighter.
  const active: Record<Side, BattleFighterWithFighter> = { A: humanSide === "A" ? humanActive : aiActive, B: humanSide === "B" ? humanActive : aiActive };
  liveHp.A = active.A.currentHp;
  liveHp.B = active.B.currentHp;
  for (const side of ["A", "B"] as const) {
    const action = actionBySide[side];
    if (action.type === "switch") {
      active[side] = await applySwitch(battle, side, action.toSlot, turnNumber, side === humanSide ? "human" : "ai");
      liveSlot[side] = active[side].slot;
      liveHp[side] = active[side].currentHp;
      const text =
        side === humanSide
          ? `${active[side].fighter.name} was sent out.`
          : `The opponent sends out ${active[side].fighter.name}!`;
      record("switch", text, side);
    }
  }

  const moveTextBySide: Partial<Record<Side, string>> = {};
  for (const side of ["A", "B"] as const) {
    const action = actionBySide[side];
    if (action.type === "move") moveTextBySide[side] = action.text;
  }

  if (!moveTextBySide.A && !moveTextBySide.B) {
    await prisma.battle.update({ where: { id: battle.id }, data: { turnNumber } });
    return { ...(await getBattleState(battle.id)), events };
  }

  const moveStatsBySide: Partial<Record<Side, { capability: number; criticalHitRate: number; goofiness: number }>> = {};
  for (const side of ["A", "B"] as const) {
    const text = moveTextBySide[side];
    if (!text) continue;
    const result = await getOrCreateMoveCapability(active[side].fighterId, text);
    moveStatsBySide[side] = result.found
      ? {
          capability: result.capability.capability,
          criticalHitRate: result.capability.move.criticalHitRate,
          goofiness: result.capability.move.goofiness,
        }
      : {
          capability: FALLBACK_CAPABILITY,
          criticalHitRate: FALLBACK_CRITICAL_HIT_RATE,
          goofiness: FALLBACK_GOOFINESS,
        };
  }
  const capabilityBySide: Partial<Record<Side, number>> = {
    A: moveStatsBySide.A?.capability,
    B: moveStatsBySide.B?.capability,
  };

  const firstMover = computeTurnOrder(active.A.fighter.speed, active.B.fighter.speed);

  // Age out statuses before the referee sees them, so an early-cleared
  // condition (a fighter waking up) is already gone rather than being judged
  // as still in force. Draws no rng() for an unafflicted fighter.
  const statusesBySide: Record<Side, ActiveStatus[]> = { A: [], B: [] };
  for (const side of ["A", "B"] as const) {
    const tick = await tickStatuses(active[side].id, turnNumber, rng);
    statusesBySide[side] = tick.survivors;
    for (const name of tick.cleared) {
      record("status_cleared", `${active[side].fighter.name} is no longer ${name}.`, side);
    }
  }

  const context: TurnResolutionContext = {
    turnNumber,
    firstMover,
    sideA: toResolutionSide(active.A, statusesBySide.A, moveTextBySide.A, capabilityBySide.A),
    sideB: toResolutionSide(active.B, statusesBySide.B, moveTextBySide.B, capabilityBySide.B),
  };

  const llm = getLLMProvider();
  const llmResult = await llm.resolveTurn(context);
  const outcome = llmResult.ok
    ? llmResult.data
    : {
        sideA: moveTextBySide.A ? fallbackOutcome() : null,
        sideB: moveTextBySide.B ? fallbackOutcome() : null,
      };
  if (!llmResult.ok && isDev) {
    console.log(`[chooseyourfighter] resolveTurn failed (${llmResult.reason}), using fallback outcome`);
  }

  // Defense in depth: never trust the LLM to enforce game-critical
  // invariants. Process actions in speed order and cancel an action outright
  // if that side's own fighter already reached 0 HP earlier this same turn.
  const order: Side[] = firstMover === "A" ? ["A", "B"] : ["B", "A"];
  const hp: Record<Side, number> = { A: active.A.currentHp, B: active.B.currentHp };
  const applied: Record<Side, AppliedOutcome | null> = { A: null, B: null };

  for (const side of order) {
    const sideOutcome = side === "A" ? outcome.sideA : outcome.sideB;
    if (!sideOutcome || !moveTextBySide[side]) continue;
    const opponent = otherSide(side);

    if (hp[side] <= 0) {
      applied[side] = {
        actionOccurred: false,
        isCrit: false,
        opponentDamage: 0,
        opponentHeal: 0,
        selfDamage: 0,
        selfHeal: 0,
        reportedPercent: null,
        outcome: sideOutcome,
      };
      continue;
    }

    const capability = capabilityBySide[side] ?? FALLBACK_CAPABILITY;
    const criticalHitRate = moveStatsBySide[side]?.criticalHitRate ?? FALLBACK_CRITICAL_HIT_RATE;

    const goofyBoost = goofyMultiplier(
      moveStatsBySide[side]?.goofiness ?? FALLBACK_GOOFINESS,
      battle.goofyMode
    );
    const rawOpponentDamage = Math.round(
      resolveAttackDamage(sideOutcome.opponent.damage, {
        capability,
        maxHp: active[opponent].maxHp,
        damageDealt: 0,
      }) * goofyBoost
    );
    // Variance and crit apply to the attack only. A self-inflicted cost is a
    // stated amount, not a swing that can land better or worse.
    const { damage: opponentDamage, isCrit } = applyDamageVariance(rawOpponentDamage, criticalHitRate, rng);

    const selfCtx: MagnitudeContext = { capability, maxHp: active[side].maxHp, damageDealt: opponentDamage };
    const opponentCtx: MagnitudeContext = { capability, maxHp: active[opponent].maxHp, damageDealt: opponentDamage };
    const selfDamage = resolveAttackDamage(sideOutcome.self.damage, selfCtx);
    const selfHeal = resolveMagnitude(sideOutcome.self.heal, selfCtx);
    const opponentHeal = resolveMagnitude(sideOutcome.opponent.heal, opponentCtx);

    hp[opponent] = Math.min(active[opponent].maxHp, Math.max(0, hp[opponent] - opponentDamage + opponentHeal));
    hp[side] = Math.min(active[side].maxHp, Math.max(0, hp[side] - selfDamage + selfHeal));

    applied[side] = {
      actionOccurred: true,
      isCrit,
      opponentDamage,
      opponentHeal,
      selfDamage,
      selfHeal,
      reportedPercent: sideOutcome.opponent.damage?.percent ?? null,
      outcome: sideOutcome,
    };
  }

  for (const side of ["A", "B"] as const) {
    await prisma.battleFighter.update({
      where: { id: active[side].id },
      data: { currentHp: hp[side], fainted: hp[side] <= 0 },
    });
  }

  // Statuses land only on fighters still standing; a knocked-out fighter has
  // its conditions wiped below regardless.
  const statusChanges: Record<Side, { opponent: StatusChange; self: StatusChange } | null> = { A: null, B: null };
  for (const side of order) {
    const result = applied[side];
    if (!result || !result.actionOccurred) continue;
    const opponent = otherSide(side);
    const capability = capabilityBySide[side] ?? FALLBACK_CAPABILITY;
    statusChanges[side] = {
      opponent:
        hp[opponent] > 0
          ? await applyStatusChanges(
              active[opponent].id,
              turnNumber,
              await resolveStatusesForApplication(
                result.outcome.opponent.statusAdded,
                capability,
                "opponent"
              ),
              result.outcome.opponent.statusRemoved
            )
          : { applied: [], removed: [] },
      self:
        hp[side] > 0
          ? await applyStatusChanges(
              active[side].id,
              turnNumber,
              await resolveStatusesForApplication(result.outcome.self.statusAdded, capability, "self"),
              result.outcome.self.statusRemoved
            )
          : { applied: [], removed: [] },
    };
  }

  // Age active conditions once the turn's effects have all landed, then wipe
  // everything off anyone who fainted.
  const expiredBySide: Record<Side, string[]> = { A: [], B: [] };
  for (const side of ["A", "B"] as const) {
    if (hp[side] > 0) {
      expiredBySide[side] = await decrementStatuses(active[side].id, turnNumber);
    } else {
      await clearStatuses(active[side].id);
    }
  }

  const faintReported: Record<Side, boolean> = { A: false, B: false };
  for (const side of order) {
    const result = applied[side];
    const text = moveTextBySide[side];
    if (!result || !text) continue;
    const opponent = otherSide(side);
    const changes = statusChanges[side];

    const opponentFainted = hp[opponent] <= 0 && !faintReported[opponent];
    const selfFainted = hp[side] <= 0 && !faintReported[side];
    if (opponentFainted) faintReported[opponent] = true;
    if (selfFainted) faintReported[side] = true;

    const narrativeInput = {
      actorName: active[side].fighter.name,
      targetName: active[opponent].fighter.name,
      moveText: text,
      actionOccurred: result.actionOccurred,
      isCrit: result.isCrit,
      opponentDamage: result.opponentDamage,
      opponentHeal: result.opponentHeal,
      selfDamage: result.selfDamage,
      selfHeal: result.selfHeal,
      statusAppliedToOpponent: changes?.opponent.applied ?? [],
      statusAppliedToSelf: changes?.self.applied ?? [],
      statusRemovedFromOpponent: changes?.opponent.removed ?? [],
      statusRemovedFromSelf: changes?.self.removed ?? [],
      opponentFainted,
      selfFainted,
    };
    const narrative = composeMoveNarrative(narrativeInput);

    // Replay the beats in order, stepping HP as the damage and healing beats
    // go by so the bars move in time with the text rather than all at once.
    for (const beat of composeMoveBeats(narrativeInput)) {
      if (beat.kind === "damage" || beat.kind === "heal") {
        liveHp[opponent] = hp[opponent];
        liveHp[side] = hp[side];
      }
      record(beat.kind, beat.text, side);
    }

    await prisma.battleLogEntry.create({
      data: {
        battleId: battle.id,
        turnNumber,
        actorBattleFighterId: active[side].id,
        actionType: "move",
        actionText: text,
        targetBattleFighterId: active[opponent].id,
        damageDealt: result.opponentDamage,
        effectiveness: result.reportedPercent,
        narrative,
        effectsJson: JSON.stringify({
          isCrit: result.isCrit,
          opponentDamage: result.opponentDamage,
          opponentHeal: result.opponentHeal,
          selfDamage: result.selfDamage,
          selfHeal: result.selfHeal,
          statusChanges: changes,
          outcome: result.outcome,
        }),
      },
    });
  }

  for (const side of ["A", "B"] as const) {
    for (const name of expiredBySide[side]) {
      record("status_expired", `${active[side].fighter.name} is no longer ${name}.`, side);
    }
  }

  await prisma.battle.update({ where: { id: battle.id }, data: { turnNumber } });

  // Win condition: a side loses once all its fighters are fainted.
  const refreshed = await loadBattle(battle.id);
  for (const side of ["A", "B"] as const) {
    const allFainted = refreshed.fighters.filter((f) => f.side === side).every((f) => f.fainted);
    if (allFainted) {
      await prisma.battle.update({
        where: { id: battle.id },
        data: { status: side === "A" ? "team_b_won" : "team_a_won" },
      });
      record("battle_end", side === humanSide ? "You lost the battle." : "You won the battle!", null);
    }
  }

  // AI has no UI to wait on a forced switch — resolve it immediately.
  const postBattle = await loadBattle(battle.id);
  if (postBattle.status === "in_progress") {
    const aiActiveAfter = getActiveBattleFighter(postBattle, aiSide);
    if (aiActiveAfter.fainted) {
      const nextSlot = pickAiSwitchTarget(postBattle, aiSide);
      const sentOut = await applySwitch(postBattle, aiSide, nextSlot, turnNumber, "ai");
      liveSlot[aiSide] = sentOut.slot;
      liveHp[aiSide] = sentOut.currentHp;
      record("switch", `The opponent sends out ${sentOut.fighter.name}!`, aiSide);
    }
  }

  return { ...(await getBattleState(battle.id)), events };
}

function toResolutionSide(
  bf: BattleFighterWithFighter,
  statuses: ActiveStatus[],
  moveText: string | undefined,
  capability: number | undefined
): TurnResolutionSide {
  return {
    fighter: {
      name: bf.fighter.name,
      speed: bf.fighter.speed,
      currentHp: bf.currentHp,
      maxHp: bf.maxHp,
      statuses,
    },
    action: moveText ? { moveText, capability: capability ?? FALLBACK_CAPABILITY } : null,
  };
}

// Used when the referee call fails outright: an ordinary, unremarkable hit,
// leaving no conditions behind.
function fallbackOutcome(): TurnActionOutcome {
  return {
    opponent: {
      damage: { percent: 50, of: "capability" },
      heal: null,
      statusAdded: [],
      statusRemoved: [],
    },
    self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
  };
}
