import Anthropic from "@anthropic-ai/sdk";
import type { LlmResult } from "./types";

// Every agent in this directory makes the same shaped request: one system
// prompt, one user line, one tool the model is forced to call, and the tool's
// input is the answer. This is that request, once.
//
// Tools are not marked `strict`. Strict mode rejected `minimum` / `maximum`
// on integer properties when this was written (Haiku 4.5), and those bounds
// are worth more as a hint to the model than the schema guarantee is to us:
// every number is clamped on the way in regardless.
//
// The forced `tool_choice` is deliberate on Haiku 5.5 too: a forced call
// skips thinking, so the answer arrives as fast as it did on Haiku 4.5.
export type ToolCallOptions = {
  model: string;
  maxTokens: number;
  system: string;
  tool: Anthropic.Tool;
  user: string;
  // Only the per-turn referee sets this: it is the one call made fresh every
  // turn. The others are cached permanently in the DB, so their repeats never
  // reach the API and a prompt cache would have nothing to serve.
  cacheSystemPrompt?: boolean;
};

export async function callTool(
  client: Anthropic,
  options: ToolCallOptions
): Promise<LlmResult<Record<string, unknown>>> {
  const response = await client.messages.create({
    model: options.model,
    max_tokens: options.maxTokens,
    system: [
      {
        type: "text",
        text: options.system,
        // 1h TTL rather than the 5-minute default: turns are paced by a human
        // deciding a move, so a 5-minute window expires mid-battle and re-pays
        // the write. A 1h write costs 2x (vs 1.25x) and needs ~3 reads to break
        // even, which a battle clears easily.
        ...(options.cacheSystemPrompt ? { cache_control: { type: "ephemeral", ttl: "1h" } } : {}),
      },
    ],
    tools: [options.tool],
    tool_choice: { type: "any" },
    messages: [{ role: "user", content: options.user }],
  });

  // Haiku 5.5 runs safety classifiers that can decline a request outright
  // (HTTP 200, no tool call). Name it, so the log says why the fallback ran.
  if (response.stop_reason === "refusal") return { ok: false, reason: "refusal" };
  const toolUse = response.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  if (!toolUse) return { ok: false, reason: "no_tool_call" };
  const input = toolUse.input;
  if (!input || typeof input !== "object") return { ok: false, reason: "malformed_tool_input" };
  return { ok: true, data: input as Record<string, unknown> };
}

// Parsing helpers shared by the agents. The model's JSON is treated as
// untrusted input: every number is clamped, every string checked.
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}
