// Resolves one turn of a battle given both sides' chosen actions. This is the
// heart of the engine and knows nothing about who chose the actions (a
// person, the built-in AI, a test) — that is battle-engine.ts's job.
import { prisma } from "./db";
import { getLLMProvider } from "./llm";
import type { ActiveEnvironment, ActiveStatus, TurnActionOutcome, TurnResolutionContext, TurnResolutionSide } from "./llm";
import { getOrCreateMoveCapability } from "./move-service";
import {
  applyStatusChanges,
  clearStatuses,
  decrementStatuses,
  loadStatuses,
  mechanicalSummary,
  mostIncapacitating,
  resolveStatusesForApplication,
  scaleStatusDuration,
  tickStatuses,
  type StatusChange,
} from "./battle-status";
import {
  applyDamageVariance,
  applyStatusModifiers,
  computeTurnOrder,
  goofyMultiplier,
  overTimeAmount,
  resolveAttackDamage,
  resolveMagnitude,
  type MagnitudeContext,
} from "./battle-damage";
import { composeMoveBeats, composeMoveNarrative, list } from "./battle-narrative";
import {
  BattleEngineError,
  EventRecorder,
  SIDES,
  activeSlot,
  getActiveBattleFighter,
  nameOf,
  otherSide,
  type BattleAction,
  type BattleFighterWithFighter,
  type BattleWithFighters,
  type Side,
  type TurnEvent,
} from "./battle-types";
import { isDev } from "./utils";

const FALLBACK_CAPABILITY = 40;
const FALLBACK_CRITICAL_HIT_RATE = 15;
const FALLBACK_GOOFINESS = 40;

export type TurnActions = Record<Side, BattleAction>;

export function assertValidSwitchTarget(battle: BattleWithFighters, side: Side, toSlot: number) {
  const current = activeSlot(battle, side);
  if (toSlot === current) throw new BattleEngineError("invalid_switch_target");
  const target = battle.fighters.find((f) => f.side === side && f.slot === toSlot);
  if (!target || target.fainted) throw new BattleEngineError("invalid_switch_target");
}

// Brings a fighter onto the field: conditions don't follow the outgoing one
// off it, the log gets a line, and the recorder gets a beat.
export async function applySwitch(
  battle: BattleWithFighters,
  side: Side,
  toSlot: number,
  turnNumber: number,
  recorder: EventRecorder
): Promise<BattleFighterWithFighter> {
  const target = battle.fighters.find((f) => f.side === side && f.slot === toSlot);
  if (!target || target.fainted) throw new BattleEngineError("invalid_switch_target");

  const outgoing = getActiveBattleFighter(battle, side);
  if (outgoing.id !== target.id) await clearStatuses(outgoing.id);

  await prisma.battle.update({
    where: { id: battle.id },
    data: side === "A" ? { activeSlotA: toSlot } : { activeSlotB: toSlot },
  });

  const narrative = `${nameOf(battle, side)} sent out ${target.fighter.name}!`;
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

  recorder.slot[side] = target.slot;
  recorder.hp[side] = target.currentHp;
  recorder.record("switch", narrative, side);
  return target;
}

type MoveStats = { capability: number; criticalHitRate: number; goofiness: number };

