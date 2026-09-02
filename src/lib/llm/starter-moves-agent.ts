import Anthropic from "@anthropic-ai/sdk";
import type { FighterIdentity, LlmResult } from "./types";
import { STARTER_MOVES_MODEL, STARTER_MOVES_SYSTEM_PROMPT } from "./starter-moves-config";
import { STARTER_MOVE_COUNT } from "../constants";

const MAX_TOKENS = 128;

const TOOLS: Anthropic.Tool[] = [
  {
    name: "suggest_starter_moves",
    description: `Suggest exactly ${STARTER_MOVE_COUNT} starting moves for this fighter`,
    input_schema: {
      type: "object",
      properties: {
        moves: {
          type: "array",
          items: { type: "string" },
          minItems: STARTER_MOVE_COUNT,
          maxItems: STARTER_MOVE_COUNT,
          description: `Exactly ${STARTER_MOVE_COUNT} move names, thematically suited to this fighter`,
        },
      },
      required: ["moves"],
    },
  },
];

export async function suggestStarterMoves(
  client: Anthropic,
  fighter: FighterIdentity
): Promise<LlmResult<string[]>> {
  const response = await client.messages.create({
    model: STARTER_MOVES_MODEL,
    max_tokens: MAX_TOKENS,
    system: [
      {
        type: "text",
        // No cache_control here on purpose: this runs once per fighter at
        // creation and its results are persisted, so repeats never reach the
        // API. The prefix is also far below Haiku 4.5's 4096-token minimum.
        text: STARTER_MOVES_SYSTEM_PROMPT,
      },
    ],
    tools: TOOLS,
    tool_choice: { type: "any" },
    messages: [
      {
        role: "user",
        content: `Fighter: "${fighter.name}" (baseline HP ${fighter.hp}, Speed ${fighter.speed})`,
      },
    ],
  });

  const toolUse = response.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
  );
  if (!toolUse) return { ok: false, reason: "no_tool_call" };

  const input = toolUse.input as Record<string, unknown>;
  const moves = Array.isArray(input.moves)
    ? input.moves.filter((m): m is string => typeof m === "string" && m.trim().length > 0)
    : [];
  if (moves.length === 0) return { ok: false, reason: "no_moves_returned" };

  return { ok: true, data: moves.slice(0, STARTER_MOVE_COUNT) };
}
