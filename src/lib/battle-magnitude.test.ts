import { describe, expect, it } from "vitest";
import {
  ATTACK_DAMAGE_SCALE,
  GOOFY_MAX_MULTIPLIER,
  GOOFY_MIN_MULTIPLIER,
  goofyMultiplier,
  MAXHP_REFERENCE_CAPABILITY,
  MAX_GOOFINESS,
  resolveAttackDamage,
  resolveHeal,
  resolveMagnitude,
} from "./battle-damage";
import { MAX_CAPABILITY, scaleStatusDuration } from "./battle-status";
import { parseOutcomeForTest, repairSidesForTest } from "./llm/battle-agent";

const ctx = { capability: 100, maxHp: 50, damageDealt: 40 };

describe("resolveMagnitude", () => {
  it("returns 0 for an absent magnitude", () => {
    expect(resolveMagnitude(null, ctx)).toBe(0);
  });

  it("scales an ordinary attack off capability", () => {
    expect(resolveMagnitude({ percent: 50, of: "capability" }, ctx)).toBe(50);
  });

  it("scales a self-inflicted cost off that fighter's own max HP", () => {
    // self-destruct: 100% of own maxHp kills whatever the fighter's stats are.
    expect(resolveMagnitude({ percent: 100, of: "maxHp" }, ctx)).toBe(50);
  });

  it("scales drain and recoil off the damage just dealt", () => {
    expect(resolveMagnitude({ percent: 100, of: "damageDealt" }, ctx)).toBe(40);
    expect(resolveMagnitude({ percent: 33, of: "damageDealt" }, ctx)).toBe(13);
  });

  it("never returns a negative amount", () => {
    expect(resolveMagnitude({ percent: 0, of: "capability" }, ctx)).toBe(0);
    expect(resolveMagnitude({ percent: 50, of: "damageDealt" }, { ...ctx, damageDealt: 0 })).toBe(0);
  });
});

describe("resolveAttackDamage", () => {
  it("scales a capability-based hit down for battle pacing", () => {
    // 100% of capability 100 = 100 raw, scaled by ATTACK_DAMAGE_SCALE.
    expect(resolveAttackDamage({ percent: 100, of: "capability" }, ctx, "opponent")).toBe(
      Math.round(100 * ATTACK_DAMAGE_SCALE)
    );
  });

  it("leaves a maxHp-based cost alone — capability never changes what a move costs", () => {
    // A self-destruct must still cost the caster its whole health bar, at any skill.
    expect(resolveAttackDamage({ percent: 100, of: "maxHp" }, ctx, "self")).toBe(50);
    expect(resolveAttackDamage({ percent: 100, of: "maxHp" }, { ...ctx, capability: 0 }, "self")).toBe(50);
  });

  it("scales a maxHp-based hit on the opponent by skill, around the reference capability", () => {
    const hit = (capability: number) =>
      resolveAttackDamage({ percent: 50, of: "maxHp" }, { capability, maxHp: 80, damageDealt: 0 }, "opponent");
    expect(hit(MAXHP_REFERENCE_CAPABILITY)).toBe(40);
    expect(hit(MAX_CAPABILITY)).toBe(Math.round((40 * MAX_CAPABILITY) / MAXHP_REFERENCE_CAPABILITY));
    expect(hit(0)).toBe(0);
  });

  it("leaves a damageDealt-based amount alone — it derives from a scaled number", () => {
    expect(resolveAttackDamage({ percent: 100, of: "damageDealt" }, ctx, "self")).toBe(40);
  });
});

describe("resolveHeal", () => {
  const heal = (capability: number) =>
    resolveHeal({ percent: 40, of: "maxHp" }, { capability, maxHp: 100, damageDealt: 0 });

  it("heals the referee's percentage in full at the reference capability", () => {
    expect(heal(MAXHP_REFERENCE_CAPABILITY)).toBe(40);
  });

  it("scales a maxHp heal linearly with capability, above the reference too", () => {
    expect(heal(MAXHP_REFERENCE_CAPABILITY / 2)).toBe(20);
    expect(heal(MAX_CAPABILITY)).toBe(Math.round((40 * MAX_CAPABILITY) / MAXHP_REFERENCE_CAPABILITY));
    expect(heal(MAX_CAPABILITY)).toBeGreaterThan(40);
  });

  it("heals nothing for a fighter with no command of the move", () => {
    expect(heal(0)).toBe(0);
    expect(heal(1)).toBe(0);
  });

  it("leaves a drain heal alone — it already scales through the damage dealt", () => {
    expect(resolveHeal({ percent: 50, of: "damageDealt" }, { capability: 0, maxHp: 100, damageDealt: 30 })).toBe(15);
  });
});

