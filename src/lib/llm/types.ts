export type LlmResult<T> = { ok: true; data: T } | { ok: false; reason: string };

export type FighterStats = { hp: number; speed: number; emoji: string };

export type FighterIdentity = { name: string; hp: number; speed: number };

export type MoveCapabilityResult = {
  capability: number;
  reasoning?: string;
};

// Intrinsic properties of a move, judged with no fighter in mind and cached
// once globally in the Move table.
export type MoveTraits = {
  criticalHitRate: number;
  goofiness: number;
  reasoning?: string;
};

// What a percentage is a percentage *of*. Naming the basis rather than the
// move type is what lets one shape cover drain, recoil, self-destruct, and
// fixed-fraction moves without a special case for each.
//   capability   - the acting fighter's capability at this move
//   maxHp        - the max HP of whichever fighter the payload applies to
//   damageDealt  - the damage this move just dealt to the opponent
export type MagnitudeBasis = "capability" | "maxHp" | "damageDealt";

export type Magnitude = { percent: number; of: MagnitudeBasis };

// A status the LLM applies this turn. Only the duration is situational —
// how volatile the condition is and whether it helps or hurts its carrier are
// intrinsic to the condition itself and live in the Status table, judged once.
// Splitting them keeps the per-turn call to a single knob, so it can't express
// "short" two different ways at once.
export type StatusEffect = {
  name: string;
  duration: number;
};

export type StatusValence = "boon" | "bane";

// Intrinsic properties of a named condition, cached once in the Status table.
export type StatusTraits = {
  clearChance: number;
  valence: StatusValence;
  reasoning?: string;
};

// A status currently on a fighter, as shown to the LLM when it judges a turn.
export type ActiveStatus = { name: string; turnsRemaining: number };

// Everything one move does to one fighter. The same shape is used for the
// move's own user and for its opponent, so a single move can damage, heal,
// afflict, and cure across both sides.
export type SidePayload = {
  damage: Magnitude | null;
  heal: Magnitude | null;
  statusAdded: StatusEffect[];
  statusRemoved: string[];
};

export type TurnActionOutcome = {
  opponent: SidePayload;
  self: SidePayload;
  // Dev-only diagnostic, requested last in the tool schema so it is written
  // after the numbers and cannot steer them. Never shown to players.
  reasoning?: string;
};

export type TurnResolutionFighter = {
  name: string;
  speed: number;
  currentHp: number;
  maxHp: number;
  // Already ticked for this turn: expired and early-cleared statuses are gone
  // before the LLM ever sees this.
  statuses: ActiveStatus[];
};

export type TurnResolutionAction = {
  moveText: string;
  capability: number;
};

export type TurnResolutionSide = {
  fighter: TurnResolutionFighter;
  action: TurnResolutionAction | null;
};

// No battle transcript: a fighter's live status list carries everything the
// referee needs about what already happened, and a move that should weaken on
// re-use says so by putting a status on its own user.
export type TurnResolutionContext = {
  turnNumber: number;
  // Which side's action is considered first (higher Speed) — matters when both
  // sides act, since a fainted second actor never gets to act.
  firstMover: "A" | "B";
  sideA: TurnResolutionSide;
  sideB: TurnResolutionSide;
};

// null for a side that had no action this turn (it switched instead).
export type TurnResolutionResult = {
  sideA: TurnActionOutcome | null;
  sideB: TurnActionOutcome | null;
};

export interface LLMProvider {
  generateFighterStats(name: string): Promise<LlmResult<FighterStats>>;
  judgeMoveCapability(
    fighter: FighterIdentity,
    moveText: string
  ): Promise<LlmResult<MoveCapabilityResult>>;
  // Exactly STARTER_MOVE_COUNT move-name suggestions for a brand-new fighter,
  // pre-populated into its capability table at creation time.
  suggestStarterMoves(fighter: FighterIdentity): Promise<LlmResult<string[]>>;
  // Judged per move, not per (fighter, move) — the same move gets the same
  // traits whoever uses it.
  judgeMoveTraits(moveText: string): Promise<LlmResult<MoveTraits>>;
  // Judged per condition name, not per application — "asleep" behaves the same
  // in every battle.
  judgeStatusTraits(statusName: string): Promise<LlmResult<StatusTraits>>;
  resolveTurn(context: TurnResolutionContext): Promise<LlmResult<TurnResolutionResult>>;
}
