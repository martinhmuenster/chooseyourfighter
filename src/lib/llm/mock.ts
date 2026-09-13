import type {
  FighterIdentity,
  FighterProfile,
  LLMProvider,
  LlmResult,
  MoveCapabilityResult,
  MoveTraits,
  StatusTraits,
  TurnActionOutcome,
  TurnResolutionContext,
  TurnResolutionResult,
} from "./types";
import type { StatusEffectSpec } from "../status-effects";
import { hashString } from "../utils";
import { STARTER_MOVE_COUNT } from "../constants";

const EMOJI_TABLE = [
  "🐆", "🍩", "🐍", "🪨", "🌪️", "🦈", "🍕", "🧊",
  "🐺", "🌵", "🕷️", "🐙", "🔥", "🌙", "🦂", "🍔",
];

// Generic move-name fragments to deterministically assemble mock starter
// moves from — no network, no real thematic judgment, just enough variety
// that different fighters don't all get the identical 3 moves.
const MOVE_WORD_BANK = [
  "strike", "slam", "flurry", "guard", "focus", "lunge", "burst", "wave",
  "surge", "grip", "flash", "howl", "charge", "spin", "snap", "drift",
];

function pickStarterMoves(name: string, count: number): string[] {
  const moves: string[] = [];
  for (let i = 0; i < count; i++) {
    const word = MOVE_WORD_BANK[hashString(`${name}:starter:${i}`) % MOVE_WORD_BANK.length];
    const move = `mock ${word}`;
    if (!moves.includes(move)) moves.push(move);
  }
  return moves;
}

// Mechanical effects are keyed off the condition's name so that a test (or a
// dev battle) can provoke a specific effect just by naming it: anything
// containing "burn" ticks damage, "asleep" stops the carrier acting, etc.
function mockEffects(statusName: string): StatusEffectSpec[] {
  const effects: StatusEffectSpec[] = [];
  if (/burn|poison|seed|bleed/.test(statusName)) effects.push({ kind: "damage_over_time", magnitude: 10 });
  if (/regen|bless|heal/.test(statusName)) effects.push({ kind: "heal_over_time", magnitude: 10 });
  if (/asleep|frozen|stun/.test(statusName)) effects.push({ kind: "skip_turn", magnitude: 100 });
  if (/paraly|dazed/.test(statusName)) effects.push({ kind: "skip_turn", magnitude: 25 });
  if (/tired|fatigue|weak/.test(statusName)) effects.push({ kind: "attack_modifier", magnitude: -25 });
  if (/sharpen|enraged|focused/.test(statusName)) effects.push({ kind: "attack_modifier", magnitude: 25 });
  if (/shield|harden/.test(statusName)) effects.push({ kind: "defense_modifier", magnitude: 30 });
  if (/exposed|soaked/.test(statusName)) effects.push({ kind: "defense_modifier", magnitude: -20 });
  if (/slow/.test(statusName)) effects.push({ kind: "speed_modifier", magnitude: -40 });
  if (/quick|energi/.test(statusName)) effects.push({ kind: "speed_modifier", magnitude: 30 });
  if (/immun|invulner|invincib/.test(statusName)) effects.push({ kind: "immunity", magnitude: 100 });
  if (/evasive|phasing/.test(statusName)) effects.push({ kind: "immunity", magnitude: 40 });
  if (/stink|smelly|silly/.test(statusName)) effects.push({ kind: "goofiness_modifier", magnitude: 15 });
  if (/deadpan|solemn|serious/.test(statusName)) effects.push({ kind: "goofiness_modifier", magnitude: -20 });
  if (/keen|precise|locked on/.test(statusName)) effects.push({ kind: "crit_modifier", magnitude: 25 });
  if (/shaking|unsteady/.test(statusName)) effects.push({ kind: "crit_modifier", magnitude: -20 });
  return effects;
}

// The classic afflictions and the over-time conditions linger; everything
// else runs a timer, matching what the status prompt teaches.
function mockPersistence(statusName: string): "timed" | "lingering" {
  return /burn|poison|seed|bleed|curse|asleep|frozen|paraly|confus|regen|bless|linger/.test(statusName)
    ? "lingering"
    : "timed";
}

function mockValence(statusName: string, effects: StatusEffectSpec[]): "boon" | "bane" {
  if (effects.length) {
    const helpful = effects.every(
      (e) =>
        e.kind === "heal_over_time" ||
        e.kind === "immunity" ||
        (e.kind === "goofiness_modifier" && e.magnitude < 0) ||
        (e.kind === "crit_modifier" && e.magnitude > 0) ||
        ((e.kind === "attack_modifier" || e.kind === "defense_modifier" || e.kind === "speed_modifier") &&
          e.magnitude > 0)
    );
    return helpful ? "boon" : "bane";
  }
  return hashString(`${statusName}:valence`) % 2 === 0 ? "boon" : "bane";
}

export class MockLLM implements LLMProvider {
  async generateFighterProfile(name: string): Promise<LlmResult<FighterProfile>> {
    return {
      ok: true,
      data: {
        hp: 20 + (hashString(`${name}:hp`) % 108),
        speed: hashString(`${name}:speed`) % 128,
        emoji: EMOJI_TABLE[hashString(name) % EMOJI_TABLE.length],
        starterMoves: pickStarterMoves(name, STARTER_MOVE_COUNT),
      },
    };
  }

  async judgeMoveCapability(
    fighter: FighterIdentity,
    moveText: string
  ): Promise<LlmResult<MoveCapabilityResult>> {
    return {
      ok: true,
      data: {
        capability: hashString(`${fighter.name}:${moveText}`) % 128,
      },
    };
  }

  async judgeMoveTraits(moveText: string): Promise<LlmResult<MoveTraits>> {
    return {
      ok: true,
      data: {
        criticalHitRate: hashString(`${moveText}:crit`) % 101,
        goofiness: hashString(`${moveText}:goofiness`) % 128,
      },
    };
  }

  async judgeStatusTraits(statusName: string): Promise<LlmResult<StatusTraits>> {
    const effects = mockEffects(statusName);
    const persistence = mockPersistence(statusName);
    return {
      ok: true,
      data: {
        persistence,
        clearChance: persistence === "lingering" ? hashString(`${statusName}:clear`) % 101 : 0,
        valence: mockValence(statusName, effects),
        effects,
      },
    };
  }

  async resolveTurn(context: TurnResolutionContext): Promise<LlmResult<TurnResolutionResult>> {
    // Deterministic stand-in for the real referee: a plain attack whose
    // percentage is derived from the fighter/move pair, plus a status on any
    // move whose text hashes into the top quarter, so status handling has
    // something to exercise without a network call.
    const outcome = (fighterName: string, moveText: string): TurnActionOutcome => {
      const percent = 25 + (hashString(`${fighterName}:${moveText}:effectiveness`) % 76);
      const statusRoll = hashString(`${fighterName}:${moveText}:status`) % 100;
      return {
        opponent: {
          damage: { percent, of: "capability" },
          statusAdded: statusRoll >= 75 ? [{ name: "mock afflicted", duration: 2 }] : [],
          statusRemoved: [],
        },
        self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
      };
    };

    return {
      ok: true,
      data: {
        sideA: context.sideA.action
          ? outcome(context.sideA.fighter.name, context.sideA.action.moveText)
          : null,
        sideB: context.sideB.action
          ? outcome(context.sideB.fighter.name, context.sideB.action.moveText)
          : null,
      },
    };
  }
}
