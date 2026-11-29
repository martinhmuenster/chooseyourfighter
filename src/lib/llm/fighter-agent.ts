import Anthropic from "@anthropic-ai/sdk";
import type { FighterProfile, LlmResult } from "./types";
import { FIGHTER_PROFILE_MODEL, FIGHTER_PROFILE_SYSTEM_PROMPT } from "./fighter-config";
import { callTool, clampInt } from "./tool-call";
import { MIN_FIGHTER_HP, STARTER_MOVE_COUNT } from "../constants";

const MAX_TOKENS = 320;

const TOOL: Anthropic.Tool = {
  name: "set_fighter_profile",
  description: "Set this fighter's baseline HP and Speed, a representative emoji, and its starting moves",
  input_schema: {
    type: "object",
    properties: {
      hp: { type: "integer", minimum: 20, maximum: 127, description: "Baseline HP, 20-127, any integer" },
      speed: { type: "integer", minimum: 0, maximum: 127, description: "Baseline Speed, 0-127, any integer" },
      emoji: { type: "string", description: "A single emoji representing this fighter" },
      moves: {
        type: "array",
        items: { type: "string" },
        minItems: STARTER_MOVE_COUNT,
        maxItems: STARTER_MOVE_COUNT,
        description: `Exactly ${STARTER_MOVE_COUNT} short move names suited to this fighter`,
      },
    },
    required: ["hp", "speed", "emoji", "moves"],
  },
};

function validateEmoji(value: unknown): string {
  if (typeof value !== "string") return "❓";
  const trimmed = value.trim();
  // Emoji can span multiple UTF-16 code units; a generous length cap is enough
  // to reject the model returning a whole sentence instead of one glyph.
  if (!trimmed || trimmed.length > 8) return "❓";
  return trimmed;
}

function validateMoves(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const moves: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const text = item.trim();
    const key = text.toLowerCase();
    if (!text || text.length > 40 || seen.has(key)) continue;
    seen.add(key);
    moves.push(text);
  }
  return moves.slice(0, STARTER_MOVE_COUNT);
}

export async function generateFighterProfile(
  client: Anthropic,
  name: string
): Promise<LlmResult<FighterProfile>> {
  const result = await callTool(client, {
    model: FIGHTER_PROFILE_MODEL,
    maxTokens: MAX_TOKENS,
    system: FIGHTER_PROFILE_SYSTEM_PROMPT,
    tool: TOOL,
    user: `Fighter: "${name}"`,
  });
  if (!result.ok) return result;

  const input = result.data;
  return {
    ok: true,
    data: {
      hp: clampInt(input.hp, MIN_FIGHTER_HP, 127, 40),
      speed: clampInt(input.speed, 0, 127, 40),
      emoji: validateEmoji(input.emoji),
      // A profile with no usable moves is still a fighter; the caller falls
      // back to generic presets.
      starterMoves: validateMoves(input.moves),
    },
  };
}