describe("scaleStatusDuration", () => {
  // Capability gates what a move ACHIEVES and never what it COSTS. Whether a
  // condition is an achievement or a cost depends on its valence *and* on who
  // it lands on — valence alone gets the opponent case exactly backwards.

  describe("inflicted on the opponent — always an achievement", () => {
    it("lasts its full length when the move is performed superbly", () => {
      expect(scaleStatusDuration(3, MAX_CAPABILITY, "bane", "opponent")).toBe(3);
    });

    it("is shortened by a middling fighter", () => {
      expect(scaleStatusDuration(3, 92, "bane", "opponent")).toBe(2);
    });

    it("does not land at all from a fighter with no command of the move", () => {
      // The regression this guards: a jaguar cannot make a soporific cloud, so
      // its "sleep powder" must put nobody to sleep. Scaling banes inversely
      // regardless of target gave it the LONGEST sleep of anyone.
      expect(scaleStatusDuration(3, 8, "bane", "opponent")).toBe(0);
      expect(scaleStatusDuration(3, 0, "bane", "opponent")).toBe(0);
    });

    it("never grows as capability falls", () => {
      const durations = [0, 8, 40, 92, 127].map((cap) =>
        scaleStatusDuration(3, cap, "bane", "opponent")
      );
      expect(durations).toEqual([...durations].sort((a, b) => a - b));
    });
  });

  describe("granted to its own user — a boon is an achievement", () => {
    it("lasts its full length when performed superbly", () => {
      expect(scaleStatusDuration(3, MAX_CAPABILITY, "boon", "self")).toBe(3);
    });

    it("is dropped entirely for a fighter with no command of the move", () => {
      expect(scaleStatusDuration(3, 8, "boon", "self")).toBe(0);
    });
  });

  describe("brought down on its own user — a bane is a cost", () => {
    it("is paid in full even when the move is performed perfectly", () => {
      expect(scaleStatusDuration(2, MAX_CAPABILITY, "bane", "self")).toBe(2);
    });

    it("costs more when the fighter botches the move", () => {
      // Fumbling your own "rest" leaves you asleep longer.
      expect(scaleStatusDuration(2, 0, "bane", "self")).toBe(4);
      expect(scaleStatusDuration(2, 64, "bane", "self")).toBe(3);
    });

    it("can never be scaled away entirely", () => {
      expect(scaleStatusDuration(1, MAX_CAPABILITY, "bane", "self")).toBeGreaterThanOrEqual(1);
    });
  });
});

describe("goofyMultiplier", () => {
  it("is inert in a normal battle, whatever the move", () => {
    expect(goofyMultiplier(0, false)).toBe(1);
    expect(goofyMultiplier(MAX_GOOFINESS, false)).toBe(1);
  });

  it("penalises a completely serious move in goofy mode", () => {
    expect(goofyMultiplier(0, true)).toBeCloseTo(GOOFY_MIN_MULTIPLIER);
  });

  it("rewards absurdity up to the ceiling", () => {
    expect(goofyMultiplier(MAX_GOOFINESS, true)).toBeCloseTo(GOOFY_MAX_MULTIPLIER);
  });

  it("is centred: a middling move is left roughly alone", () => {
    expect(goofyMultiplier(MAX_GOOFINESS / 2, true)).toBeCloseTo(1);
  });

  it("clamps a goofiness outside the scale", () => {
    expect(goofyMultiplier(-10, true)).toBeCloseTo(GOOFY_MIN_MULTIPLIER);
    expect(goofyMultiplier(999, true)).toBeCloseTo(GOOFY_MAX_MULTIPLIER);
  });
});

