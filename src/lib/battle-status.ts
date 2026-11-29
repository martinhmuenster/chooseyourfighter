import type { Status, StatusEffect as StatusEffectRow } from "@prisma/client";
import { prisma } from "./db";
import { getLLMProvider } from "./llm";
import type { ActiveStatus, StatusEffect, StatusPersistence, StatusValence } from "./llm";
import { summarizeEffects, type MechanicalSummary, type StatusEffectSpec } from "./status-effects";
import { isDev } from "./utils";

// Status conditions are free text. The engine applies each condition's
// standing mechanical effects (see status-effects.ts), counts turns, and
// rolls the condition's clearChance; what "asleep" or "muscles tired" means
// for a *specific move* is still decided by the LLM each turn when it judges
// effectiveness, which is what lets arbitrary conditions work with no registry.
//
// A condition's persistence, volatility, valence, and effects live on the
// shared Status row rather than on each application. That means "asleep"
// behaves identically in every battle, and reapplying it can no longer
// silently rewrite how flaky it is.
//
// A condition ends in exactly one of two ways, never both. A TIMED one runs
// the referee's duration and expires; it never rolls to end early. A
// LINGERING one has no timer: it stays until a move cures it, until its
// per-turn clear roll hits, or until its carrier switches out or faints.
// Having both a timer and a clear roll on every condition meant a burn had
// two overlapping ways to be short and no way to be a real affliction.
//
// Lifecycle of a TIMED status applied on turn N with duration D:
//   turn N      applied and in effect at once: it modifies any move made
//               after it landed this turn and ticks at the end of the turn.
//               activeFromTurn = N + 1 marks that the count has not started,
//               so it is not aged tonight — the landing turn is a bonus,
//               not the first of the D
//   turn N+1    the LLM sees it and its effects apply; -1 at end
//   ...         repeats until turnsRemaining hits 0
// A LINGERING one is the same but rolls clearChance at the start of each
// turn from N+1 and is never decremented. Its turnsRemaining is meaningless
// and shown to nobody.
export type StatusChange = { applied: string[]; removed: string[] };

export type StatusWithEffects = Status & { effects: StatusEffectRow[] };

export function normalizeStatusName(raw: string): string {
  return raw.toLowerCase().trim().replace(/\s+/g, " ");
}

export function toEffectSpecs(rows: StatusEffectRow[]): StatusEffectSpec[] {
  return rows.map((r) => ({ kind: r.kind, magnitude: r.magnitude })) as StatusEffectSpec[];
}

// Judged once per condition name for the whole game, so the twentieth fighter
// to fall asleep costs no LLM call.
export async function getOrCreateStatus(rawName: string): Promise<StatusWithEffects | null> {
  const name = normalizeStatusName(rawName);
  if (!name) return null;

  const cached = await prisma.status.findUnique({ where: { name }, include: { effects: true } });
  if (cached) return cached;

  if (isDev) console.log(`[chooseyourfighter] status "${name}" — no traits cached, calling LLM`);

  const traits = await getLLMProvider().judgeStatusTraits(name);
  // A traits failure must not block the turn: the schema defaults make the
  // condition a timed bane with no mechanical effects, which is the safe
  // reading — the referee still interprets the name.
  const data = traits.ok
    ? {
        persistence: traits.data.persistence,
        clearChance: traits.data.persistence === "lingering" ? traits.data.clearChance : 0,
        valence: traits.data.valence,
        reasoning: traits.data.reasoning,
        effects: { create: traits.data.effects.map((e) => ({ kind: e.kind, magnitude: e.magnitude })) },
      }
    : {};

  // Two turns can race on the same brand-new condition; the loser just reads
  // the row the winner wrote.
  return prisma.status
    .create({ data: { name, ...data }, include: { effects: true } })
    .catch(async () => {
      const existing = await prisma.status.findUnique({ where: { name }, include: { effects: true } });
      if (!existing) throw new Error(`Failed to create or find status "${name}"`);
      return existing;
    });
}

function isActive(activeFromTurn: number, turnNumber: number): boolean {
  return activeFromTurn <= turnNumber;
}

export function persistenceOf(status: { persistence: string }): StatusPersistence {
  return status.persistence === "lingering" ? "lingering" : "timed";
}

export function toActiveStatus(row: { turnsRemaining: number; status: StatusWithEffects }): ActiveStatus {
  return {
    name: row.status.name,
    turnsRemaining: persistenceOf(row.status) === "lingering" ? null : row.turnsRemaining,
    effects: toEffectSpecs(row.status.effects),
    valence: row.status.valence === "boon" ? "boon" : "bane",
    clearChance: persistenceOf(row.status) === "lingering" ? row.status.clearChance : 0,
  };
}

