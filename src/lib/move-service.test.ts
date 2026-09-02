import { describe, expect, it, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "./db";
import { normalizeFighterName } from "./fighter-service";
import {
  DEFAULT_GENERIC_MOVES,
  getOrCreateMoveCapability,
  getPresetMoves,
  normalizeMoveText,
} from "./move-service";
import { MockLLM } from "./llm/mock";

describe("move-service", () => {
  const fighterName = `test-donut-${Date.now()}`;
  let fighterId: number;

  beforeEach(async () => {
    const normalizedName = normalizeFighterName(fighterName);
    await prisma.fighterMove.deleteMany({ where: { fighter: { normalizedName } } });
    await prisma.fighter.deleteMany({ where: { normalizedName } });
    const fighter = await prisma.fighter.create({
      data: { name: fighterName, normalizedName, hp: 40, speed: 40, emoji: "🍩" },
    });
    fighterId = fighter.id;
  });

  afterAll(async () => {
    const normalizedName = normalizeFighterName(fighterName);
    await prisma.fighterMove.deleteMany({ where: { fighter: { normalizedName } } });
    await prisma.fighter.deleteMany({ where: { normalizedName } });
  });

  it("calls the LLM on first use of a move and persists the capability", async () => {
    const result = await getOrCreateMoveCapability(fighterId, "bite");
    expect(result.found).toBe(true);
    if (!result.found) return;
    expect(result.source).toBe("llm");
    expect(result.capability.capability).toBeGreaterThanOrEqual(0);
    expect(result.capability.capability).toBeLessThanOrEqual(127);
    // Crit rate and goofiness live on the shared Move row, not the per-fighter one.
    expect(result.capability.move.criticalHitRate).toBeGreaterThanOrEqual(0);
    expect(result.capability.move.criticalHitRate).toBeLessThanOrEqual(100);
    expect(result.capability.move.goofiness).toBeGreaterThanOrEqual(0);
    expect(result.capability.move.goofiness).toBeLessThanOrEqual(127);
  });

  it("hits the cache on repeat use of the same move without calling the LLM again", async () => {
    const spy = vi.spyOn(MockLLM.prototype, "judgeMoveCapability");

    const first = await getOrCreateMoveCapability(fighterId, "bite");
    expect(first.found && first.source).toBe("llm");
    expect(spy).toHaveBeenCalledTimes(1);

    const second = await getOrCreateMoveCapability(fighterId, "  Bite  ");
    expect(second.found && second.source).toBe("cache");
    expect(spy).toHaveBeenCalledTimes(1);

    if (first.found && second.found) {
      expect(second.capability.id).toBe(first.capability.id);
      expect(second.capability.capability).toBe(first.capability.capability);
    }

    spy.mockRestore();
  });

  it("returns generic default presets when a fighter has no move history", async () => {
    const presets = await getPresetMoves(fighterId);
    expect(presets).toEqual(DEFAULT_GENERIC_MOVES);
  });

  it("returns a random sample of the fighter's own discovered moves, no duplicates", async () => {
    const known = ["entice", "inner void", "sugar rush", "glaze"];
    for (const move of known) await getOrCreateMoveCapability(fighterId, move);

    const presets = await getPresetMoves(fighterId, 2);
    expect(presets).toHaveLength(2);
    expect(new Set(presets).size).toBe(2);
    for (const move of presets) expect(known).toContain(move);
  });

  it("normalizes move text casing and whitespace to the same cache key", () => {
    expect(normalizeMoveText("  Bite  ")).toBe("bite");
    expect(normalizeMoveText("Inner   Void")).toBe("inner void");
  });

  it("judges a move's traits once globally and shares them across fighters", async () => {
    const other = await prisma.fighter.create({
      data: {
        name: `${fighterName}-other`,
        normalizedName: normalizeFighterName(`${fighterName}-other`),
        hp: 40,
        speed: 40,
        emoji: "🧪",
      },
    });
    // Move rows are global and outlive a fighter, so the name has to be unique
    // per run or a previous run's cached row makes the traits call a no-op.
    const moveText = `shared move ${Date.now()}`;
    const traitsSpy = vi.spyOn(MockLLM.prototype, "judgeMoveTraits");

    const first = await getOrCreateMoveCapability(fighterId, moveText);
    const second = await getOrCreateMoveCapability(other.id, moveText);

    // Two fighters, two capability judgments, but only one traits call.
    expect(traitsSpy).toHaveBeenCalledTimes(1);
    if (first.found && second.found) {
      expect(second.capability.moveId).toBe(first.capability.moveId);
      expect(second.capability.move.criticalHitRate).toBe(first.capability.move.criticalHitRate);
      expect(second.capability.move.goofiness).toBe(first.capability.move.goofiness);
    }

    traitsSpy.mockRestore();
    await prisma.fighterMove.deleteMany({
      where: { fighterId: { in: [fighterId, other.id] }, move: { text: moveText } },
    });
    await prisma.fighterMove.deleteMany({ where: { fighterId: other.id } });
    await prisma.fighter.delete({ where: { id: other.id } });
    await prisma.move.deleteMany({ where: { text: moveText } });
  });
});
