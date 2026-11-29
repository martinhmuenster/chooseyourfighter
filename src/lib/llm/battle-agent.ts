import Anthropic from "@anthropic-ai/sdk";
import type {
  EnvironmentChange,
  LlmResult,
  Magnitude,
  MagnitudeBasis,
  OpponentPayload,
  SelfPayload,
  StatusEffect,
  TurnActionOutcome,
  TurnResolutionContext,
  TurnResolutionResult,
  TurnResolutionSide,
} from "./types";
import { BATTLE_RESOLUTION_MODEL, BATTLE_RESOLUTION_SYSTEM_PROMPT } from "./battle-config";
import { callTool, clampInt, optionalString } from "./tool-call";
import { describeEffects } from "../status-effects";

const MAX_TOKENS = 1024;

const MAGNITUDE_SCHEMA = {
  type: "object" as const,
  properties: {
    percent: { type: "integer" as const, minimum: 0, maximum: 200, description: "Any integer; not rounded to 5s" },
    of: {
      type: "string" as const,
      enum: ["capability", "maxHp", "damageDealt"],
      description:
        "What the percentage is of. 'capability' for ordinary attacks, 'maxHp' for self-inflicted costs and fixed-fraction moves, 'damageDealt' for drain and recoil (self payload only).",
    },
  },
  required: ["percent", "of"],
  additionalProperties: false,
};

const STATUS_SCHEMA = {
  type: "object" as const,
  properties: {
    name: {
      type: "string" as const,
      description:
        "Short lowercase condition name, e.g. 'asleep', 'burning', 'muscles tired'. Reuse an existing name exactly to refresh it.",
    },
    duration: {
      type: "integer" as const,
      minimum: 1,
      maximum: 10,
      description:
        "Full turns it lasts after this one, assuming the move is performed superbly. It takes effect at once. For a condition that lingers by nature (burning, asleep) the number only decides whether a weak performance lands it at all.",
    },
  },
  required: ["name", "duration"],
  additionalProperties: false,
};

// `allowHeal` is false for the opponent payload: a fighter never restores its
// enemy's HP, and offering the field invites exactly that — a move named for a
// blessing or a gift reads as something bestowed on a target, and the opponent
// is the only target named. Removing it makes the mistake unrepresentable.
function sidePayloadSchema(who: string, allowHeal: boolean) {
  const properties: Record<string, unknown> = {
    damage: {
      ...MAGNITUDE_SCHEMA,
      description: `Damage dealt to ${who}. On the capability basis this is the TARGET's vulnerability to this kind of attack assuming it is performed superbly — never lowered because the attacker seems unable to perform the move (the engine already scales for that), never raised because the attacker is impressive.`,
    },
  };
  if (allowHeal) {
    properties.heal = { ...MAGNITUDE_SCHEMA, description: `HP restored to ${who}` };
  }
  return {
    type: "object" as const,
    description: `What this move does to ${who}. Omit fields that don't apply.`,
    properties: {
      ...properties,
      statusAdded: {
        type: "array" as const,
        items: STATUS_SCHEMA,
        description: `Conditions inflicted on ${who}`,
      },
      statusRemoved: {
        type: "array" as const,
        items: { type: "string" as const },
        description: `Names of conditions currently on ${who} that this move cures`,
      },
    },
    required: [],
    additionalProperties: false,
  };
}

// `reasoning` is listed last on purpose: tool input JSON is generated in
// property order, so a trailing field is written after the numbers and cannot
// steer them. It is asked for in production as well as dev (since 2026-09-13,
// when player feedback on a beat became a thing to read): a turn's exact state
// never recurs, so a bad call cannot be reproduced after the fact without one,
// and it costs a few dozen output tokens a turn.
const ENVIRONMENT_SCHEMA = {
  type: "object" as const,
  description:
    "Only for a move that changes the whole field — weather, light, terrain. Omit for any move that does not.",
  properties: {
    name: {
      type: "string" as const,
      description:
        "Short lowercase condition completing 'It is now …': 'raining', 'dark', 'flooded', 'scorching'. Reuse the current name exactly to extend it.",
    },
    duration: {
      type: "integer" as const,
      minimum: 0,
      maximum: 10,
      description: "Turns it lasts from next turn, assuming the move is performed superbly. 0 clears the field.",
    },
  },
  required: ["name", "duration"],
  additionalProperties: false,
};