// Start of turn: roll each active LINGERING condition's clear chance. A timed
// condition never ends early. Survivors are what the LLM is shown. Consumes
// one rng() call per active, volatile status and none for an unafflicted
// fighter, so an unafflicted battle draws exactly the same rng sequence it
// did before statuses existed.
export type StatusTick = { survivors: ActiveStatus[]; cleared: string[] };

export async function tickStatuses(
  battleFighterId: number,
  turnNumber: number,
  rng: () => number = Math.random
): Promise<StatusTick> {
  const rows = await prisma.battleFighterStatus.findMany({
    where: { battleFighterId },
    include: { status: { include: { effects: true } } },
    orderBy: { id: "asc" },
  });

  const survivors: ActiveStatus[] = [];
  const cleared: string[] = [];
  const clearedIds: number[] = [];
  for (const row of rows) {
    if (!isActive(row.activeFromTurn, turnNumber)) continue;
    if (persistenceOf(row.status) === "lingering" && row.status.clearChance > 0 && rng() * 100 < row.status.clearChance) {
      clearedIds.push(row.id);
      cleared.push(row.status.name);
      continue;
    }
    survivors.push(toActiveStatus(row));
  }

  if (clearedIds.length) {
    await prisma.battleFighterStatus.deleteMany({ where: { id: { in: clearedIds } } });
  }
  return { survivors, cleared };
}

// Every condition on a fighter, whether or not its count has started. The
// engine applies all of them: a condition is in effect from the moment it
// lands, and activeFromTurn only says when it starts being aged.
export async function loadStatuses(battleFighterId: number): Promise<ActiveStatus[]> {
  const rows = await prisma.battleFighterStatus.findMany({
    where: { battleFighterId },
    include: { status: { include: { effects: true } } },
    orderBy: { id: "asc" },
  });
  return rows.map(toActiveStatus);
}

export function mechanicalSummary(statuses: ActiveStatus[]): MechanicalSummary {
  return summarizeEffects(statuses.map((s) => s.effects));
}

// The condition to blame when a fighter cannot act: the most incapacitating
// one it carries.
export function mostIncapacitating(statuses: ActiveStatus[]): string | null {
  let best: { name: string; chance: number } | null = null;
  for (const s of statuses) {
    for (const e of s.effects) {
      if (e.kind === "skip_turn" && (!best || e.magnitude > best.chance)) best = { name: s.name, chance: e.magnitude };
    }
  }
  return best?.name ?? null;
}

// The condition to credit when an attack is blocked: the most protective one
// the target carries.
export function mostProtective(statuses: ActiveStatus[]): string | null {
  let best: { name: string; chance: number } | null = null;
  for (const s of statuses) {
    for (const e of s.effects) {
      if (e.kind === "immunity" && (!best || e.magnitude > best.chance)) best = { name: s.name, chance: e.magnitude };
    }
  }
  return best?.name ?? null;
}

// End of turn: age every counting TIMED condition by one and drop the spent
// ones. A lingering condition has no count to age. A condition that landed
// this turn is left alone: its effects have already applied tonight, but its
// D turns start tomorrow.
export async function decrementStatuses(battleFighterId: number, turnNumber: number): Promise<string[]> {
  const rows = await prisma.battleFighterStatus.findMany({
    where: { battleFighterId },
    include: { status: true },
  });
  const expiredIds: number[] = [];
  const expired: string[] = [];
  for (const row of rows) {
    if (!isActive(row.activeFromTurn, turnNumber)) continue;
    if (persistenceOf(row.status) === "lingering") continue;
    if (row.turnsRemaining <= 1) {
      expiredIds.push(row.id);
      expired.push(row.status.name);
    } else {
      await prisma.battleFighterStatus.update({
        where: { id: row.id },
        data: { turnsRemaining: row.turnsRemaining - 1 },
      });
    }
  }
  if (expiredIds.length) {
    await prisma.battleFighterStatus.deleteMany({ where: { id: { in: expiredIds } } });
  }
  return expired;
}

export const MAX_CAPABILITY = 127;

// Which fighter a condition is being applied to. Combined with its valence,
// this is what separates something a move *achieves* from something it *costs*
// — and capability gates achievements only.
export type StatusTarget = "opponent" | "self";

