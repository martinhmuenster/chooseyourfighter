import type {
  FighterIdentity,
  FighterStats,
  LLMProvider,
  LlmResult,
  MoveCapabilityResult,
  MoveTraits,
  StatusTraits,
  TurnActionOutcome,
  TurnResolutionContext,
  TurnResolutionResult,
} from "./types";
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
    moves.push(`mock ${word}`);
  }
  return moves;
}

export class MockLLM implements LLMProvider {
  async generateFighterStats(name: string): Promise<LlmResult<FighterStats>> {
    return {
      ok: true,
      data: {
        hp: hashString(`${name}:hp`) % 128,
        speed: hashString(`${name}:speed`) % 128,
        emoji: EMOJI_TABLE[hashString(name) % EMOJI_TABLE.length],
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
    return {
      ok: true,
      data: {
        clearChance: hashString(`${statusName}:clear`) % 101,
        valence: hashString(`${statusName}:valence`) % 2 === 0 ? "boon" : "bane",
      },
    };
  }

  async suggestStarterMoves(fighter: FighterIdentity): Promise<LlmResult<string[]>> {
    return { ok: true, data: pickStarterMoves(fighter.name, STARTER_MOVE_COUNT) };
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
          heal: null,
          statusAdded:
            statusRoll >= 75
              ? [{ name: "mock afflicted", duration: 2 }]
              : [],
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