function outcomeSchema(label: string) {
  const properties: Record<string, unknown> = {
    opponent: sidePayloadSchema(`side ${label}'s opponent`, false),
    self: sidePayloadSchema(`side ${label}'s own fighter`, true),
    environment: ENVIRONMENT_SCHEMA,
  };
  properties.reasoning = {
    type: "string",
    description: "One short sentence on why these numbers, written after them",
  };
  return { type: "object" as const, properties, required: ["opponent", "self"], additionalProperties: false };
}

export const RESOLVE_TURN_TOOL: Anthropic.Tool = {
  name: "resolve_turn",
  description: "Report the effects of this battle turn for each side that had an action",
  input_schema: {
    type: "object",
    properties: {
      sideA: {
        ...outcomeSchema("A"),
        description: "Outcome of side A's move. Required whenever side A uses a move; omit only if side A had no action.",
      },
      sideB: {
        ...outcomeSchema("B"),
        description: "Outcome of side B's move. Required whenever side B uses a move; omit only if side B had no action.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

// The referee sees a fighter's name, its conditions (with the numbers the
// engine already applies for them, so they are not priced in twice), and its
// move. Speed, HP, and the capability score are all deliberately withheld:
// speed only matters for order, which is stated; HP invites scaling a hit to
// remaining health; capability invites reading a skilled attacker as a
// vulnerable target.
function describeSide(label: "A" | "B", side: TurnResolutionSide): string {
  const f = side.fighter;
  const conditions = f.statuses.length
    ? f.statuses
        .map((s) => {
          const left = s.turnsRemaining === null ? "lingering" : `${s.turnsRemaining} left`;
          const fx = describeEffects(s.effects);
          return `${s.name} (${fx ? `${left}; ${fx}` : left})`;
        })
        .join(", ")
    : "none";
  const lines = [`Side ${label}: "${f.name}"`, `  Conditions: ${conditions}`];
  lines.push(side.action ? `  Uses "${side.action.moveText}"` : "  No action this turn.");
  return lines.join("\n");
}

function buildUserMessage(context: TurnResolutionContext): string {
  const env = context.environment
    ? `Field: ${context.environment.name} (${context.environment.turnsRemaining} left).`
    : "Field: clear.";
  return [
    `Turn ${context.turnNumber}. Side ${context.firstMover} acts first. ${env}`,
    describeSide("A", context.sideA),
    describeSide("B", context.sideB),
  ].join("\n\n");
}

// Haiku 5.5 sometimes sends a nested object or array as its JSON text rather
// than as structure (the tool is not strict) — seen on about one turn in six
// in replays of production turns, and every one was a move silently playing
// as "no effect". Read the text back into structure wherever a payload is
// expected; anything that does not parse is left as it was and rejected by
// the usual checks.
function decoded(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const text = raw.trim();
  if (!text.startsWith("{") && !text.startsWith("[")) return raw;
  try {
    return JSON.parse(text);
  } catch {
    return raw;
  }
}

function parseMagnitude(rawInput: unknown, allowDamageDealt: boolean): Magnitude | null {
  const raw = decoded(rawInput);
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const percent = clampInt(input.percent, 0, 200, 0);
  if (percent === 0) return null;
  let of = input.of;
  if (of !== "capability" && of !== "maxHp" && of !== "damageDealt") of = "capability";
  // A damageDealt basis on the opponent's own damage is circular — the value
  // it refers to is the one being computed. Fall back to the normal basis.
  if (of === "damageDealt" && !allowDamageDealt) of = "capability";
  return { percent, of: of as MagnitudeBasis };
}

function normalizeStatusName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!name || name.length > 40) return null;
  return name;
}

function parseStatuses(rawInput: unknown): StatusEffect[] {
  const raw = decoded(rawInput);
  if (!Array.isArray(raw)) return [];
  const out: StatusEffect[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const input = item as Record<string, unknown>;
    const name = normalizeStatusName(input.name);
    if (!name) continue;
    if (out.some((s) => s.name === name)) continue;
    out.push({ name, duration: clampInt(input.duration, 1, 10, 3) });
  }
  return out.slice(0, 4);
}

function parseStatusRemovals(rawInput: unknown): string[] {
  const raw = decoded(rawInput);
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const name = normalizeStatusName(item);
    if (name && !out.includes(name)) out.push(name);
  }
  return out.slice(0, 4);
}

function asRecord(rawInput: unknown): Record<string, unknown> {
  const raw = decoded(rawInput);
  return (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
}

function parseOpponentPayload(raw: unknown): OpponentPayload {
  const input = asRecord(raw);
  return {
    damage: parseMagnitude(input.damage, false),
    statusAdded: parseStatuses(input.statusAdded),
    statusRemoved: parseStatusRemovals(input.statusRemoved),
  };
}

function parseSelfPayload(raw: unknown): SelfPayload {
  const input = asRecord(raw);
  return {
    ...parseOpponentPayload(raw),
    damage: parseMagnitude(input.damage, true),
    heal: parseMagnitude(input.heal, true),
  };
}

function parseEnvironment(rawInput: unknown): EnvironmentChange | null {
  const raw = decoded(rawInput);
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const name = normalizeStatusName(input.name);
  if (!name) return null;
  return { name, duration: clampInt(input.duration, 0, 10, 3) };
}

function parseOutcome(rawInput: unknown): TurnActionOutcome | null {
  const raw = decoded(rawInput);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const opponent = parseOpponentPayload(input.opponent);
  const self = parseSelfPayload(input.self);
  const environment = parseEnvironment(input.environment);

  // A fighter never heals its opponent. The field isn't offered, but a model
  // determined to bestow a blessing can still put one there — send it where it
  // was always meant to go rather than letting the caster help its enemy.
  const strayHeal = parseMagnitude(asRecord(input.opponent).heal, false);
  if (strayHeal && !self.heal) self.heal = strayHeal;

  return { opponent, self, environment, reasoning: optionalString(input.reasoning) };
}

// Exposed for tests: the sanitising layer between the model's raw tool input
// and the engine is where game invariants are enforced, so it needs covering.
export const parseOutcomeForTest = parseOutcome;
export const buildUserMessageForTest = buildUserMessage;

// The other half of the JSON-text problem (see `decoded`). Sometimes Haiku 5.5
// opens one side as a string and never closes it, so the rest of the answer
// ends up inside that string: sideB holds `{...B...}, "sideA": {...A...}}`
// and sideA is absent. That is invalid JSON on its own, but with its key put
// back in front it is exactly the top-level object the tool asked for. So for
// a side that arrives as unparseable text, rebuild that object and take any
// side it yields that the answer does not already have. Without this, both
// moves of such a turn played as "no effect".
function repairSides(data: Record<string, unknown>): Record<string, unknown> {
  const repaired = { ...data };
  for (const key of ["sideA", "sideB"] as const) {
    const value = data[key];
    if (typeof value !== "string" || decoded(value) !== value) continue;
    let rebuilt: unknown;
    try {
      rebuilt = JSON.parse(`{"${key}": ${value.trim()}`);
    } catch {
      continue;
    }
    const sides = asRecord(rebuilt);
    for (const side of ["sideA", "sideB"] as const) {
      if (side === key || typeof data[side] !== "object" || data[side] === null) repaired[side] = sides[side] ?? repaired[side];
    }
  }
  return repaired;
}

export const repairSidesForTest = repairSides;

export async function resolveTurn(
  client: Anthropic,
  context: TurnResolutionContext
): Promise<LlmResult<TurnResolutionResult>> {
  const result = await callTool(client, {
    model: BATTLE_RESOLUTION_MODEL,
    maxTokens: MAX_TOKENS,
    system: BATTLE_RESOLUTION_SYSTEM_PROMPT,
    // The only agent with a prompt cache: it is the only one called fresh
    // every turn. See tool-call.ts for the TTL reasoning.
    cacheSystemPrompt: true,
    tool: RESOLVE_TURN_TOOL,
    user: buildUserMessage(context),
  });
  if (!result.ok) return result;

  const data = repairSides(result.data);
  return {
    ok: true,
    data: {
      sideA: context.sideA.action ? parseOutcome(data.sideA) : null,
      sideB: context.sideB.action ? parseOutcome(data.sideB) : null,
    },
  };
}
