import type { StatusEffectSpec } from "../status-effects";

export type LlmResult<T> = { ok: true; data: T } | { ok: false; reason: string };

// Everything the model decides about a brand-new fighter in one call: its two
// baseline stats, an emoji, and a starting moveset. One call rather than two
// because both answers come from the same reading of the name.
export type FighterProfile = {
  hp: number;
  speed: number;
  emoji: string;
  starterMoves: string[];
};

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
// how volatile the condition is, whether it helps or hurts its carrier, and
// what it does mechanically are intrinsic to the condition itself and live in
// the Status table, judged once.
export type StatusEffect = {
  name: string;
  duration: number;
};

export type StatusValence = "boon" | "bane";

// How a condition ends. "timed": it runs the referee's duration and then
// expires, never early. "lingering": no timer; it stays until cured, until
// its per-turn clear roll hits, or until its carrier leaves the field.
export type StatusPersistence = "timed" | "lingering";

// Intrinsic properties of a named condition, cached once in the Status table.
export type StatusTraits = {
  persistence: StatusPersistence;
  // Only meaningful for a lingering condition; 0 for a timed one.
  clearChance: number;
  valence: StatusValence;
  effects: StatusEffectSpec[];
  reasoning?: string;
};

// A status currently on a fighter, as shown to the LLM when it judges a turn.
// The effects ride along so the referee can be told what the engine already
// applies and leave those numbers alone.
// `turnsRemaining` is null for a lingering condition, which has no timer.
// `valence` and `clearChance` ride along for the player's condition card
// (HpBox); the referee prompt renders conditions field by field and never
// shows them.
export type ActiveStatus = {
  name: string;
  turnsRemaining: number | null;
  effects: StatusEffectSpec[];
  valence: StatusValence;
  // Percent chance per turn that a lingering condition wears off; 0 for timed.
  clearChance: number;
};

// What one move does to the fighter it is used against. There is no heal:
// a fighter never restores its enemy's HP, and leaving the field out of the
// type makes that unrepresentable rather than merely discouraged.
export type OpponentPayload = {
  damage: Magnitude | null;
  statusAdded: StatusEffect[];
  statusRemoved: string[];
};

// What one move does to its own user.
export type SelfPayload = OpponentPayload & { heal: Magnitude | null };

// A field-wide condition a move creates ("raining", "dark") or ends. Shared by
// both sides and, like a status, active from the next turn. `duration` 0 is
// the referee saying "clear the field".
export type EnvironmentChange = { name: string; duration: number };

export type TurnActionOutcome = {
  opponent: OpponentPayload;
  self: SelfPayload;
  environment?: EnvironmentChange | null;
  // Dev-only diagnostic, requested last in the tool schema so it is written
  // after the numbers and cannot steer them. Never shown to players.
  reasoning?: string;
};

// The referee sees a fighter's name and its live conditions, nothing else.
// Speed only matters for turn order, which is passed as firstMover; HP is
// withheld because the referee must never scale a hit to remaining health.
export type TurnResolutionFighter = {
  name: string;
  // Already ticked for this turn: expired and early-cleared statuses are gone
  // before the LLM ever sees this.
  statuses: ActiveStatus[];
};

export type TurnResolutionAction = {
  moveText: string;
  // Engine-internal: never shown to the referee (see battle-agent.ts).
  capability: number;
};

export type TurnResolutionSide = {
  fighter: TurnResolutionFighter;
  action: TurnResolutionAction | null;
};

export type ActiveEnvironment = { name: string; turnsRemaining: number };

// No battle transcript: a fighter's live status list carries everything the
// referee needs about what already happened, and a move that should weaken on
// re-use says so by putting a status on its own user.
export type TurnResolutionContext = {
  turnNumber: number;
  // The field-wide condition in force this turn, if any.
  environment: ActiveEnvironment | null;
  // Which side's action is considered first (higher Speed) — matters when both
  // sides act, since a fainted second actor never gets to act.
  firstMover: "A" | "B";
  sideA: TurnResolutionSide;
  sideB: TurnResolutionSide;
};

// null for a side that had no action this turn (it switched, or could not act).
export type TurnResolutionResult = {
  sideA: TurnActionOutcome | null;
  sideB: TurnActionOutcome | null;
};

export interface LLMProvider {
  generateFighterProfile(name: string): Promise<LlmResult<FighterProfile>>;
  judgeMoveCapability(
    fighter: FighterIdentity,
    moveText: string
  ): Promise<LlmResult<MoveCapabilityResult>>;
  // Judged per move, not per (fighter, move) — the same move gets the same
  // traits whoever uses it.
  judgeMoveTraits(moveText: string): Promise<LlmResult<MoveTraits>>;
  // Judged per condition name, not per application — "asleep" behaves the same
  // in every battle.
  judgeStatusTraits(statusName: string): Promise<LlmResult<StatusTraits>>;
  resolveTurn(context: TurnResolutionContext): Promise<LlmResult<TurnResolutionResult>>;
}
