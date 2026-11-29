// The arithmetic half of turn resolution: everything that turns the referee's
// percentages into HP. No database, no LLM — every function here is pure and
// takes an injectable rng so tests can force a draw.
import type { Magnitude } from "./llm";

// Higher Speed acts first; ties broken by a coin flip.
export function computeTurnOrder(speedA: number, speedB: number, rng: () => number = Math.random): "A" | "B" {
  if (speedA > speedB) return "A";
  if (speedB > speedA) return "B";
  return rng() < 0.5 ? "A" : "B";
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
// centered on DAMAGE_REDUCTION_MEAN) and then, separately, the move's own
// critical-hit chance (a 1.3x-2.0x boost on top).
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

// The single knob for battle pacing. Capability tops out at 127 while even a
// very tough fighter has ~70 HP, so an unscaled capability-based hit deletes a
// health bar in one or two turns. At 0.4 an ordinary exchange (capability ~70
// judged in the effective band) runs about four turns to a knockout. Lower it
// for longer battles, raise it for shorter ones.
export const ATTACK_DAMAGE_SCALE = 0.4;

// What a maxHp-based amount is worth from this fighter. A heal or a hit on
// the opponent is an achievement, so capability gates it like everything else
// a move achieves (2026-11-28; before, a maxHp amount ignored capability, so a
// fighter with no command of "Supply run" still healed in full). It scales
// linearly, like capability-based damage, around a reference capability
// rather than the top of the scale: MAXHP_REFERENCE_CAPABILITY is the median
// capability in production, so a typical fighter's heal or fixed-fraction hit
// is unchanged, a signature one is up to ~1.4x, and a fighter with no route to
// the move gets nothing (and so fizzles). Dividing by MAX_CAPABILITY instead
// would have cut the average heal by about a quarter.
export const MAXHP_REFERENCE_CAPABILITY = 89;

function skillScaledMaxHp(percent: number, ctx: MagnitudeContext): number {
  const factor = Math.max(0, ctx.capability) / MAXHP_REFERENCE_CAPABILITY;
  return Math.max(0, Math.round((ctx.maxHp * percent * factor) / 100));
}

// Damage, aimed at the opponent or at the mover itself. A capability-based
// hit is scaled down for pacing. A maxHp-based hit on the opponent scales by
// skill (above); one on the mover itself is a cost, and capability never
// changes what a move costs, so a self-destruct still takes the whole bar. A
// damageDealt amount is derived from an already-scaled number.
export function resolveAttackDamage(
  magnitude: Magnitude | null,
  ctx: MagnitudeContext,
  target: "opponent" | "self"
): number {
  if (magnitude?.of === "maxHp" && target === "opponent") return skillScaledMaxHp(magnitude.percent, ctx);
  const raw = resolveMagnitude(magnitude, ctx);
  if (magnitude?.of !== "capability") return raw;
  return Math.round(raw * ATTACK_DAMAGE_SCALE);
}

// A heal is an achievement, so a maxHp heal scales by skill. A damageDealt
// heal (drain) is already capability-scaled through the damage it is derived
// from, so only maxHp is touched.
export function resolveHeal(magnitude: Magnitude | null, ctx: MagnitudeContext): number {
  if (magnitude?.of !== "maxHp") return resolveMagnitude(magnitude, ctx);
  return skillScaledMaxHp(magnitude.percent, ctx);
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

// A condition's standing attack and defense modifiers, applied to an attack
// before variance. These are the engine's half of the status bargain: the
// referee is told the numbers and leaves them alone.
export function applyStatusModifiers(
  damage: number,
  attackerAttackMultiplier: number,
  targetDefenseMultiplier: number
): number {
  if (damage <= 0) return 0;
  return Math.max(0, Math.round(damage * attackerAttackMultiplier * targetDefenseMultiplier));
}

// An over-time tick: a percentage of max HP, but never rounded away to
// nothing — a burn that does 0 is not a burn.
export function overTimeAmount(maxHp: number, percent: number): number {
  if (percent <= 0 || maxHp <= 0) return 0;
  return Math.max(1, Math.round((maxHp * percent) / 100));
}
