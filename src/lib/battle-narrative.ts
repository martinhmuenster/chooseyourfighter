// The LLM reports structured effects only; the prose players read is composed
// here from what actually landed. That keeps the log honest — it can only
// describe changes the engine really applied — and costs no output tokens.

export type NarrativeInput = {
  actorName: string;
  targetName: string;
  moveText: string;
  actionOccurred: boolean;
  isCrit: boolean;
  opponentDamage: number;
  opponentHeal: number;
  selfDamage: number;
  selfHeal: number;
  statusAppliedToOpponent: string[];
  statusAppliedToSelf: string[];
  statusRemovedFromOpponent: string[];
  statusRemovedFromSelf: string[];
  opponentFainted: boolean;
  selfFainted: boolean;
};

function list(names: string[]): string {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

// A move's outcome as an ordered list of beats rather than one sentence, so
// the client can play a turn back in the order it actually resolved. The DB
// log stores these joined; the UI reveals them one at a time.
export type MoveBeat = { kind: TurnEventKind; text: string };

export type TurnEventKind =
  | "switch"
  | "status_cleared"
  | "move"
  | "damage"
  | "heal"
  | "status_applied"
  | "status_removed"
  | "no_effect"
  | "faint"
  | "cancelled"
  | "status_expired"
  | "battle_end";

export function composeMoveBeats(input: NarrativeInput): MoveBeat[] {
  if (!input.actionOccurred) {
    return [
      { kind: "cancelled", text: `${input.actorName} had already fainted and couldn't act.` },
    ];
  }

  const beats: MoveBeat[] = [
    { kind: "move", text: `${input.actorName} used "${input.moveText}"!` },
  ];
  const push = (kind: TurnEventKind, text: string) => beats.push({ kind, text });

  if (input.isCrit) push("damage", "Critical hit!");
  if (input.opponentDamage > 0) push("damage", `${input.targetName} took ${input.opponentDamage} damage.`);
  if (input.opponentHeal > 0) push("heal", `${input.targetName} recovered ${input.opponentHeal} HP.`);
  if (input.statusRemovedFromOpponent.length)
    push("status_removed", `${input.targetName} is no longer ${list(input.statusRemovedFromOpponent)}.`);
  if (input.statusAppliedToOpponent.length)
    push("status_applied", `${input.targetName} is now ${list(input.statusAppliedToOpponent)}.`);
  if (input.selfDamage > 0) push("damage", `${input.actorName} took ${input.selfDamage} recoil damage.`);
  if (input.selfHeal > 0) push("heal", `${input.actorName} recovered ${input.selfHeal} HP.`);
  if (input.statusRemovedFromSelf.length)
    push("status_removed", `${input.actorName} is no longer ${list(input.statusRemovedFromSelf)}.`);
  if (input.statusAppliedToSelf.length)
    push("status_applied", `${input.actorName} is now ${list(input.statusAppliedToSelf)}.`);

  // Only the opening beat means the move changed nothing at all.
  if (beats.length === 1) push("no_effect", `It had no effect on ${input.targetName}.`);

  if (input.opponentFainted) push("faint", `${input.targetName} fainted!`);
  if (input.selfFainted) push("faint", `${input.actorName} fainted!`);

  return beats;
}

export function composeMoveNarrative(input: NarrativeInput): string {
  return composeMoveBeats(input)
    .map((b) => b.text)
    .join(" ");
}
