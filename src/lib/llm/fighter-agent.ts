import Anthropic from "@anthropic-ai/sdk";
import type { FighterStats, LlmResult } from "./types";
import { FIGHTER_STATS_MODEL, FIGHTER_STATS_SYSTEM_PROMPT } from "./fighter-config";

const MAX_TOKENS = 128;

const TOOLS: Anthropic.Tool[] = [
  {
    name: "set_fighter_stats",
    description: "Set this fighter's baseline HP and Speed stats, plus a representative emoji",
    input_schema: {
      type: "object",
      properties: {
        hp: { type: "integer", minimum: 0, maximum: 127, description: "Baseline HP, 0-127" },
        speed: { type: "integer", minimum: 0, maximum: 127, description: "Baseline Speed, 0-127" },
        emoji: { type: "string", description: "A single emoji representing this fighter" },
      },
      required: ["hp", "speed", "emoji"],
    },
  },
];

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function validateEmoji(value: unknown): string {
  if (typeof value !== "string") return "❓";
  const trimmed = value.trim();
  // Emoji can span multiple UTF-16 code units; a generous length cap is enough
  // to reject the model returning a whole sentence instead of one glyph.
  if (!trimmed || trimmed.length > 8) return "❓";
  return trimmed;
}

export async function generateFighterStats(
  client: Anthropic,
  name: string
): Promise<LlmResult<FighterStats>> {
  const response = await client.messages.create({
    model: FIGHTER_STATS_MODEL,
    max_tokens: MAX_TOKENS,
    system: [
      {
        type: "text",
        // No cache_control here on purpose. This call is already cached
        // permanently in the DB (one row per fighter), so repeats never
        // reach the API and there is nothing for a prompt cache to serve.
        // The prefix is also far below Haiku 4.5's 4096-token minimum, and an
        // active cache with a poor hit rate costs more than none at all.
        text: FIGHTER_STATS_SYSTEM_PROMPT,
      },
    ],
    tools: TOOLS,
    tool_choice: { type: "any" },
    messages: [{ role: "user", content: `Fighter: "${name}"` }],
  });

  const toolUse = response.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
  );
  if (!toolUse) return { ok: false, reason: "no_tool_call" };

  const input = toolUse.input as Record<string, unknown>;
  return {
    ok: true,
    data: {
      hp: clamp(input.hp, 0, 127, 40),
      speed: clamp(input.speed, 0, 127, 40),
      emoji: validateEmoji(input.emoji),
    },
  };
}
