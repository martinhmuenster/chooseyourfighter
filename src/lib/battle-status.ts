import { prisma } from "./db";
import { getLLMProvider } from "./llm";
import type { ActiveStatus, StatusEffect, StatusValence } from "./llm";
import { isDev } from "./utils";

// Status effects are free text and the engine never interprets them — it only
// counts turns and rolls the condition's clearChance. What "asleep" or
// "muscles tired" means is decided by the LLM each turn when it judges
// effectiveness, which is what lets arbitrary conditions work with no registry.
//
// A condition's volatility and valence live on the shared Status row rather
// than on each application. That means "asleep" behaves identically in every
// battle, and reapplying it can no longer silently rewrite how flaky it is.
//
// Lifecycle of a status applied on turn N with duration D:
//   turn N      applied, activeFromTurn = N + 1, not yet visible
//   turn N+1    clearChance rolled; if it survives the LLM sees it; -1 at end
//   ...         repeats until turnsRemaining hits 0 or a roll clears it
export type StatusChange = { applied: string[]; removed: string[] };

export function normalizeStatusName(raw: string): string {
  return raw.toLowerCase().trim().replace(/\s+/g, " ");
}

// Judged once per condition name for the whole game, so the twentieth fighter
// to fall asleep costs no LLM call.
export async function getOrCreateStatus(rawName: string) {
  const name = normalizeStatusName(rawName);
  if (!name) return null;

  const cached = await prisma.status.findUnique({ where: { name } });
  if (cached) return cached;

  if (isDev) console.log(`[chooseyourfighter] status "${name}" — no traits cached, calling LLM`);

  const traits = await getLLMProvider().judgeStatusTraits(name);
  // A traits failure must not block the turn: the schema defaults make the
  // condition a non-volatile bane, which is the safe reading.
  const data = traits.ok
    ? { clearChance: traits.data.clearChance, valence: traits.data.valence, reasoning: traits.data.reasoning }
    : {};

  // Two turns can race on the same brand-new condition; the loser just reads
  // the row the winner wrote.
  return prisma.status.create({ data: { name, ...data } }).catch(async () => {
    const existing = await prisma.status.findUnique({ where: { name } });
    if (!existing) throw new Error(`Failed to create or find status "${name}"`);
    return existing;
  });
}

function isActive(activeFromTurn: number, turnNumber: number): boolean {
  return activeFromTurn <= turnNumber;
}

// Start of turn: roll each active condition's early-clear chance. Survivors are
// what the LLM is shown. Consumes one rng() call per active, volatile status
// and none for an unafflicted fighter, so an unafflicted battle draws exactly
// the same rng sequence it did before statuses existed.
export type StatusTick = { survivors: ActiveStatus[]; cleared: string[] };

export async function tickStatuses(
  battleFighterId: number,
  turnNumber: number,
  rng: () => number = Math.random
): Promise<StatusTick> {
  const rows = await prisma.battleFighterStatus.findMany({
    where: { battleFighterId },
    include: { status: true },
    orderBy: { id: "asc" },
  });

  const survivors: ActiveStatus[] = [];
  const cleared: string[] = [];
  const clearedIds: number[] = [];
  for (const row of rows) {
    if (!isActive(row.activeFromTurn, turnNumber)) continue;
    if (row.status.clearChance > 0 && rng() * 100 < row.status.clearChance) {
      clearedIds.push(row.id);
      cleared.push(row.status.name);
      continue;
    }
    survivors.push({ name: row.status.name, turnsRemaining: row.turnsRemaining });
  }

  if (clearedIds.length) {
    await prisma.battleFighterStatus.deleteMany({ where: { id: { in: clearedIds } } });
  }
  return { survivors, cleared };
}

// End of turn: age every active condition by one and drop the spent ones.
export async function decrementStatuses(
  battleFighterId: number,
  turnNumber: number
): Promise<string[]> {
  const rows = await prisma.battleFighterStatus.findMany({
    where: { battleFighterId },
    include: { status: true },
  });
  const expiredIds: number[] = [];
  const expired: string[] = [];
  for (const row of rows) {
    if (!isActive(row.activeFromTurn, turnNumber)) continue;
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

// Looks up each condition's intrinsic traits, then scales its duration by how
// capable the fighter is at the move. An achievement rounding to 0 turns is
// dropped: a fighter with no command of a move neither afflicts its opponent
// nor grants itself a benefit.
export async function resolveStatusesForApplication(
  statuses: StatusEffect[],
  capability: number,
  target: StatusTarget
): Promise<ResolvedStatus[]> {
  const resolved: ResolvedStatus[] = [];
  for (const effect of statuses) {
    const status = await getOrCreateStatus(effect.name);
    if (!status) continue;
    const valence = status.valence === "boon" ? "boon" : "bane";
    const duration = scaleStatusDuration(effect.duration, capability, valence, target);
    if (duration <= 0) continue;
    resolved.push({ name: status.name, duration, statusId: status.id, valence });
  }
  return resolved;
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
//   expiry (duration runs out)    at the end of the turn, so a condition's
//                                 last turn is a real turn — expiring earlier
//                                 would make a 1-turn status do nothing at all
//   a cure from a move            when that move resolves; the cured fighter's
//                                 own action this turn was already judged, so
//                                 the relief lands from the next turn
//   a newly applied condition     from the next turn (activeFromTurn)
