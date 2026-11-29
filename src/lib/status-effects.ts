// The mechanical vocabulary of status conditions. A condition's name stays
// free text and the referee still reads it every turn for situational
// judgment (a sleeping target is wide open to "nightmare"), but the numbers a
// condition *always* applies — the burn that ticks, the sleep that stops you
// acting, the sharpened claws that hit harder — are expressed as one or more
// of these kinds and applied by the engine without a model call.
//
// The enum lives here rather than in a database table so that every kind is
// typed, documented, and applied in exactly one place; the StatusEffect table
// maps each Status to its (kind, magnitude) rows.

export const STATUS_EFFECT_KINDS = [
  "damage_over_time",
  "heal_over_time",
  "skip_turn",
  "attack_modifier",
  "defense_modifier",
  "speed_modifier",
  "immunity",
  "goofiness_modifier",
  "crit_modifier",
] as const;

export type StatusEffectKind = (typeof STATUS_EFFECT_KINDS)[number];

export type StatusEffectSpec = { kind: StatusEffectKind; magnitude: number };

export type StatusEffectKindInfo = {
  // What the magnitude means, for the prompt and for humans reading the DB.
  unit: string;
  min: number;
  max: number;
  // The referee is told these numbers so it does not price them in a second
  // time; this is how one shows up in its status list.
  describe: (magnitude: number) => string;
  // The same number as a full sentence for players, on the condition card
  // a badge opens. Written about "it", the fighter carrying the condition.
  explain: (magnitude: number) => string;
};

const pct = (n: number) => `${Math.abs(n)}%`;

const signed = (n: number) => (n > 0 ? `+${n}%` : `${n}%`);
const signedPoints = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export const STATUS_EFFECT_INFO: Record<StatusEffectKind, StatusEffectKindInfo> = {
  damage_over_time: {
    unit: "percent of the carrier's max HP lost at the end of each turn",
    min: 1,
    max: 50,
    describe: (m) => `loses ${m}% max HP each turn`,
    explain: (m) => `Loses ${m}% of its max HP at the end of every turn.`,
  },
  heal_over_time: {
    unit: "percent of the carrier's max HP recovered at the end of each turn",
    min: 1,
    max: 50,
    describe: (m) => `recovers ${m}% max HP each turn`,
    explain: (m) => `Recovers ${m}% of its max HP at the end of every turn.`,
  },
  skip_turn: {
    unit: "percent chance each turn that the carrier cannot act at all",
    min: 1,
    max: 100,
    describe: (m) => (m >= 100 ? "cannot act" : `${m}% chance of not acting`),
    explain: (m) => (m >= 100 ? "Cannot act at all." : `${m}% chance each turn that it cannot act.`),
  },
  attack_modifier: {
    unit: "signed percent applied to the damage the carrier deals",
    min: -75,
    max: 75,
    describe: (m) => `attack ${signed(m)}`,
    explain: (m) => `Its attacks deal ${pct(m)} ${m >= 0 ? "more" : "less"} damage.`,
  },
  defense_modifier: {
    unit: "signed percent applied to the carrier's resistance (positive = takes less damage)",
    min: -75,
    max: 75,
    describe: (m) => `defense ${signed(m)}`,
    explain: (m) => `Takes ${pct(m)} ${m >= 0 ? "less" : "more"} damage from attacks.`,
  },
  speed_modifier: {
    unit: "signed percent applied to the carrier's speed for turn order",
    min: -75,
    max: 75,
    describe: (m) => `speed ${signed(m)}`,
    explain: (m) => `${pct(m)} ${m >= 0 ? "faster" : "slower"} when deciding who moves first.`,
  },
  // A blocked attack does nothing to the carrier at all: no damage, and none
  // of the conditions it would have inflicted. Only attacks that would have
  // dealt damage are blocked; a pure status move still lands, and over-time
  // ticks are not attacks.
  immunity: {
    unit: "percent chance that a damaging attack aimed at the carrier is blocked outright, conditions included",
    min: 1,
    max: 100,
    describe: (m) => (m >= 100 ? "immune to damaging attacks" : `${m}% chance to block a damaging attack`),
    explain: (m) =>
      m >= 100
        ? "Blocks every damaging attack, and anything that attack would have inflicted."
        : `${m}% chance to block a damaging attack outright, along with anything it would have inflicted.`,
  },
  // Goofiness is a property of the move, but a target can make the whole
  // scene sillier: these points are added to the goofiness of every move
  // used *against* the carrier before the goofy-mode curve is applied. So a
  // positive value makes the carrier a funnier target that gets hit harder in
  // goofy mode (a bane), a negative one drains the comedy from hits on it (a
  // boon). Inert in a normal battle, like goofiness itself.
  goofiness_modifier: {
    unit: "signed goofiness points (the scale runs 0-127) added to every move used against the carrier, goofy mode only",
    min: -60,
    max: 60,
    describe: (m) => `${signedPoints(m)} goofiness against it`,
    explain: (m) =>
      `Moves used against it count as ${Math.abs(m)} points ${m >= 0 ? "goofier" : "more serious"}, so in goofy mode they hit it ${m >= 0 ? "harder" : "softer"}.`,
  },
  // Critical-hit rate is a property of the move, but a fighter's state can
  // sharpen or dull its aim: these points are added to the crit chance of
  // every move the carrier uses.
  crit_modifier: {
    unit: "signed percentage points added to the critical-hit chance of the carrier's own moves",
    min: -50,
    max: 50,
    describe: (m) => `crit chance ${signed(m)}`,
    explain: (m) => `Its moves are ${Math.abs(m)} points ${m >= 0 ? "more" : "less"} likely to land a critical hit.`,
  },
};

