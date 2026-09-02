import Anthropic from "@anthropic-ai/sdk";
import type { FighterIdentity, LlmResult, MoveCapabilityResult } from "./types";
import {
  MOVE_CAPABILITY_MODEL,
  MOVE_CAPABILITY_REASONING_SUFFIX,
  MOVE_CAPABILITY_SYSTEM_PROMPT,
} from "./move-config";
import { callTool, clampInt, optionalString } from "./tool-call";
import { isDev } from "../utils";

const MAX_TOKENS = 128;

const CAPABILITY_PROPERTY = {
  type: "integer" as const,
  minimum: 0,
  maximum: 127,
  description: "Capability score, 0-127, any integer, judged with no opponent in mind",
};

// `reasoning` is only ever read by a human poking at the capability cache, so
// it is asked for in dev and skipped in production, where it would just be
// output tokens nobody reads.
const TOOL: Anthropic.Tool = {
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
};

const SYSTEM_PROMPT = isDev
  ? MOVE_CAPABILITY_SYSTEM_PROMPT + MOVE_CAPABILITY_REASONING_SUFFIX
  : MOVE_CAPABILITY_SYSTEM_PROMPT;

export async function judgeMoveCapability(
  client: Anthropic,
  fighter: FighterIdentity,
  moveText: string
): Promise<LlmResult<MoveCapabilityResult>> {
  const result = await callTool(client, {
    model: MOVE_CAPABILITY_MODEL,
    maxTokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    tool: TOOL,
    user: `Fighter: "${fighter.name}" (baseline HP ${fighter.hp}, Speed ${fighter.speed})\nMove: "${moveText}"`,
  });
  if (!result.ok) return result;

  return {
    ok: true,
    data: {
      capability: clampInt(result.data.capability, 0, 127, 40),
      reasoning: optionalString(result.data.reasoning),
    },
  };
}
