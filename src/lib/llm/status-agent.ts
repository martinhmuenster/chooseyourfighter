import Anthropic from "@anthropic-ai/sdk";
import type { LlmResult, StatusTraits } from "./types";
import { STATUS_TRAITS_MODEL, STATUS_TRAITS_SYSTEM_PROMPT } from "./status-config";
import { callTool, clampInt, optionalString } from "./tool-call";
import { STATUS_EFFECT_KINDS, sanitizeStatusEffects } from "../status-effects";
import { isDev } from "../utils";

const MAX_TOKENS = 384;

const BASE_PROPERTIES = {
  persistence: {
    type: "string" as const,
    enum: ["timed", "lingering"],
    description:
      "'timed' runs the duration the referee gives it and then wears off; 'lingering' has no timer and stays until cured, broken by its clear roll, or the carrier leaves the field",
  },
  clearChance: {
    type: "integer" as const,
    minimum: 0,
    maximum: 100,
    description: "For a lingering condition: per-turn chance it ends on its own. Always 0 for a timed one.",
  },
  valence: {
    type: "string" as const,
    enum: ["boon", "bane"],
    description: "Whether carrying this condition helps ('boon') or hurts ('bane') the fighter that has it",
  },
  effects: {
    type: "array" as const,
    description: "What the engine applies automatically each turn. Empty if the condition is purely situational.",
    items: {
      type: "object" as const,
      properties: {
        kind: { type: "string" as const, enum: [...STATUS_EFFECT_KINDS] },
        magnitude: { type: "integer" as const, description: "Meaning depends on kind; see the instructions" },
      },
      required: ["kind", "magnitude"],
    },
  },
};

// `reasoning` is only ever read by a human poking at the status cache, so it
// is asked for in dev and skipped in production, where it would just be
// output tokens nobody reads.
const TOOL: Anthropic.Tool = {
  name: "set_status_traits",
  description: "Set the intrinsic persistence, volatility, valence, and mechanical effects of this condition, independent of who has it",
  input_schema: {
    type: "object",
    properties: isDev
      ? { ...BASE_PROPERTIES, reasoning: { type: "string", description: "One-sentence rationale" } }
      : BASE_PROPERTIES,
    required: ["persistence", "clearChance", "valence", "effects"],
  },
};

export async function judgeStatusTraits(
  client: Anthropic,
  statusName: string
): Promise<LlmResult<StatusTraits>> {
  const result = await callTool(client, {
    model: STATUS_TRAITS_MODEL,
    maxTokens: MAX_TOKENS,
    system: STATUS_TRAITS_SYSTEM_PROMPT,
    tool: TOOL,
    user: `Condition: "${statusName}"`,
  });
  if (!result.ok) return result;

  const input = result.data;
  const persistence = input.persistence === "lingering" ? "lingering" : "timed";
  return {
    ok: true,
    data: {
      persistence,
      // A timer and a clear roll are two ways to say "short"; a condition
      // gets exactly one of them.
      clearChance: persistence === "lingering" ? clampInt(input.clearChance, 0, 100, 0) : 0,
      valence: input.valence === "boon" ? "boon" : "bane",
      effects: sanitizeStatusEffects(input.effects),
      reasoning: optionalString(input.reasoning),
    },
  };
}