// How long a condition actually lasts, given how good the fighter is at the
// move that caused it.
//
//   inflicted on the opponent   an ACHIEVEMENT, whatever its valence: landing
//                               it on someone else is the hard part, so skill
//                               decides whether it sticks — and a fighter with
//                               no command of the move inflicts nothing
//   a boon on its own user      also an ACHIEVEMENT: a botched buff is brief
//   a bane on its own user      a COST: fumbling a move you pay for hurts more,
//                               and no amount of skill lets you dodge the bill
//
// Valence alone is not enough to tell these apart. Scaling every bane inversely
// means a fighter who cannot perform a move at all inflicts the *longest*
// affliction on its opponent, which is exactly backwards.
export function scaleStatusDuration(
  duration: number,
  capability: number,
  valence: StatusValence,
  target: StatusTarget
): number {
  const ratio = Math.min(1, Math.max(0, capability / MAX_CAPABILITY));
  const isCost = target === "self" && valence === "bane";
  if (isCost) return Math.max(1, Math.round(duration * (2 - ratio)));
  return Math.round(duration * ratio);
}

export type ResolvedStatus = StatusEffect & { statusId: number; valence: StatusValence };

// What capability left of the conditions a move reported: the ones that will
// land, and the ones it scaled away to nothing. The dropped list is kept so
// the engine can tell "the referee gave this move nothing" from "the referee
// gave it something the fighter could not deliver".
export type StatusResolution = {
  kept: ResolvedStatus[];
  dropped: { name: string; valence: StatusValence }[];
};

// Looks up each condition's intrinsic traits, then scales its duration by how
// capable the fighter is at the move. An achievement rounding to 0 turns is
// dropped: a fighter with no command of a move neither afflicts its opponent
// nor grants itself a benefit. A lingering condition goes through the same
// gate — a botched move still fails to land it — but once landed the number
// is meaningless, since nothing counts it down.
export async function resolveStatusesForApplication(
  statuses: StatusEffect[],
  capability: number,
  target: StatusTarget
): Promise<StatusResolution> {
  const resolution: StatusResolution = { kept: [], dropped: [] };
  for (const effect of statuses) {
    const status = await getOrCreateStatus(effect.name);
    if (!status) continue;
    const valence = status.valence === "boon" ? "boon" : "bane";
    const duration = scaleStatusDuration(effect.duration, capability, valence, target);
    if (duration <= 0) {
      resolution.dropped.push({ name: status.name, valence });
      continue;
    }
    resolution.kept.push({ name: status.name, duration, statusId: status.id, valence });
  }
  return resolution;
}

// Cures run before afflictions so a move that removes and reapplies the same
// condition ends up with the fresh one rather than nothing.
export async function applyStatusChanges(
  battleFighterId: number,
  turnNumber: number,
  added: ResolvedStatus[],
  removed: string[]
): Promise<StatusChange> {
  const change: StatusChange = { applied: [], removed: [] };

  for (const rawName of removed) {
    const name = normalizeStatusName(rawName);
    const status = await prisma.status.findUnique({ where: { name } });
    // Curing something the fighter doesn't have is a no-op, not a log line.
    if (!status) continue;
    const existing = await prisma.battleFighterStatus.findUnique({
      where: { battleFighterId_statusId: { battleFighterId, statusId: status.id } },
    });
    if (!existing) continue;
    await prisma.battleFighterStatus.delete({ where: { id: existing.id } });
    change.removed.push(name);
  }

  for (const status of added) {
    // Reapplying a condition refreshes it rather than stacking a duplicate.
    await prisma.battleFighterStatus.upsert({
      where: { battleFighterId_statusId: { battleFighterId, statusId: status.statusId } },
      create: {
        battleFighterId,
        statusId: status.statusId,
        turnsRemaining: status.duration,
        activeFromTurn: turnNumber + 1,
      },
      update: { turnsRemaining: status.duration, activeFromTurn: turnNumber + 1 },
    });
    change.applied.push(status.name);
  }

  return change;
}

// Conditions do not follow a fighter off the field or past a knockout.
export async function clearStatuses(battleFighterId: number): Promise<void> {
  await prisma.battleFighterStatus.deleteMany({ where: { battleFighterId } });
}

// When each kind of removal happens, and why:
//
//   early clear (a wake-up roll)  before the referee is consulted, so a
//                                 fighter that shakes a condition off acts
//                                 freely this turn and the referee is never
//                                 asked to judge a state that has just ended
//   expiry (duration runs out)    timed conditions only: at the end of the
//                                 turn, after that turn's over-time tick, so
//                                 a condition's last turn is a real turn —
//                                 expiring earlier would make a 1-turn status
//                                 do nothing at all. A lingering condition
//                                 never expires: it is cured, cleared, or
//                                 carried off the field
//   a cure from a move            when that move resolves; the cured fighter's
//                                 own action this turn was already judged, so
//                                 the relief lands from the next turn — except
//                                 that a cured condition no longer ticks at
//                                 the end of this one
//   a newly applied condition     in effect at once — it modifies any move
//                                 made after it landed, stops its carrier
//                                 acting if it hasn't yet, and ticks tonight
//                                 — but is not aged until the next turn
