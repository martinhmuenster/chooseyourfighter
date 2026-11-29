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
  mostProtective,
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
  resolveHeal,
  type MagnitudeContext,
} from "./battle-damage";
import { composeMoveBeats, composeMoveNarrative, list, type NarrativeInput } from "./battle-narrative";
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
import { recordTurnContext } from "./battle-feedback";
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

// Used when the referee call fails outright: an ordinary, unremarkable hit,
// leaving no conditions behind.
function fallbackOutcome(): TurnActionOutcome {
  return {
    opponent: { damage: { percent: 50, of: "capability" }, statusAdded: [], statusRemoved: [] },
    self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
  };
}

// Used when the referee answered but said nothing about a side that did act.
// The move still happens and is narrated as having no effect, rather than
// vanishing from the log as if the fighter had never chosen it.
function emptyOutcome(): TurnActionOutcome {
  return {
    opponent: { damage: null, statusAdded: [], statusRemoved: [] },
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

// The strongest skip chance among a fighter's conditions with these names,
// and which condition to blame for it. Used for a condition that landed on a
// fighter this turn, before it has acted: it gets its own roll, separate from
// the start-of-turn roll that only covered conditions already in force.
function lateSkip(statuses: ActiveStatus[], names: string[]): { chance: number; blame: string } | null {
  const fresh = statuses.filter((s) => names.includes(s.name));
  const chance = mechanicalSummary(fresh).skipChance;
  if (chance <= 0) return null;
  return { chance, blame: mostIncapacitating(fresh) ?? "unable to act" };
}

type FieldState = { name: string | null; turnsRemaining: number; activeFromTurn: number };

// A field change as capability leaves it: duration 0 clears the field (not
// scaled — undoing is not an achievement), anything else is scaled like a
// condition inflicted on the opponent and dropped if that rounds to nothing.
type FieldChange = { name: string; duration: number };

function resolveFieldChange(change: TurnActionOutcome["environment"], capability: number): FieldChange | null {
  if (!change) return null;
  if (change.duration === 0) return { name: change.name, duration: 0 };
  const duration = scaleStatusDuration(change.duration, capability, "bane", "opponent");
  return duration > 0 ? { name: change.name, duration } : null;
}

const fieldView = (field: FieldState): ActiveEnvironment | null =>
  field.name ? { name: field.name, turnsRemaining: field.turnsRemaining } : null;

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

  // Both active fighters' condition lists as they stand right now, attached
  // to any beat that changes them so the client can update the badges on
  // that beat. Only taken when something did change.
  const snapshotStatuses = async (): Promise<Record<Side, ActiveStatus[]>> => ({
    A: await loadStatuses(active.A.id),
    B: await loadStatuses(active.B.id),
  });

  // Age out statuses before the referee sees them, so an early-cleared
  // condition (a fighter waking up) is already gone rather than being judged
  // as still in force. Draws no rng() for an unafflicted fighter.
  const statusesBySide: Record<Side, ActiveStatus[]> = { A: [], B: [] };
  const clearedBySide: Record<Side, string[]> = { A: [], B: [] };
  for (const side of SIDES) {
    const tick = await tickStatuses(active[side].id, turnNumber, rng);
    statusesBySide[side] = tick.survivors;
    clearedBySide[side] = tick.cleared;
  }
  if (clearedBySide.A.length || clearedBySide.B.length) {
    const snapshot = await snapshotStatuses();
    for (const side of SIDES) {
      for (const name of clearedBySide[side]) {
        recorder.record("status_cleared", `${active[side].fighter.name} is no longer ${name}.`, side, side, {
          statuses: snapshot,
        });
      }
    }
  }

  // The engine's half of every condition: skip rolls now, damage modifiers
  // when the hit lands, over-time ticks at the end. The referee is shown the
  // same numbers and told to leave them alone.
  const startMechanics = { A: mechanicalSummary(statusesBySide.A), B: mechanicalSummary(statusesBySide.B) };
  for (const side of SIDES) {
    if (!moveTextBySide[side]) continue;
    const chance = startMechanics[side].skipChance;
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
    active.A.fighter.speed * startMechanics.A.speedMultiplier,
    active.B.fighter.speed * startMechanics.B.speedMultiplier,
    rng
  );
  const order: Side[] = firstMover === "A" ? ["A", "B"] : ["B", "A"];
  const hp: Record<Side, number> = { A: active.A.currentHp, B: active.B.currentHp };
  // Each fighter's conditions as they stand right now, including any that
  // landed earlier this turn: a condition takes effect the moment it lands,
  // so the second mover attacks under whatever the first mover just put on
  // it, and into whatever the first mover just gave itself.
  const current: Record<Side, ActiveStatus[]> = { A: statusesBySide.A, B: statusesBySide.B };
  const faintReported: Record<Side, boolean> = { A: false, B: false };
  // A skip roll owed to a side that has not acted yet, for a condition the
  // other side inflicted on it this turn.
  const owedSkip: Partial<Record<Side, { chance: number; blame: string }>> = {};

  // The field, carried through the movers so a move that changes it is
  // narrated as doing so ("whale used rain dance! It is now raining!"). Applied
  // in speed order, so when both sides set one the second mover's wins. A
  // change is an achievement, so its length scales with the mover's skill
  // like a status inflicted on the opponent; one that scales to nothing is
  // dropped.
  let field: FieldState = {
    name: battle.environment,
    turnsRemaining: battle.environmentTurnsRemaining,
    activeFromTurn: battle.environmentActiveFromTurn,
  };

  const writeHp = async () => {
    for (const side of SIDES) {
      await prisma.battleFighter.update({
        where: { id: active[side].id },
        data: { currentHp: hp[side], fainted: hp[side] <= 0 },
      });
    }
  };

  const logMove = async (side: Side, text: string, narrative: NarrativeInput, effects: unknown, reportedPercent: number | null) =>
    prisma.battleLogEntry.create({
      data: {
        battleId: battle.id,
        turnNumber,
        actorBattleFighterId: active[side].id,
        actionType: "move",
        actionText: text,
        targetBattleFighterId: active[otherSide(side)].id,
        damageDealt: narrative.opponentDamage,
        effectiveness: reportedPercent,
        narrative: composeMoveNarrative(narrative),
        effectsJson: JSON.stringify(effects),
      },
    });

  if (moveTextBySide.A || moveTextBySide.B) {
    const context: TurnResolutionContext = {
      turnNumber,
      environment,
      firstMover,
      sideA: toResolutionSide(active.A, statusesBySide.A, moveTextBySide.A, capabilityOf("A")),
      sideB: toResolutionSide(active.B, statusesBySide.B, moveTextBySide.B, capabilityOf("B")),
    };
    const llmResult = await getLLMProvider().resolveTurn(context);
    if (!llmResult.ok && isDev) {
      console.log(`[chooseyourfighter] resolveTurn failed (${llmResult.reason}), using fallback outcome`);
    }
    // What the referee was asked and what it said, kept so a player's comment
    // on a beat can be read against the judgment that produced it.
    await recordTurnContext({
      battleId: battle.id,
      turnNumber,
      context,
      outcome: llmResult.ok ? llmResult.data : { failed: llmResult.reason },
    });
    const outcomeFor = (side: Side): TurnActionOutcome => {
      if (!llmResult.ok) return fallbackOutcome();
      const reported = side === "A" ? llmResult.data.sideA : llmResult.data.sideB;
      if (reported) return reported;
      // The referee is asked for an outcome per acting side; a side it left
      // out must still be played, or the move disappears without a word.
      if (isDev) console.log(`[chooseyourfighter] referee omitted side ${side}'s outcome; playing it as no effect`);
      return emptyOutcome();
    };

    // Process actions in speed order. Everything a move does — HP, its
    // conditions, the field, its beats — lands before the next mover is
    // considered, so the second mover acts in the world the first one left.
    for (const side of order) {
      const text = moveTextBySide[side];
      if (!text) continue;
      const opponent = otherSide(side);
      const sideOutcome = outcomeFor(side);

      // Defense in depth: never trust the LLM to enforce game-critical
      // invariants. Cancel an action outright if that side's own fighter
      // already reached 0 HP earlier this same turn.
      if (hp[side] <= 0) {
        const narrative = cancelledNarrative(active[side].fighter.name, active[opponent].fighter.name, text);
        for (const beat of composeMoveBeats(narrative)) recorder.record(beat.kind, beat.text, side, side);
        await logMove(side, text, narrative, { cancelled: true, outcome: sideOutcome }, null);
        continue;
      }

      // A condition the first mover just inflicted can stop the second mover
      // here, exactly as one already in force would have at the start.
      const owed = owedSkip[side];
      if (owed && rng() * 100 < owed.chance) {
        recorder.record("skipped", `${active[side].fighter.name} is ${owed.blame} and can't move!`, side);
        continue;
      }

      const mechanics = { A: mechanicalSummary(current.A), B: mechanicalSummary(current.B) };
      const stats = moveStatsBySide[side];
      const capability = capabilityOf(side);
      // A target's goofiness modifier makes every move against it sillier
      // (or more po-faced) before the goofy-mode curve; inert in a normal battle.
      const goofyBoost = goofyMultiplier(
        (stats?.goofiness ?? FALLBACK_GOOFINESS) + mechanics[opponent].targetGoofinessModifier,
        battle.goofyMode
      );
      const rawOpponentDamage = applyStatusModifiers(
        Math.round(
          resolveAttackDamage(
            sideOutcome.opponent.damage,
            { capability, maxHp: active[opponent].maxHp, damageDealt: 0 },
            "opponent"
          ) * goofyBoost
        ),
        mechanics[side].attackMultiplier,
        mechanics[opponent].defenseMultiplier
      );

      // Work out what capability leaves of the move's achievements before
      // anything lands. If the referee gave the move something to achieve
      // and the fighter's command of it scaled every bit of that to nothing,
      // the move fizzles: nothing happens, and that includes its costs. A
      // fighter that cannot swing the plank does not tire from swinging it.
      const opponentStatuses = await resolveStatusesForApplication(
        sideOutcome.opponent.statusAdded,
        capability,
        "opponent"
      );
      const selfStatuses = await resolveStatusesForApplication(sideOutcome.self.statusAdded, capability, "self");
      const fieldChange = resolveFieldChange(sideOutcome.environment, capability);
      const isBoon = (s: { valence: string }) => s.valence === "boon";
      const cures = sideOutcome.opponent.statusRemoved.length > 0 || sideOutcome.self.statusRemoved.length > 0;
      const healAmount = resolveHeal(sideOutcome.self.heal, {
        capability,
        maxHp: active[side].maxHp,
        damageDealt: rawOpponentDamage,
      });
      const reportedAchievement =
        sideOutcome.opponent.damage !== null ||
        sideOutcome.opponent.statusAdded.length > 0 ||
        sideOutcome.self.heal !== null ||
        [...selfStatuses.kept, ...selfStatuses.dropped].some(isBoon) ||
        sideOutcome.environment != null ||
        cures;
      const achieved =
        rawOpponentDamage > 0 ||
        opponentStatuses.kept.length > 0 ||
        healAmount > 0 ||
        selfStatuses.kept.some(isBoon) ||
        fieldChange !== null ||
        cures;
      if (reportedAchievement && !achieved) {
        const narrative: NarrativeInput = {
          ...cancelledNarrative(active[side].fighter.name, active[opponent].fighter.name, text),
          actionOccurred: true,
          fizzled: true,
        };
        for (const beat of composeMoveBeats(narrative)) recorder.record(beat.kind, beat.text, side, side);
        await logMove(side, text, narrative, { fizzled: true, capability, outcome: sideOutcome }, null);
        continue;
      }
      // Variance and crit apply to the attack only. A self-inflicted cost is a
      // stated amount, not a swing that can land better or worse.
      // The move's own crit rate, sharpened or dulled by the mover's conditions.
      const { damage: rolledDamage, isCrit: rolledCrit } = applyDamageVariance(
        rawOpponentDamage,
        (stats?.criticalHitRate ?? FALLBACK_CRITICAL_HIT_RATE) + mechanics[side].critModifier,
        rng
      );

      // Immunity: a damaging attack may be blocked outright, and every
      // condition it would have inflicted goes with it. Rolled only when
      // there is damage to block, so an unprotected battle draws exactly the
      // rng sequence it always did, and a pure status move is never blocked.
      const blockChance = mechanics[opponent].blockChance;
      const blockedBy =
        rolledDamage > 0 && blockChance > 0 && rng() * 100 < blockChance ? mostProtective(current[opponent]) : null;
      const isCrit = blockedBy ? false : rolledCrit;

      // Damage is capped at what the target has left, so the log never
      // claims a bigger hit than the fighter had HP.
      const opponentDamage = blockedBy ? 0 : Math.min(rolledDamage, hp[opponent]);
      hp[opponent] -= opponentDamage;
      const selfCtx: MagnitudeContext = { capability, maxHp: active[side].maxHp, damageDealt: opponentDamage };
      const selfDamage = Math.min(resolveAttackDamage(sideOutcome.self.damage, selfCtx, "self"), hp[side]);
      const selfHeal = Math.min(resolveHeal(sideOutcome.self.heal, selfCtx), active[side].maxHp - (hp[side] - selfDamage));
      hp[side] = hp[side] - selfDamage + selfHeal;

      // Statuses land only on fighters still standing; a knocked-out fighter
      // has its conditions wiped at the end regardless. A blocked attack
      // leaves nothing on its target either, though the mover still pays its
      // own costs.
      const none: StatusChange = { applied: [], removed: [] };
      const changes = {
        opponent:
          hp[opponent] > 0 && !blockedBy
            ? await applyStatusChanges(active[opponent].id, turnNumber, opponentStatuses.kept, sideOutcome.opponent.statusRemoved)
            : none,
        self:
          hp[side] > 0
            ? await applyStatusChanges(active[side].id, turnNumber, selfStatuses.kept, sideOutcome.self.statusRemoved)
            : none,
      };
      const changed =
        changes.opponent.applied.length ||
        changes.opponent.removed.length ||
        changes.self.applied.length ||
        changes.self.removed.length;
      let statusSnapshot: Record<Side, ActiveStatus[]> | undefined;
      if (changed) {
        statusSnapshot = await snapshotStatuses();
        current.A = statusSnapshot.A;
        current.B = statusSnapshot.B;
        // Something that stops the target acting takes hold at once, if the
        // target has not acted yet.
        if (moveTextBySide[opponent] && changes.opponent.applied.length) {
          const skip = lateSkip(current[opponent], changes.opponent.applied);
          if (skip) owedSkip[opponent] = skip;
        }
      }

      let environmentSet: string | null = null;
      let environmentCleared: string | null = null;
      if (fieldChange && fieldChange.duration === 0) {
        if (field.name) {
          environmentCleared = field.name;
          field = { name: null, turnsRemaining: 0, activeFromTurn: 0 };
        }
      } else if (fieldChange) {
        if (field.name && field.name !== fieldChange.name) environmentCleared = field.name;
        field = { name: fieldChange.name, turnsRemaining: fieldChange.duration, activeFromTurn: turnNumber + 1 };
        environmentSet = fieldChange.name;
      }

      // Judged from the HP as it stands now that THIS move has landed, not
      // the end of the turn: the first mover must not announce a faint that
      // the second mover's attack is about to cause.
      const opponentFainted = hp[opponent] <= 0 && !faintReported[opponent];
      const selfFainted = hp[side] <= 0 && !faintReported[side];
      if (opponentFainted) faintReported[opponent] = true;
      if (selfFainted) faintReported[side] = true;

      const narrative: NarrativeInput = {
        actorName: active[side].fighter.name,
        targetName: active[opponent].fighter.name,
        moveText: text,
        actionOccurred: true,
        blockedBy,
        isCrit,
        opponentDamage,
        selfDamage,
        selfHeal,
        statusAppliedToOpponent: changes.opponent.applied,
        statusAppliedToSelf: changes.self.applied,
        statusRemovedFromOpponent: changes.opponent.removed,
        statusRemovedFromSelf: changes.self.removed,
        opponentFainted,
        selfFainted,
        environmentSet,
        environmentCleared,
      };

      // Replay the beats in order, stepping HP as the damage and healing beats
      // go by so the bars move in time with the text rather than all at once.
      for (const beat of composeMoveBeats(narrative)) {
        const target = beat.affects === "opponent" ? opponent : side;
        if (beat.kind === "damage" || beat.kind === "heal") recorder.hp[target] = hp[target];
        const isStatusBeat = beat.kind === "status_applied" || beat.kind === "status_removed";
        const isFieldBeat = beat.kind === "environment" || beat.kind === "environment_expired";
        recorder.record(beat.kind, beat.text, side, target, {
          ...(isStatusBeat ? { statuses: statusSnapshot } : {}),
          ...(isFieldBeat ? { environment: fieldView(field) } : {}),
        });
      }

      await logMove(
        side,
        text,
        narrative,
        { blockedBy, isCrit, opponentDamage, selfDamage, selfHeal, statusChanges: changes, outcome: sideOutcome },
        sideOutcome.opponent.damage?.percent ?? null
      );
    }
  }
  await writeHp();

  // Over-time ticks land at the end of the turn on whoever is still standing,
  // for every condition on the fighter at that point: one that landed this
  // turn ticks tonight, a cured one is gone, a refreshed one keeps ticking.
  for (const side of order) {
    if (hp[side] <= 0) continue;
    const statuses = await loadStatuses(active[side].id);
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
  const expiredBySide: Record<Side, string[]> = { A: [], B: [] };
  for (const side of SIDES) {
    if (hp[side] > 0) {
      expiredBySide[side] = await decrementStatuses(active[side].id, turnNumber);
    } else {
      await clearStatuses(active[side].id);
    }
  }
  if (expiredBySide.A.length || expiredBySide.B.length) {
    const snapshot = await snapshotStatuses();
    for (const side of SIDES) {
      for (const name of expiredBySide[side]) {
        recorder.record("status_expired", `${active[side].fighter.name} is no longer ${name}.`, side, side, {
          statuses: snapshot,
        });
      }
    }
  }

  // The field ages like a status: its last turn is a real turn, and a change
  // made this turn (activeFromTurn = next) is left alone.
  if (field.name && field.activeFromTurn <= turnNumber) {
    if (field.turnsRemaining <= 1) {
      const ended = field.name;
      field = { name: null, turnsRemaining: 0, activeFromTurn: 0 };
      recorder.record("environment_expired", `It is no longer ${ended}.`, null, null, { environment: null });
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

// The narrative for a move its fighter never got to make.
function cancelledNarrative(actorName: string, targetName: string, moveText: string): NarrativeInput {
  return {
    actorName,
    targetName,
    moveText,
    actionOccurred: false,
    blockedBy: null,
    isCrit: false,
    opponentDamage: 0,
    selfDamage: 0,
    selfHeal: 0,
    statusAppliedToOpponent: [],
    statusAppliedToSelf: [],
    statusRemovedFromOpponent: [],
    statusRemovedFromSelf: [],
    opponentFainted: false,
    selfFainted: false,
    environmentSet: null,
    environmentCleared: null,
  };
}
