import type { LLMProvider } from "./types";
import { ClaudeLLM } from "./claude";
import { MockLLM } from "./mock";

export function getLLMProvider(): LLMProvider {
  return process.env.LLM_PROVIDER === "mock" ? new MockLLM() : new ClaudeLLM();
}

export type {
  LLMProvider,
  FighterStats,
  FighterIdentity,
  MoveCapabilityResult,
  MoveTraits,
  StatusTraits,
  StatusValence,
  TurnResolutionContext,
  TurnResolutionResult,
  TurnActionOutcome,
  SidePayload,
  StatusEffect,
  ActiveStatus,
  Magnitude,
  MagnitudeBasis,
  TurnResolutionSide,
  TurnResolutionFighter,
  TurnResolutionAction,
  LlmResult,
} from "./types";
