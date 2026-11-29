import Anthropic from "@anthropic-ai/sdk";
import type { LlmResult, MoveTraits } from "./types";
import { MOVE_TRAITS_MODEL, MOVE_TRAITS_SYSTEM_PROMPT } from "./move-traits-config";
import { callTool, clampInt, optionalString } from "./tool-call";
import { isDev } from "../utils";

const MAX_TOKENS = 256;

const BASE_PROPERTIES = {
  criticalHitRate: {
    type: "integer" as const,
    minimum: 0,
    maximum: 100,
    description: "How often this move lands an exceptional hit, for anyone using it",
  },
  goofiness: {
    type: "integer" as const,
    minimum: 0,
    maximum: 127,
    description: "How absurd or comedic the move is, judged on concept rather than effectiveness",
  },
};

const TOOL: Anthropic.Tool = {
  name: "set_move_traits",
  description: "Set the intrinsic critical-hit rate and goofiness of this move, independent of any fighter",
  input_schema: {
    type: "object",
    properties: isDev
      ? { ...BASE_PROPERTIES, reasoning: { type: "string", description: "One-sentence rationale" } }
      : BASE_PROPERTIES,
    required: ["criticalHitRate", "goofiness"],
  },
};

export async function judgeMoveTraits(
  client: Anthropic,
  moveText: string
): Promise<LlmResult<MoveTraits>> {
  const result = await callTool(client, {
    model: MOVE_TRAITS_MODEL,
    maxTokens: MAX_TOKENS,
    system: MOVE_TRAITS_SYSTEM_PROMPT,
    tool: TOOL,
    user: `Move: "${moveText}"`,
  });
  if (!result.ok) return result;

  return {
    ok: true,
    data: {
      criticalHitRate: clampInt(result.data.criticalHitRate, 0, 100, 10),
      goofiness: clampInt(result.data.goofiness, 0, 127, 40),
      reasoning: optionalString(result.data.reasoning),
    },
  };
}
