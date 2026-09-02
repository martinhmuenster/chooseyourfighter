import Anthropic from "@anthropic-ai/sdk";
import type {
  LlmResult,
  Magnitude,
  MagnitudeBasis,
  SidePayload,
  StatusEffect,
  TurnActionOutcome,
  TurnResolutionContext,
  TurnResolutionResult,
  TurnResolutionSide,
} from "./types";
import { BATTLE_RESOLUTION_MODEL, BATTLE_RESOLUTION_SYSTEM_PROMPT } from "./battle-config";
import { isDev } from "../utils";

const MAX_TOKENS = 700;

const MAGNITUDE_SCHEMA = {
  type: "object" as const,
  properties: {
    percent: { type: "integer" as const, minimum: 0, maximum: 200 },
    of: {
      type: "string" as const,
      enum: ["capability", "maxHp", "damageDealt"],
      description:
        "What the percentage is of. 'capability' for ordinary attacks, 'maxHp' for self-inflicted costs and fixed-fraction moves, 'damageDealt' for drain and recoil (self payload only).",
    },
  },
  required: ["percent", "of"],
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
        "Turns it lasts once active, assuming the move is performed superbly. It becomes active next turn.",
    },
  },
  required: ["name", "duration"],
};

// `allowHeal` is false for the opponent payload: a fighter never restores its
// enemy's HP, and offering the field invites exactly that — a move named for a
// blessing or a gift reads as something bestowed on a target, and the opponent
// is the only target named. Removing it makes the mistake unrepresentable.
function sidePayloadSchema(who: string, allowHeal: boolean) {
  const properties: Record<string, unknown> = {
    damage: { ...MAGNITUDE_SCHEMA, description: `Damage dealt to ${who}` },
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
  };
}

// `reasoning` is listed last on purpose: tool input JSON is generated in
// property order, so a trailing field is written after the numbers and cannot
// steer them. That keeps dev and production judgment identical while still
// leaving a diagnostic trail — a turn's exact state never recurs, so a bad
// call cannot be reproduced after the fact without one.
function outcomeSchema(label: string) {
  const properties: Record<string, unknown> = {
    opponent: sidePayloadSchema(`side ${label}'s opponent`, false),
    self: sidePayloadSchema(`side ${label}'s own fighter`, true),
  };
  if (isDev) {
    properties.reasoning = {
      type: "string",
      description: "One short sentence on why these numbers, written after them",
    };
  }
  return { type: "object" as const, properties, required: ["opponent", "self"] };
}

const TOOLS: Anthropic.Tool[] = [
  {
    name: "resolve_turn",
    description: "Report the effects of this battle turn for each side that had an action",
    input_schema: {
      type: "object",
      properties: {
        sideA: {
          ...outcomeSchema("A"),
          description: "Outcome of side A's move. Omit entirely if side A had no action.",
        },
        sideB: {
          ...outcomeSchema("B"),
          description: "Outcome of side B's move. Omit entirely if side B had no action.",
        },
      },
      required: [],
    },
  },
];

function describeSide(label: "A" | "B", side: TurnResolutionSide): string {
  const f = side.fighter;
  const statuses = f.statuses.length
    ? f.statuses.map((s) => `${s.name} (${s.turnsRemaining})`).join(", ")
    : "none";
  const lines = [
    `Side ${label}: "${f.name}" — Speed ${f.speed}, HP ${f.currentHp}/${f.maxHp}`,
    `  Status: ${statuses}`,
  ];
  if (!side.action) {
    lines.push("  No action this turn (switched fighters).");
  } else {
    // The capability score is deliberately withheld. The engine multiplies it
    // in afterwards, and showing it here invites the referee to read a skilled
    // attacker as a vulnerable target — the two are independent.
    lines.push(`  Uses "${side.action.moveText}"`);
  }
  return lines.join("\n");
}

function buildUserMessage(context: TurnResolutionContext): string {
  return [
    `Turn ${context.turnNumber}. First mover this turn: Side ${context.firstMover}.`,
    describeSide("A", context.sideA),
    describeSide("B", context.sideB),
  ].join("\n\n");
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function parseMagnitude(raw: unknown, allowDamageDealt: boolean): Magnitude | null {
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

function parseStatuses(raw: unknown): StatusEffect[] {
  if (!Array.isArray(raw)) return [];
  const out: StatusEffect[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const input = item as Record<string, unknown>;
    const name = normalizeStatusName(input.name);
    if (!name) continue;
    if (out.some((s) => s.name === name)) continue;
    out.push({ name, duration: clampInt(input.duration, 1, 10, 2) });
  }
  return out.slice(0, 4);
}

function parseStatusRemovals(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const name = normalizeStatusName(item);
    if (name && !out.includes(name)) out.push(name);
  }
  return out.slice(0, 4);
}

function parseSidePayload(raw: unknown, allowDamageDealt: boolean): SidePayload {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    damage: parseMagnitude(input.damage, allowDamageDealt),
    heal: parseMagnitude(input.heal, allowDamageDealt),
    statusAdded: parseStatuses(input.statusAdded),
    statusRemoved: parseStatusRemovals(input.statusRemoved),
  };
}

function parseOutcome(raw: unknown): TurnActionOutcome | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const opponent = parseSidePayload(input.opponent, false);
  const self = parseSidePayload(input.self, true);

  // A fighter never heals its opponent. The field isn't offered, but a model
  // determined to bestow a blessing can still put one there — send it where it
  // was always meant to go rather than letting the caster help its enemy.
  if (opponent.heal) {
    self.heal = self.heal ?? opponent.heal;
    opponent.heal = null;
  }

  return {
    opponent,
    self,
    reasoning: typeof input.reasoning === "string" ? input.reasoning : undefined,
  };
}

// Exposed for tests: the sanitising layer between the model's raw tool input
// and the engine is where game invariants are enforced, so it needs covering.
export const parseOutcomeForTest = parseOutcome;

export async function resolveTurn(
  client: Anthropic,
  context: TurnResolutionContext
): Promise<LlmResult<TurnResolutionResult>> {
  const response = await client.messages.create({
    model: BATTLE_RESOLUTION_MODEL,
    max_tokens: MAX_TOKENS,
    system: [
      {
        type: "text",
        text: BATTLE_RESOLUTION_SYSTEM_PROMPT,
        // 1h TTL rather than the 5-minute default: turns are paced by a human
        // deciding a move, so a 5-minute window expires mid-battle and re-pays
        // the write. A 1h write costs 2x (vs 1.25x) and needs ~3 reads to break
        // even, which a battle clears easily.
        //
        // This is the only agent with a prompt cache: it is the only one called
        // fresh every turn. The others are cached permanently in the DB, so
        // their repeats never reach the API at all.
        cache_control: { type: "ephemeral", ttl: "1h" },
      },
    ],
    tools: TOOLS,
    tool_choice: { type: "any" },
    messages: [{ role: "user", content: buildUserMessage(context) }],
  });

  const toolUse = response.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
  );
  if (!toolUse) return { ok: false, reason: "no_tool_call" };

  const input = toolUse.input as Record<string, unknown>;
  return {
    ok: true,
    data: {
      sideA: context.sideA.action ? parseOutcome(input.sideA) : null,
      sideB: context.sideB.action ? parseOutcome(input.sideB) : null,
    },
  };
}