async function lookupMoveStats(fighterId: number, text: string): Promise<MoveStats> {
  const result = await getOrCreateMoveCapability(fighterId, text);
  return result.found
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

// One side's move after the engine has turned percentages into HP.
type AppliedOutcome = {
  actionOccurred: boolean;
  isCrit: boolean;
  opponentDamage: number;
  selfDamage: number;
  selfHeal: number;
  // The LLM's raw reported percentage against the opponent, kept purely as an
  // internal diagnostic (see the BattleLogEntry.effectiveness schema comment).
  reportedPercent: number | null;
  outcome: TurnActionOutcome;
  // Both fighters' HP the moment this move finished landing, so the beats
  // can step HP as it stood then rather than at the end of the turn.
  hpAfter: Record<Side, number>;
};

// Used when the referee call fails outright: an ordinary, unremarkable hit,
// leaving no conditions behind.
function fallbackOutcome(): TurnActionOutcome {
  return {
    opponent: { damage: { percent: 50, of: "capability" }, statusAdded: [], statusRemoved: [] },
    self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
  };
}

function toResolutionSide(
  bf: BattleFighterWithFighter,
  statuses: ActiveStatus[],
  moveText: string | undefined,
  capability: number
): TurnResolutionSide {
  return {
    fighter: { name: bf.fighter.name, statuses },
    action: moveText ? { moveText, capability } : null,
  };
}

export async function resolveTurn(
  battle: BattleWithFighters,
  actions: TurnActions,
  rng: () => number = Math.random
): Promise<TurnEvent[]> {
  const turnNumber = battle.turnNumber + 1;
  const active: Record<Side, BattleFighterWithFighter> = {
    A: getActiveBattleFighter(battle, "A"),
    B: getActiveBattleFighter(battle, "B"),
  };
  const recorder = new EventRecorder(
    { A: active.A.currentHp, B: active.B.currentHp },
    { A: battle.activeSlotA, B: battle.activeSlotB }
  );

  // Switches resolve immediately, before any LLM call — a switch preempts
  // the incoming attack, which now targets the newly-active fighter.
  for (const side of SIDES) {
    const action = actions[side];
    if (action.type === "switch") {
      active[side] = await applySwitch(battle, side, action.toSlot, turnNumber, recorder);
    }
  }

  const moveTextBySide: Partial<Record<Side, string>> = {};
  for (const side of SIDES) {
    const action = actions[side];
    if (action.type === "move") moveTextBySide[side] = action.text;
  }

  if (!moveTextBySide.A && !moveTextBySide.B) {
    await prisma.battle.update({ where: { id: battle.id }, data: { turnNumber } });
    return recorder.events;
  }

  const moveStatsBySide: Partial<Record<Side, MoveStats>> = {};
  for (const side of SIDES) {
    const text = moveTextBySide[side];
    if (text) moveStatsBySide[side] = await lookupMoveStats(active[side].fighterId, text);
  }
  const capabilityOf = (side: Side) => moveStatsBySide[side]?.capability ?? FALLBACK_CAPABILITY;

  // Age out statuses before the referee sees them, so an early-cleared
  // condition (a fighter waking up) is already gone rather than being judged
  // as still in force. Draws no rng() for an unafflicted fighter.
  const statusesBySide: Record<Side, ActiveStatus[]> = { A: [], B: [] };
  for (const side of SIDES) {
    const tick = await tickStatuses(active[side].id, turnNumber, rng);
    statusesBySide[side] = tick.survivors;
    for (const name of tick.cleared) {
      recorder.record("status_cleared", `${active[side].fighter.name} is no longer ${name}.`, side);
    }
  }

  // The engine's half of every condition: skip rolls now, damage modifiers
  // when the hit lands, over-time ticks at the end. The referee is shown the
  // same numbers and told to leave them alone.
  const mechanics = { A: mechanicalSummary(statusesBySide.A), B: mechanicalSummary(statusesBySide.B) };
  for (const side of SIDES) {
    if (!moveTextBySide[side]) continue;
    const chance = mechanics[side].skipChance;
    if (chance > 0 && rng() * 100 < chance) {
      const blame = mostIncapacitating(statusesBySide[side]) ?? "unable to act";
      recorder.record("skipped", `${active[side].fighter.name} is ${blame} and can't move!`, side);
      delete moveTextBySide[side];
    }
  }

  // The field condition in force this turn, if it has become active yet.
  const environment: ActiveEnvironment | null =
    battle.environment && battle.environmentActiveFromTurn <= turnNumber
      ? { name: battle.environment, turnsRemaining: battle.environmentTurnsRemaining }
      : null;

  const firstMover = computeTurnOrder(
    active.A.fighter.speed * mechanics.A.speedMultiplier,
    active.B.fighter.speed * mechanics.B.speedMultiplier,
    rng
  );
  const order: Side[] = firstMover === "A" ? ["A", "B"] : ["B", "A"];
  const hp: Record<Side, number> = { A: active.A.currentHp, B: active.B.currentHp };
  const applied: Record<Side, AppliedOutcome | null> = { A: null, B: null };

  if (moveTextBySide.A || moveTextBySide.B) {
    const context: TurnResolutionContext = {
      turnNumber,
      environment,
      firstMover,
      sideA: toResolutionSide(active.A, statusesBySide.A, moveTextBySide.A, capabilityOf("A")),
      sideB: toResolutionSide(active.B, statusesBySide.B, moveTextBySide.B, capabilityOf("B")),
    };
    const llmResult = await getLLMProvider().resolveTurn(context);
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
    for (const side of order) {
      const sideOutcome = side === "A" ? outcome.sideA : outcome.sideB;
      if (!sideOutcome || !moveTextBySide[side]) continue;
      const opponent = otherSide(side);

      if (hp[side] <= 0) {
        applied[side] = {
          actionOccurred: false,
          isCrit: false,
          opponentDamage: 0,
          selfDamage: 0,
          selfHeal: 0,
          reportedPercent: null,
          outcome: sideOutcome,
          hpAfter: { ...hp },
        };
        continue;
      }

      const stats = moveStatsBySide[side];
      const capability = capabilityOf(side);
      const goofyBoost = goofyMultiplier(stats?.goofiness ?? FALLBACK_GOOFINESS, battle.goofyMode);
      const rawOpponentDamage = applyStatusModifiers(
        Math.round(
          resolveAttackDamage(sideOutcome.opponent.damage, {
            capability,
            maxHp: active[opponent].maxHp,
            damageDealt: 0,
          }) * goofyBoost
        ),
        mechanics[side].attackMultiplier,
        mechanics[opponent].defenseMultiplier
      );
      // Variance and crit apply to the attack only. A self-inflicted cost is a
      // stated amount, not a swing that can land better or worse.
      const { damage: rolledDamage, isCrit } = applyDamageVariance(
        rawOpponentDamage,
        stats?.criticalHitRate ?? FALLBACK_CRITICAL_HIT_RATE,
        rng
      );

      // Damage is capped at what the target has left, so the log never
      // claims a bigger hit than the fighter had HP.
      const opponentDamage = Math.min(rolledDamage, hp[opponent]);
      hp[opponent] -= opponentDamage;
      const selfCtx: MagnitudeContext = { capability, maxHp: active[side].maxHp, damageDealt: opponentDamage };
      const selfDamage = Math.min(resolveAttackDamage(sideOutcome.self.damage, selfCtx), hp[side]);
      const selfHeal = Math.min(resolveMagnitude(sideOutcome.self.heal, selfCtx), active[side].maxHp - (hp[side] - selfDamage));
      hp[side] = hp[side] - selfDamage + selfHeal;

      applied[side] = {
        actionOccurred: true,
        isCrit,
        opponentDamage,
        selfDamage,
        selfHeal,
        reportedPercent: sideOutcome.opponent.damage?.percent ?? null,
        outcome: sideOutcome,
        hpAfter: { ...hp },
      };
    }
  }

  const writeHp = async () => {
    for (const side of SIDES) {
      await prisma.battleFighter.update({
        where: { id: active[side].id },
        data: { currentHp: hp[side], fainted: hp[side] <= 0 },
      });
    }
  };
  await writeHp();

  // Statuses land only on fighters still standing; a knocked-out fighter has
  // its conditions wiped below regardless.
  const statusChanges: Record<Side, { opponent: StatusChange; self: StatusChange } | null> = { A: null, B: null };
  for (const side of order) {
    const result = applied[side];
    if (!result || !result.actionOccurred) continue;
    const opponent = otherSide(side);
    const capability = capabilityOf(side);
    const none: StatusChange = { applied: [], removed: [] };
    statusChanges[side] = {
      opponent:
        hp[opponent] > 0
          ? await applyStatusChanges(
              active[opponent].id,
              turnNumber,
              await resolveStatusesForApplication(result.outcome.opponent.statusAdded, capability, "opponent"),
              result.outcome.opponent.statusRemoved
            )
          : none,
      self:
        hp[side] > 0
          ? await applyStatusChanges(
              active[side].id,
              turnNumber,
              await resolveStatusesForApplication(result.outcome.self.statusAdded, capability, "self"),
              result.outcome.self.statusRemoved
            )
          : none,
    };
  }

  // The field, carried through the beats loop so a move that changes it is
  // narrated as doing so ("whale used rain dance! It is now raining!"). Applied
  // in speed order, so when both sides set one the second mover's wins. A
  // change is an achievement, so its length scales with the mover's skill
  // like a status inflicted on the opponent; one that scales to nothing is
  // dropped.
  let field = { name: battle.environment, turnsRemaining: battle.environmentTurnsRemaining, activeFromTurn: battle.environmentActiveFromTurn };

  const faintReported: Record<Side, boolean> = { A: false, B: false };
  for (const side of order) {
    const result = applied[side];
    const text = moveTextBySide[side];
    if (!result || !text) continue;
    const opponent = otherSide(side);
    const changes = statusChanges[side];

    let environmentSet: string | null = null;
    let environmentCleared: string | null = null;
    const change = result.actionOccurred ? result.outcome.environment : null;
    if (change && change.duration === 0) {
      if (field.name) {
        environmentCleared = field.name;
        field = { name: null, turnsRemaining: 0, activeFromTurn: 0 };
      }
    } else if (change) {
      const duration = scaleStatusDuration(change.duration, capabilityOf(side), "bane", "opponent");
      if (duration > 0) {
        if (field.name && field.name !== change.name) environmentCleared = field.name;
        field = { name: change.name, turnsRemaining: duration, activeFromTurn: turnNumber + 1 };
        environmentSet = change.name;
      }
    }

    // Judged from the HP as it stood when THIS move finished, not the end of
    // the turn: the first mover must not announce a faint that the second
    // mover's attack is about to cause.
    const opponentFainted = result.hpAfter[opponent] <= 0 && !faintReported[opponent];
    const selfFainted = result.hpAfter[side] <= 0 && !faintReported[side];
    if (opponentFainted) faintReported[opponent] = true;
    if (selfFainted) faintReported[side] = true;

    const narrativeInput = {
      actorName: active[side].fighter.name,
      targetName: active[opponent].fighter.name,
      moveText: text,
      actionOccurred: result.actionOccurred,
      isCrit: result.isCrit,
      opponentDamage: result.opponentDamage,
      selfDamage: result.selfDamage,
      selfHeal: result.selfHeal,
      statusAppliedToOpponent: changes?.opponent.applied ?? [],
      statusAppliedToSelf: changes?.self.applied ?? [],
      statusRemovedFromOpponent: changes?.opponent.removed ?? [],
      statusRemovedFromSelf: changes?.self.removed ?? [],
      opponentFainted,
      selfFainted,
      environmentSet,
      environmentCleared,
    };

    // Replay the beats in order, stepping HP as the damage and healing beats
    // go by so the bars move in time with the text rather than all at once.
    for (const beat of composeMoveBeats(narrativeInput)) {
      const target = beat.affects === "opponent" ? opponent : side;
      if (beat.kind === "damage" || beat.kind === "heal") recorder.hp[target] = result.hpAfter[target];
      recorder.record(beat.kind, beat.text, side, target);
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
        narrative: composeMoveNarrative(narrativeInput),
        effectsJson: JSON.stringify({
          isCrit: result.isCrit,
          opponentDamage: result.opponentDamage,
          selfDamage: result.selfDamage,
          selfHeal: result.selfHeal,
          statusChanges: changes,
          outcome: result.outcome,
        }),
      },
    });
  }

  // Over-time ticks land at the end of the turn on whoever is still standing,
  // for every condition that was in force at the start of the turn and is
  // still there: a cure this turn has removed its condition, a refresh has
  // kept it, and a newly applied one doesn't start until next turn.
  for (const side of order) {
    if (hp[side] <= 0) continue;
    const inForce = new Set(statusesBySide[side].map((s) => s.name));
    const statuses = (await loadStatuses(active[side].id)).filter((s) => inForce.has(s.name));
    const summary = mechanicalSummary(statuses);
    const name = active[side].fighter.name;

    const hurt = Math.min(overTimeAmount(active[side].maxHp, summary.damagePerTurnPercent), hp[side]);
    if (hurt > 0) {
      hp[side] -= hurt;
      recorder.hp[side] = hp[side];
      const causes = statuses.filter((s) => s.effects.some((e) => e.kind === "damage_over_time")).map((s) => s.name);
      recorder.record("status_damage", `${name} is hurt by ${list(causes)}! (${hurt} damage)`, side);
      if (hp[side] <= 0 && !faintReported[side]) {
        faintReported[side] = true;
        recorder.record("faint", `${name} fainted!`, side);
        continue;
      }
    }

    const healed = Math.min(overTimeAmount(active[side].maxHp, summary.healPerTurnPercent), active[side].maxHp - hp[side]);
    if (healed > 0) {
      hp[side] += healed;
      recorder.hp[side] = hp[side];
      const causes = statuses.filter((s) => s.effects.some((e) => e.kind === "heal_over_time")).map((s) => s.name);
      recorder.record("status_heal", `${name} recovered ${healed} HP from being ${list(causes)}.`, side);
    }
  }
  await writeHp();

  // Age active conditions once the turn's effects have all landed, then wipe
  // everything off anyone who fainted.
  for (const side of SIDES) {
    if (hp[side] > 0) {
      for (const name of await decrementStatuses(active[side].id, turnNumber)) {
        recorder.record("status_expired", `${active[side].fighter.name} is no longer ${name}.`, side);
      }
    } else {
      await clearStatuses(active[side].id);
    }
  }

  // The field ages like a status: its last turn is a real turn, and a change
  // made this turn (activeFromTurn = next) is left alone.
  if (field.name && field.activeFromTurn <= turnNumber) {
    if (field.turnsRemaining <= 1) {
      recorder.record("environment_expired", `It is no longer ${field.name}.`, null, null);
      field = { name: null, turnsRemaining: 0, activeFromTurn: 0 };
    } else {
      field.turnsRemaining -= 1;
    }
  }

  await prisma.battle.update({
    where: { id: battle.id },
    data: {
      turnNumber,
      environment: field.name,
      environmentTurnsRemaining: field.turnsRemaining,
      environmentActiveFromTurn: field.activeFromTurn,
    },
  });

  // Win condition: a side loses once all its fighters are fainted.
  const standing = await prisma.battleFighter.groupBy({
    by: ["side"],
    where: { battleId: battle.id, fainted: false },
    _count: { _all: true },
  });
  const hasStanding = (side: Side) => standing.some((row) => row.side === side && row._count._all > 0);
  const aOut = !hasStanding("A");
  const bOut = !hasStanding("B");
  if (aOut || bOut) {
    const status = aOut && bOut ? "draw" : aOut ? "team_b_won" : "team_a_won";
    await prisma.battle.update({ where: { id: battle.id }, data: { status } });
    recorder.record(
      "battle_end",
      status === "draw" ? "Both teams are out. It's a draw!" : `${nameOf(battle, aOut ? "B" : "A")} wins the battle!`,
      null,
      null
    );
  }

  return recorder.events;
}
