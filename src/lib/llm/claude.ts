import Anthropic from "@anthropic-ai/sdk";
import type {
  FighterIdentity,
  FighterProfile,
  LLMProvider,
  LlmResult,
  MoveCapabilityResult,
  MoveTraits,
  StatusTraits,
  TurnResolutionContext,
  TurnResolutionResult,
} from "./types";
import { generateFighterProfile } from "./fighter-agent";
import { judgeMoveCapability } from "./move-agent";
import { judgeMoveTraits } from "./move-traits-agent";
import { judgeStatusTraits } from "./status-agent";
import { resolveTurn } from "./battle-agent";

export class ClaudeLLM implements LLMProvider {
  private client: Anthropic;

  constructor() {
    this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }

  generateFighterProfile(name: string): Promise<LlmResult<FighterProfile>> {
    return generateFighterProfile(this.client, name);
  }

  judgeMoveCapability(fighter: FighterIdentity, moveText: string): Promise<LlmResult<MoveCapabilityResult>> {
    return judgeMoveCapability(this.client, fighter, moveText);
  }

  judgeMoveTraits(moveText: string): Promise<LlmResult<MoveTraits>> {
    return judgeMoveTraits(this.client, moveText);
  }

  judgeStatusTraits(statusName: string): Promise<LlmResult<StatusTraits>> {
    return judgeStatusTraits(this.client, statusName);
  }

  resolveTurn(context: TurnResolutionContext): Promise<LlmResult<TurnResolutionResult>> {
    return resolveTurn(this.client, context);
  }
}
