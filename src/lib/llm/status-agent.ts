import Anthropic from "@anthropic-ai/sdk";
import type { LlmResult, StatusTraits } from "./types";
import { STATUS_TRAITS_MODEL, STATUS_TRAITS_SYSTEM_PROMPT } from "./status-config";
import { isDev } from "../utils";

const MAX_TOKENS = 128;

const BASE_PROPERTIES = {
  clearChance: {
    type: "integer" as const,
    minimum: 0,
    maximum: 100,
    description: "Per-turn chance the condition ends on its own — volatility, not brevity",
  },
  valence: {
    type: "string" as const,
    enum: ["boon", "bane"],
    description: "Whether carrying this condition helps ('boon') or hurts ('bane') the fighter that has it",
  },
};

const TOOLS: Anthropic.Tool[] = [
  {
    name: "set_status_traits",
    description: "Set the intrinsic volatility and valence of this condition, independent of who has it",
    input_schema: {
      type: "object",
      properties: isDev
        ? { ...BASE_PROPERTIES, reasoning: { type: "string", description: "One-sentence rationale" } }
        : BASE_PROPERTIES,
      required: ["clearChance", "valence"],
    },
  },
];

export async function judgeStatusTraits(
  client: Anthropic,
  statusName: string
): Promise<LlmResult<StatusTraits>> {
  const response = await client.messages.create({
    model: STATUS_TRAITS_MODEL,
    max_tokens: MAX_TOKENS,
    system: [
      {
        type: "text",
        // No cache_control: judged once per condition and stored in the Status
        // table, so repeats never reach the API.
        text: STATUS_TRAITS_SYSTEM_PROMPT,
      },
    ],
    tools: TOOLS,
    tool_choice: { type: "any" },
    messages: [{ role: "user", content: `Condition: "${statusName}"` }],
  });

  const toolUse = response.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
  );
  if (!toolUse) return { ok: false, reason: "no_tool_call" };

  const input = toolUse.input as Record<string, unknown>;
  const raw = typeof input.clearChance === "number" ? input.clearChance : Number(input.clearChance);
  return {
    ok: true,
    data: {
      clearChance: Number.isFinite(raw) ? Math.min(100, Math.max(0, Math.round(raw))) : 0,
      valence: input.valence === "boon" ? "boon" : "bane",
      reasoning: typeof input.reasoning === "string" ? input.reasoning : undefined,
    },
  };
}