describe("a fighter never heals its opponent", () => {
  it("redirects a heal aimed at the opponent onto the caster", () => {
    // The field isn't offered on the opponent payload, but a move named as a
    // gift ("Garden's Blessing") can still tempt the model into bestowing it
    // on the only other fighter named. It belongs to the caster.
    const parsed = parseOutcomeForTest({
      opponent: { heal: { percent: 40, of: "maxHp" } },
      self: {},
    });
    expect(parsed?.opponent).not.toHaveProperty("heal");
    expect(parsed?.self.heal).toEqual({ percent: 40, of: "maxHp" });
  });

  it("keeps the caster's own heal when both are somehow present", () => {
    const parsed = parseOutcomeForTest({
      opponent: { heal: { percent: 40, of: "maxHp" } },
      self: { heal: { percent: 25, of: "maxHp" } },
    });
    expect(parsed?.opponent).not.toHaveProperty("heal");
    expect(parsed?.self.heal).toEqual({ percent: 25, of: "maxHp" });
  });

  it("leaves damage to the opponent untouched", () => {
    const parsed = parseOutcomeForTest({
      opponent: { damage: { percent: 60, of: "capability" } },
      self: {},
    });
    expect(parsed?.opponent.damage).toEqual({ percent: 60, of: "capability" });
    expect(parsed?.self.heal).toBeNull();
  });
});

describe("payloads sent as JSON text", () => {
  // Haiku 5.5 sometimes sends a side's whole outcome, or a part of it, as a
  // JSON string. Before this was read back, the move played as "no effect".
  it("reads a whole side sent as a string, exactly as if it were structure", () => {
    const outcome = {
      opponent: { damage: { percent: 60, of: "capability" }, statusAdded: [{ name: "dazed", duration: 2 }] },
      self: { heal: { percent: 50, of: "damageDealt" }, statusAdded: [] },
      reasoning: "drain",
    };
    expect(parseOutcomeForTest(JSON.stringify(outcome))).toEqual(parseOutcomeForTest(outcome));
    expect(parseOutcomeForTest(JSON.stringify(outcome))?.opponent.damage).toEqual({ percent: 60, of: "capability" });
  });

  it("reads nested parts sent as strings", () => {
    const parsed = parseOutcomeForTest({
      opponent: JSON.stringify({ damage: { percent: 30, of: "capability" } }),
      self: { statusAdded: JSON.stringify([{ name: "fatigued", duration: 3 }]) },
    });
    expect(parsed?.opponent.damage).toEqual({ percent: 30, of: "capability" });
    expect(parsed?.self.statusAdded).toEqual([{ name: "fatigued", duration: 3 }]);
  });

  it("still rejects text that is not a payload", () => {
    expect(parseOutcomeForTest("it bites")).toBeNull();
    expect(parseOutcomeForTest("{not json")).toBeNull();
  });
});

describe("an answer that spilled into one side's string", () => {
  // Captured from Haiku 5.5 replaying a production turn: side B opened as a
  // string and the rest of the answer, side A included, landed inside it.
  const spilled =
    '{"opponent": {"damage": {"percent": 70, "of": "capability"}, "statusAdded": []}, "self": {"heal": {"percent": 70, "of": "damageDealt"}, "statusAdded": []}, "reasoning": "drain"}, ' +
    '"sideA": {"opponent": {"damage": {"percent": 45, "of": "capability"}, "statusAdded": []}, "self": {"statusAdded": [{"name": "fatigued", "duration": 3}]}, "reasoning": "ram"}}';

  it("recovers both sides", () => {
    const repaired = repairSidesForTest({ sideB: spilled });
    expect(parseOutcomeForTest(repaired.sideB)?.opponent.damage).toEqual({ percent: 70, of: "capability" });
    expect(parseOutcomeForTest(repaired.sideB)?.self.heal).toEqual({ percent: 70, of: "damageDealt" });
    expect(parseOutcomeForTest(repaired.sideA)?.opponent.damage).toEqual({ percent: 45, of: "capability" });
    expect(parseOutcomeForTest(repaired.sideA)?.self.statusAdded).toEqual([{ name: "fatigued", duration: 3 }]);
  });

  it("never overwrites a side that arrived properly", () => {
    const own = { opponent: { damage: { percent: 10, of: "capability" } }, self: {} };
    const repaired = repairSidesForTest({ sideA: own, sideB: spilled });
    expect(repaired.sideA).toBe(own);
  });

  it("leaves well-formed answers and junk text alone", () => {
    const fine = { sideA: { opponent: {}, self: {} }, sideB: { opponent: {}, self: {} } };
    expect(repairSidesForTest(fine)).toEqual(fine);
    expect(repairSidesForTest({ sideA: "it bites" })).toEqual({ sideA: "it bites" });
  });
});
