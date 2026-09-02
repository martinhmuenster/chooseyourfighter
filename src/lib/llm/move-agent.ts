import Anthropic from "@anthropic-ai/sdk";
import type { FighterIdentity, LlmResult, MoveCapabilityResult } from "./types";
import {
  MOVE_CAPABILITY_MODEL,
  MOVE_CAPABILITY_REASONING_SUFFIX,
  MOVE_CAPABILITY_SYSTEM_PROMPT,
} from "./move-config";
import { isDev } from "../utils";

const MAX_TOKENS = 128;

const CAPABILITY_PROPERTY = {
  type: "integer" as const,
  minimum: 0,
  maximum: 127,
  description: "Capability score, 0-127, judged with no opponent in mind",
};

// `reasoning` is only ever read by a human poking at the capability cache, so
// it is asked for in dev and skipped in production, where it would just be
// output tokens nobody reads.
const TOOLS: Anthropic.Tool[] = [
  {
    name: "set_capability",
    description: "Set how capable this fighter is at executing this move, independent of any opponent",
    input_schema: {
      type: "object",
      properties: isDev
        ? {
            capability: CAPABILITY_PROPERTY,
            reasoning: { type: "string", description: "One-sentence rationale for the score" },
          }
        : { capability: CAPABILITY_PROPERTY },
      required: ["capability"],
    },
  },
];

const SYSTEM_PROMPT = isDev
  ? MOVE_CAPABILITY_SYSTEM_PROMPT + MOVE_CAPABILITY_REASONING_SUFFIX
  : MOVE_CAPABILITY_SYSTEM_PROMPT;

function clampCapability(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 40;
  return Math.min(127, Math.max(0, Math.round(n)));
}
export async function judgeMoveCapability(
  client: Anthropic,
  fighter: FighterIdentity,
  moveText: string
): Promise<LlmResult<MoveCapabilityResult>> {
  const response = await client.messages.create({
    model: MOVE_CAPABILITY_MODEL,
    max_tokens: MAX_TOKENS,
    system: [
      {
        type: "text",
        // No cache_control here on purpose. This call is already cached
        // permanently in the DB (one row per fighter+move pair), so repeats never
        // reach the API and there is nothing for a prompt cache to serve.
        // The prefix is also far below Haiku 4.5's 4096-token minimum, and an
        // active cache with a poor hit rate costs more than none at all.
        text: SYSTEM_PROMPT,
      },
    ],
    tools: TOOLS,
    tool_choice: { type: "any" },
    messages: [
      {
        role: "user",
        content: `Fighter: "${fighter.name}" (baseline HP ${fighter.hp}, Speed ${fighter.speed})\nMove: "${moveText}"`,
      },
    ],
  });

  const toolUse = response.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
  );
  if (!toolUse) return { ok: false, reason: "no_tool_call" };

  const input = toolUse.input as Record<string, unknown>;
  return {
    ok: true,
    data: {
      capability: clampCapability(input.capability),
      reasoning: typeof input.reasoning === "string" ? input.reasoning : undefined,
    },
  };
}
