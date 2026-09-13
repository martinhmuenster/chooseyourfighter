import type { LLMProvider } from "./types";
import { ClaudeLLM } from "./claude";
import { MockLLM } from "./mock";

export function getLLMProvider(): LLMProvider {
  return process.env.LLM_PROVIDER === "mock" ? new MockLLM() : new ClaudeLLM();
}

export type {
  LLMProvider,
  FighterProfile,
  FighterIdentity,
  MoveCapabilityResult,
  MoveTraits,
  StatusTraits,
  StatusPersistence,
  StatusValence,
  TurnResolutionContext,
  TurnResolutionResult,
  TurnActionOutcome,
  OpponentPayload,
  SelfPayload,
  StatusEffect,
  ActiveStatus,
  ActiveEnvironment,
  EnvironmentChange,
  Magnitude,
  MagnitudeBasis,
  TurnResolutionSide,
  TurnResolutionFighter,
  TurnResolutionAction,
  LlmResult,
} from "./types";
