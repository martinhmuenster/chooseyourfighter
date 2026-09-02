import Anthropic from "@anthropic-ai/sdk";
import type { LlmResult, MoveTraits } from "./types";
import { MOVE_TRAITS_MODEL, MOVE_TRAITS_SYSTEM_PROMPT } from "./move-traits-config";
import { isDev } from "../utils";

const MAX_TOKENS = 128;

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

const TOOLS: Anthropic.Tool[] = [
  {
    name: "set_move_traits",
    description: "Set the intrinsic critical-hit rate and goofiness of this move, independent of any fighter",
    input_schema: {
      type: "object",
      properties: isDev
        ? { ...BASE_PROPERTIES, reasoning: { type: "string", description: "One-sentence rationale" } }
        : BASE_PROPERTIES,
      required: ["criticalHitRate", "goofiness"],
    },
  },
];

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export async function judgeMoveTraits(
  client: Anthropic,
  moveText: string
): Promise<LlmResult<MoveTraits>> {
  const response = await client.messages.create({
    model: MOVE_TRAITS_MODEL,
    max_tokens: MAX_TOKENS,
    system: [
      {
        type: "text",
        // No cache_control: judged once per move and stored in the Move table,
        // so repeats never reach the API. Prefix is also far under Haiku 4.5's
        // 4096-token cacheable minimum.
        text: MOVE_TRAITS_SYSTEM_PROMPT,
      },
    ],
    tools: TOOLS,
    tool_choice: { type: "any" },
    messages: [{ role: "user", content: `Move: "${moveText}"` }],
  });

  const toolUse = response.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
  );
  if (!toolUse) return { ok: false, reason: "no_tool_call" };

  const input = toolUse.input as Record<string, unknown>;
  return {
    ok: true,
    data: {
      criticalHitRate: clampInt(input.criticalHitRate, 0, 100, 10),
      goofiness: clampInt(input.goofiness, 0, 127, 40),
      reasoning: typeof input.reasoning === "string" ? input.reasoning : undefined,
    },
  };
}
