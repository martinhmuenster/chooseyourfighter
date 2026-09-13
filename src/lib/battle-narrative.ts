// The LLM reports structured effects only; the prose players read is composed
// here from what actually landed. That keeps the log honest — it can only
// describe changes the engine really applied — and costs no output tokens.
//
// Every line is written from nobody's point of view ("Martin sent out
// Jaguar!", never "You sent out Jaguar!") because the same text is shown to
// both players and to spectators.

export type NarrativeInput = {
  actorName: string;
  targetName: string;
  moveText: string;
  actionOccurred: boolean;
  // The fighter tried the move but has so little command of it that
  // capability scaled everything it would have achieved to nothing. The move
  // then does nothing at all — no damage, no conditions, and no cost either.
  fizzled?: boolean;
  // The target's condition that blocked the attack outright (immunity), or
  // null. A blocked attack does no damage and leaves nothing on the target.
  blockedBy: string | null;
  isCrit: boolean;
  opponentDamage: number;
  selfDamage: number;
  selfHeal: number;
  statusAppliedToOpponent: string[];
  statusAppliedToSelf: string[];
  statusRemovedFromOpponent: string[];
  statusRemovedFromSelf: string[];
  opponentFainted: boolean;
  selfFainted: boolean;
  // A field-wide condition this move set ("raining"), or the name of the one
  // it cleared. Counts as the move doing something.
  environmentSet: string | null;
  environmentCleared: string | null;
};

export function list(names: string[]): string {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

export type TurnEventKind =
  | "switch"
  | "status_cleared"
  | "skipped"
  | "move"
  | "blocked"
  | "damage"
  | "heal"
  | "status_applied"
  | "status_removed"
  | "no_effect"
  | "fizzled"
  | "faint"
  | "cancelled"
  | "status_damage"
  | "status_heal"
  | "status_expired"
  | "environment"
  | "environment_expired"
  | "battle_end";

// A move's outcome as an ordered list of beats rather than one sentence, so
// the client can play a turn back in the order it actually resolved. `affects`
// says which fighter the beat happened *to*, which is what the UI animates.
export type MoveBeat = { kind: TurnEventKind; text: string; affects: "self" | "opponent" | null };

export function composeMoveBeats(input: NarrativeInput): MoveBeat[] {
  if (!input.actionOccurred) {
    return [{ kind: "cancelled", text: `${input.actorName} had already fainted and couldn't act.`, affects: "self" }];
  }

  const beats: MoveBeat[] = [{ kind: "move", text: `${input.actorName} used ${input.moveText}!`, affects: "self" }];
  const push = (kind: TurnEventKind, text: string, affects: MoveBeat["affects"]) =>
    beats.push({ kind, text, affects });

  if (input.fizzled) {
    push("fizzled", `But ${input.actorName} couldn't pull it off!`, "self");
    return beats;
  }

  if (input.blockedBy) push("blocked", `${input.targetName} is ${input.blockedBy} and the attack was blocked!`, "opponent");
  if (input.isCrit) push("damage", "A critical hit!", "opponent");
  if (input.opponentDamage > 0) push("damage", `${input.targetName} took ${input.opponentDamage} damage.`, "opponent");
  if (input.statusRemovedFromOpponent.length)
    push("status_removed", `${input.targetName} is no longer ${list(input.statusRemovedFromOpponent)}.`, "opponent");
  if (input.statusAppliedToOpponent.length)
    push("status_applied", `${input.targetName} is now ${list(input.statusAppliedToOpponent)}.`, "opponent");
  if (input.selfDamage > 0) push("damage", `${input.actorName} took ${input.selfDamage} recoil damage.`, "self");
  if (input.selfHeal > 0) push("heal", `${input.actorName} recovered ${input.selfHeal} HP.`, "self");
  if (input.statusRemovedFromSelf.length)
    push("status_removed", `${input.actorName} is no longer ${list(input.statusRemovedFromSelf)}.`, "self");
  if (input.statusAppliedToSelf.length)
    push("status_applied", `${input.actorName} is now ${list(input.statusAppliedToSelf)}.`, "self");
  if (input.environmentCleared) push("environment_expired", `It is no longer ${input.environmentCleared}.`, null);
  if (input.environmentSet) push("environment", `It is now ${input.environmentSet}!`, null);

  // Only the opening beat means the move changed nothing at all.
  if (beats.length === 1) push("no_effect", `It had no effect on ${input.targetName}.`, "opponent");

  if (input.opponentFainted) push("faint", `${input.targetName} fainted!`, "opponent");
  if (input.selfFainted) push("faint", `${input.actorName} fainted!`, "self");

  return beats;
}

export function composeMoveNarrative(input: NarrativeInput): string {
  return composeMoveBeats(input)
    .map((b) => b.text)
    .join(" ");
}