export function isStatusEffectKind(value: unknown): value is StatusEffectKind {
  return typeof value === "string" && (STATUS_EFFECT_KINDS as readonly string[]).includes(value);
}

// Clamps a raw (kind, magnitude) list into a valid, de-duplicated spec list.
// Used on the way in from the LLM and from seed data alike.
export function sanitizeStatusEffects(raw: unknown): StatusEffectSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: StatusEffectSpec[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { kind, magnitude } = item as Record<string, unknown>;
    if (!isStatusEffectKind(kind)) continue;
    if (out.some((e) => e.kind === kind)) continue;
    const n = typeof magnitude === "number" ? magnitude : Number(magnitude);
    if (!Number.isFinite(n)) continue;
    const { min, max } = STATUS_EFFECT_INFO[kind];
    const clamped = Math.min(max, Math.max(min, Math.round(n)));
    if (clamped === 0) continue;
    out.push({ kind, magnitude: clamped });
  }
  return out;
}

// What a fighter's whole status list amounts to mechanically this turn.
// Modifiers from several conditions multiply; over-time ticks add; the skip
// chance is that of the most incapacitating condition rather than a sum, so
// two mild dazes don't add up to a coma.
export type MechanicalSummary = {
  attackMultiplier: number;
  defenseMultiplier: number;
  speedMultiplier: number;
  skipChance: number;
  // Percent of max HP, already netted: positive heals, negative hurts.
  damagePerTurnPercent: number;
  healPerTurnPercent: number;
  // Chance that a damaging attack on the carrier is blocked outright; the
  // strongest protection counts, like the skip chance.
  blockChance: number;
  // Goofiness points added to any move used against the carrier.
  targetGoofinessModifier: number;
  // Percentage points added to the crit chance of the carrier's own moves.
  critModifier: number;
};

export function summarizeEffects(effectLists: StatusEffectSpec[][]): MechanicalSummary {
  const summary: MechanicalSummary = {
    attackMultiplier: 1,
    defenseMultiplier: 1,
    speedMultiplier: 1,
    skipChance: 0,
    damagePerTurnPercent: 0,
    healPerTurnPercent: 0,
    blockChance: 0,
    targetGoofinessModifier: 0,
    critModifier: 0,
  };
  for (const effects of effectLists) {
    for (const { kind, magnitude } of effects) {
      switch (kind) {
        case "damage_over_time":
          summary.damagePerTurnPercent += magnitude;
          break;
        case "heal_over_time":
          summary.healPerTurnPercent += magnitude;
          break;
        case "skip_turn":
          summary.skipChance = Math.max(summary.skipChance, magnitude);
          break;
        case "attack_modifier":
          summary.attackMultiplier *= 1 + magnitude / 100;
          break;
        case "defense_modifier":
          // Positive defense means less damage taken; clamp so stacking
          // shields can never make a fighter heal from being hit.
          summary.defenseMultiplier *= Math.max(0, 1 - magnitude / 100);
          break;
        case "speed_modifier":
          summary.speedMultiplier *= Math.max(0, 1 + magnitude / 100);
          break;
        case "immunity":
          summary.blockChance = Math.max(summary.blockChance, magnitude);
          break;
        case "goofiness_modifier":
          summary.targetGoofinessModifier += magnitude;
          break;
        case "crit_modifier":
          summary.critModifier += magnitude;
          break;
      }
    }
  }
  return summary;
}

export function explainEffect(effect: StatusEffectSpec): string {
  return STATUS_EFFECT_INFO[effect.kind].explain(effect.magnitude);
}

// The compact form shown to the referee next to a status name.
export function describeEffects(effects: StatusEffectSpec[]): string {
  return effects.map((e) => STATUS_EFFECT_INFO[e.kind].describe(e.magnitude)).join(", ");
}
