import { describe, expect, it } from "vitest";
import { composeMoveBeats, composeMoveNarrative, type NarrativeInput } from "./battle-narrative";

function input(overrides: Partial<NarrativeInput> = {}): NarrativeInput {
  // (fizzled is optional and defaults to false)
  return {
    actorName: "Jaguar",
    targetName: "Hiker",
    moveText: "bite",
    actionOccurred: true,
    blockedBy: null,
    isCrit: false,
    opponentDamage: 0,
    selfDamage: 0,
    selfHeal: 0,
    statusAppliedToOpponent: [],
    statusAppliedToSelf: [],
    statusRemovedFromOpponent: [],
    statusRemovedFromSelf: [],
    opponentFainted: false,
    selfFainted: false,
    environmentSet: null,
    environmentCleared: null,
    ...overrides,
  };
}

describe("composeMoveNarrative", () => {
  it("narrates a blocked attack and leaves the target untouched", () => {
    expect(
      composeMoveNarrative(input({ blockedBy: "immune", statusAppliedToSelf: ["winded"] }))
    ).toBe("Jaguar used bite! Hiker is immune and the attack was blocked! Jaguar is now winded.");
  });

  it("reports damage and a crit", () => {
    expect(composeMoveNarrative(input({ opponentDamage: 42, isCrit: true }))).toBe(
      "Jaguar used bite! A critical hit! Hiker took 42 damage."
    );
  });

  it("describes a status move that deals no damage as landing, not failing", () => {
    const text = composeMoveNarrative(
      input({ moveText: "sleep powder", statusAppliedToOpponent: ["asleep"] })
    );
    expect(text).toBe('Jaguar used sleep powder! Hiker is now asleep.');
    expect(text).not.toContain("no effect");
  });

  it("falls back to a no-effect line only when nothing at all landed", () => {
    expect(composeMoveNarrative(input({ moveText: "poop" }))).toBe(
      'Jaguar used poop! It had no effect on Hiker.'
    );
  });

  it("reports self-inflicted cost and recovery", () => {
    expect(
      composeMoveNarrative(
        input({ moveText: "rest", selfHeal: 55, statusAppliedToSelf: ["asleep"] })
      )
    ).toBe('Jaguar used rest! Jaguar recovered 55 HP. Jaguar is now asleep.');

    expect(
      composeMoveNarrative(
        input({ moveText: "self-destruct", opponentDamage: 90, selfDamage: 55, selfFainted: true })
      )
    ).toBe(
      'Jaguar used self-destruct! Hiker took 90 damage. Jaguar took 55 recoil damage. Jaguar fainted!'
    );
  });

  it("joins multiple status names readably", () => {
    expect(
      composeMoveNarrative(input({ statusAppliedToOpponent: ["asleep", "burning"] }))
    ).toContain("Hiker is now asleep and burning.");
  });

  it("treats setting the field as the move doing something", () => {
    expect(composeMoveNarrative(input({ moveText: "rain dance", environmentSet: "raining" }))).toBe(
      "Jaguar used rain dance! It is now raining!"
    );
  });

  it("says nothing else when the fighter never got to act", () => {
    expect(composeMoveNarrative(input({ actionOccurred: false, opponentDamage: 99 }))).toBe(
      "Jaguar had already fainted and couldn't act."
    );
  });

  it("a fizzled move is just the attempt and the failure, nothing else", () => {
    const beats = composeMoveBeats(input({ fizzled: true, opponentDamage: 30, statusAppliedToSelf: ["fatigued"] }));
    expect(beats.map((b) => b.kind)).toEqual(["move", "fizzled"]);
    expect(beats[1].text).toBe("But Jaguar couldn't pull it off!");
  });
});
