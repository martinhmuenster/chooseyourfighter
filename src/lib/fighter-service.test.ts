import { describe, expect, it, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "./db";
import { getOrCreateFighter, normalizeFighterName } from "./fighter-service";
import { STARTER_MOVE_COUNT } from "./constants";
import { MockLLM } from "./llm/mock";

describe("fighter-service", () => {
  const testName = `test-jaguar-${Date.now()}`;

  async function cleanup() {
    const normalizedName = normalizeFighterName(testName);
    await prisma.fighterMove.deleteMany({ where: { fighter: { normalizedName } } });
    await prisma.fighter.deleteMany({ where: { normalizedName } });
  }

  beforeEach(cleanup);
  afterAll(cleanup);

  it("calls the LLM on first lookup and persists the result", async () => {
    const result = await getOrCreateFighter(testName);
    expect(result.found).toBe(true);
    if (!result.found) return;
    expect(result.source).toBe("llm");
    expect(result.fighter.hp).toBeGreaterThanOrEqual(5);
    expect(result.fighter.hp).toBeLessThanOrEqual(127);
    expect(result.fighter.speed).toBeGreaterThanOrEqual(0);
    expect(result.fighter.speed).toBeLessThanOrEqual(127);
    expect(result.fighter.emoji.length).toBeGreaterThan(0);
  });

  it("seeds STARTER_MOVE_COUNT starter moves into the capability table on creation", async () => {
    const result = await getOrCreateFighter(testName);
    expect(result.found).toBe(true);
    if (!result.found) return;

    const moves = await prisma.fighterMove.findMany({
      where: { fighterId: result.fighter.id },
      include: { move: true },
    });
    expect(moves).toHaveLength(STARTER_MOVE_COUNT);
    for (const move of moves) {
      expect(move.capability).toBeGreaterThanOrEqual(0);
      expect(move.move.criticalHitRate).toBeGreaterThanOrEqual(0);
    }
  });

  it("hits the cache on a repeat lookup without calling the LLM again", async () => {
    const spy = vi.spyOn(MockLLM.prototype, "generateFighterProfile");

    const first = await getOrCreateFighter(testName);
    expect(first.found && first.source).toBe("llm");
    expect(spy).toHaveBeenCalledTimes(1);

    const second = await getOrCreateFighter(testName.toUpperCase());
    expect(second.found && second.source).toBe("cache");
    expect(spy).toHaveBeenCalledTimes(1);

    if (first.found && second.found) {
      expect(second.fighter.id).toBe(first.fighter.id);
    }

    spy.mockRestore();
  });

  it("normalizes casing and whitespace to the same fighter", async () => {
    expect(normalizeFighterName("  Jaguar  ")).toBe("jaguar");
    expect(normalizeFighterName("Grizzly   Bear")).toBe("grizzly bear");
  });
});
