import Anthropic from "@anthropic-ai/sdk";
import type {
  FighterIdentity,
  FighterStats,
  LLMProvider,
  LlmResult,
  MoveCapabilityResult,
  MoveTraits,
  StatusTraits,
  TurnResolutionContext,
  TurnResolutionResult,
} from "./types";
import { generateFighterStats } from "./fighter-agent";
import { judgeMoveCapability } from "./move-agent";
import { judgeMoveTraits } from "./move-traits-agent";
import { judgeStatusTraits } from "./status-agent";
import { suggestStarterMoves } from "./starter-moves-agent";
import { resolveTurn } from "./battle-agent";

export class ClaudeLLM implements LLMProvider {
  private client: Anthropic;

  constructor() {
    this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }

  async generateFighterStats(name: string): Promise<LlmResult<FighterStats>> {
    return generateFighterStats(this.client, name);
  }

  async judgeMoveCapability(
    fighter: FighterIdentity,
    moveText: string
  ): Promise<LlmResult<MoveCapabilityResult>> {
    return judgeMoveCapability(this.client, fighter, moveText);
  }

  async suggestStarterMoves(fighter: FighterIdentity): Promise<LlmResult<string[]>> {
    return suggestStarterMoves(this.client, fighter);
  }

  async judgeMoveTraits(moveText: string): Promise<LlmResult<MoveTraits>> {
    return judgeMoveTraits(this.client, moveText);
  }

  async judgeStatusTraits(statusName: string): Promise<LlmResult<StatusTraits>> {
    return judgeStatusTraits(this.client, statusName);
  }

  async resolveTurn(context: TurnResolutionContext): Promise<LlmResult<TurnResolutionResult>> {
    return resolveTurn(this.client, context);
  }
}
