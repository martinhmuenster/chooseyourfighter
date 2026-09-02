import { afterAll, describe, expect, it, vi } from "vitest";
import type { Fighter } from "@prisma/client";
import { prisma } from "./db";
import {
  BattleEngineError,
  applyDamageVariance,
  computeTurnOrder,
  resolveAttackDamage,
  createBattle,
  getBattleState,
  submitTurnAction,
} from "./battle-engine";
import { MAX_CAPABILITY } from "./battle-status";
import { TEAM_SIZE } from "./constants";
import { MockLLM } from "./llm/mock";
import type { LlmResult, TurnActionOutcome, TurnResolutionResult } from "./llm/types";

const RUN_ID = Date.now();
const createdFighterIds: number[] = [];

// Consumes rng() calls in a fixed repeating pattern so a test can force an
// exact, hand-verifiable draw from applyDamageVariance's Box-Muller sampling
// (3 rng() calls per side: u1, u2, crit-roll — a 3-element cycle realigns
// identically for both sides of a turn).
function cyclingRng(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

// Builds a resolve_turn outcome in the structured shape the referee now
// returns. `of: "maxHp"` keeps a test's damage independent of whatever
// capability the mock happens to hash out for the move.
function attack(
  percent: number,
  of: "capability" | "maxHp" = "capability",
  extra: Partial<TurnActionOutcome> = {}
): TurnActionOutcome {
  return {
    opponent: { damage: { percent, of }, heal: null, statusAdded: [], statusRemoved: [] },
    self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
    ...extra,
  };
}

// 200% of the target's own max HP survives the variance floor (0.6x) and is
// still lethal, whatever the fighter's stats are.
const LETHAL = () => attack(200, "maxHp");

// Crit rate and goofiness are properties of the move now, so pinning a test's
// damage means pinning both calls: capability per (fighter, move) and traits
// per move.
function mockMoveStats(capability: number, criticalHitRate = 0, goofiness = 0) {
  const capSpy = vi
    .spyOn(MockLLM.prototype, "judgeMoveCapability")
    .mockResolvedValue({ ok: true, data: { capability } });
  const traitsSpy = vi
    .spyOn(MockLLM.prototype, "judgeMoveTraits")
    .mockResolvedValue({ ok: true, data: { criticalHitRate, goofiness } });
  return {
    mockRestore() {
      capSpy.mockRestore();
      traitsSpy.mockRestore();
    },
  };
}

// Status rows are global and outlive a battle, so a name has to be unique per
// run or a previous run's cached row makes the traits mock a no-op.
const S = (name: string) => `${name}-${RUN_ID}`;

// A condition's volatility and valence live on the shared Status row, so a
// test that asserts durations has to pin those too.
function mockStatusTraits(clearChance = 0, valence: "boon" | "bane" = "bane") {
  return vi
    .spyOn(MockLLM.prototype, "judgeStatusTraits")
    .mockResolvedValue({ ok: true, data: { clearChance, valence } });
}

async function makeFighter(label: string, hp: number, speed: number): Promise<Fighter> {
  const normalizedName = `test-battle-${RUN_ID}-${label}`;
  const fighter = await prisma.fighter.create({
    data: { name: normalizedName, normalizedName, hp, speed, emoji: "🧪" },
  });
  createdFighterIds.push(fighter.id);
  return fighter;
}

async function makeTeam(prefix: string, hp = 50, speed = 50) {
  return Promise.all(
    Array.from({ length: TEAM_SIZE }, (_, i) => i).map((i) => makeFighter(`${prefix}-${i}`, hp, speed))
  );
}

afterAll(async () => {
  await prisma.battleLogEntry.deleteMany({ where: { actorBattleFighter: { fighter: { id: { in: createdFighterIds } } } } });
  await prisma.battleFighterStatus.deleteMany({ where: { battleFighter: { fighterId: { in: createdFighterIds } } } });
  await prisma.battleFighter.deleteMany({ where: { fighterId: { in: createdFighterIds } } });
  await prisma.fighterMove.deleteMany({ where: { fighterId: { in: createdFighterIds } } });
  await prisma.fighter.deleteMany({ where: { id: { in: createdFighterIds } } });
  await prisma.status.deleteMany({ where: { name: { contains: String(RUN_ID) } } });
});

describe("computeTurnOrder", () => {
  it("picks the higher-speed side", () => {
    expect(computeTurnOrder(60, 40)).toBe("A");
    expect(computeTurnOrder(40, 60)).toBe("B");
  });

  it("breaks ties with the injected rng", () => {
    expect(computeTurnOrder(50, 50, () => 0)).toBe("A");
    expect(computeTurnOrder(50, 50, () => 0.99)).toBe("B");
  });
});

describe("applyDamageVariance", () => {
  it("reduces damage toward the 85% mean when there's no crit", () => {
    const rng = cyclingRng([0.9999, 0.25, 0.9999]); // u1,u2 -> z=0 exactly; 3rd value (crit-roll) is moot at rate 0
    const { damage, isCrit } = applyDamageVariance(100, 0, rng);
    expect(isCrit).toBe(false);
    expect(damage).toBe(Math.round(100 * 0.85));
  });

  it("never crits or produces damage when raw damage is 0", () => {
    expect(applyDamageVariance(0, 100, () => 0)).toEqual({ damage: 0, isCrit: false });
  });

  it("applies a 1.3x-2.0x multiplier on a guaranteed critical hit", () => {
    const rng = cyclingRng([0.9999, 0.25, 0, 0.5]); // z=0 -> factor 0.85; crit-roll 0 < 100 -> crit; multiplier 1.3+0.5*0.7
    const { damage, isCrit } = applyDamageVariance(100, 100, rng);
    expect(isCrit).toBe(true);
    expect(damage).toBe(Math.round(100 * 0.85 * 1.65));
  });

  it("clamps the reduction factor even for extreme draws", () => {
    const high = applyDamageVariance(100, 0, cyclingRng([1e-9, 0, 1])); // z pushed strongly positive
    expect(high.damage).toBeLessThanOrEqual(105);

    const low = applyDamageVariance(100, 0, cyclingRng([1e-9, 0.5, 1])); // z pushed strongly negative
    expect(low.damage).toBeGreaterThanOrEqual(60);
  });
});

describe("battle-engine", () => {
  it("createBattle snapshots maxHp/currentHp and starts both sides at slot 0", async () => {
    const teamA = await makeTeam("create-a");
    const teamB = await makeTeam("create-b");
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const state = await getBattleState(battle.id);
    expect(state.status).toBe("in_progress");
    expect(state.sideA.activeSlot).toBe(0);
    expect(state.sideB.activeSlot).toBe(0);
    expect(state.sideA.fighters).toHaveLength(TEAM_SIZE);
    expect(state.sideA.fighters[0].currentHp).toBe(state.sideA.fighters[0].maxHp);
  });

  it("rejects a team that isn't exactly TEAM_SIZE distinct fighters", async () => {
    const teamA = await makeTeam("wrong-size-a");
    const teamB = await makeTeam("wrong-size-b");
    await expect(
      createBattle(teamA.map((f) => f.id).slice(0, TEAM_SIZE - 1), teamB.map((f) => f.id))
    ).rejects.toThrow();
  });

  it("applies HP loss from a resolved turn to both sides", async () => {
    const teamA = await makeTeam("hp-a", 100, 50);
    const teamB = await makeTeam("hp-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const capSpy = mockMoveStats(50);
    const turnSpy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: attack(20),
        sideB: attack(50),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const state = await submitTurnAction(
      battle.id,
      { type: "move", text: "attack" },
      cyclingRng([0.9999, 0.25, 0.9999])
    );

    const cap = { capability: 50, maxHp: 100, damageDealt: 0 };
    const rawA = resolveAttackDamage({ percent: 20, of: "capability" }, cap);
    const rawB = resolveAttackDamage({ percent: 50, of: "capability" }, cap);
    const expectedA = applyDamageVariance(rawA, 0, cyclingRng([0.9999, 0.25, 0.9999])).damage;
    const expectedB = applyDamageVariance(rawB, 0, cyclingRng([0.9999, 0.25, 0.9999])).damage;
    expect(state.sideB.fighters[0].currentHp).toBe(100 - expectedA);
    expect(state.sideA.fighters[0].currentHp).toBe(100 - expectedB);

    capSpy.mockRestore();
    turnSpy.mockRestore();
  });

  it("faints the active fighter, exposes needsSwitch, and rejects a move while a switch is required", async () => {
    const teamA = await makeTeam("faint-a", 20, 50);
    const teamB = await makeTeam("faint-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: attack(5, "maxHp"),
        sideB: LETHAL(),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const state = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(state.sideA.needsSwitch).toBe(true);
    expect(state.sideA.fighters[0].fainted).toBe(true);

    await expect(submitTurnAction(battle.id, { type: "move", text: "attack" })).rejects.toMatchObject({
      code: "must_switch",
    } satisfies Partial<BattleEngineError>);

    spy.mockRestore();
  });

  it("a forced replacement after a faint is free — no opponent action, no new turn", async () => {
    const teamA = await makeTeam("forced-switch-a", 20, 50);
    const teamB = await makeTeam("forced-switch-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: attack(1, "maxHp"),
        sideB: LETHAL(),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const afterFaint = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(afterFaint.sideA.needsSwitch).toBe(true);
    expect(afterFaint.turnNumber).toBe(1);

    const afterReplace = await submitTurnAction(battle.id, { type: "switch", toSlot: 1 });
    expect(afterReplace.sideA.activeSlot).toBe(1);
    expect(afterReplace.sideA.needsSwitch).toBe(false);
    // The turn counter doesn't advance — this isn't a new turn.
    expect(afterReplace.turnNumber).toBe(1);
    // The replacement takes the field undamaged — the AI never got to act.
    expect(afterReplace.sideA.fighters[1].currentHp).toBe(afterReplace.sideA.fighters[1].maxHp);
    // Only the switch itself was logged, nothing from a second turn.
    expect(afterReplace.log.filter((e) => e.turnNumber === 2)).toHaveLength(0);

    spy.mockRestore();
  });

  it("auto-switches the AI's fainted fighter server-side, with a log entry", async () => {
    const teamA = await makeTeam("ai-switch-a", 100, 50);
    const teamB = await makeTeam("ai-switch-b", 10, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: LETHAL(),
        sideB: attack(5, "maxHp"),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const state = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(state.sideB.activeSlot).toBe(1);
    expect(state.sideB.needsSwitch).toBe(false);
    expect(state.log.some((e) => e.actionType === "switch" && e.narrative.includes("opponent sends out"))).toBe(true);

    spy.mockRestore();
  });

  it("flips Battle.status once a side's last fighter faints", async () => {
    const teamA = await makeTeam("win-a", 100, 50);
    const teamB = await makeTeam("win-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    // Pre-faint every side B fighter except the active one, so the last hit ends the battle.
    await prisma.battleFighter.updateMany({
      where: { battleId: battle.id, side: "B", slot: { gt: 0 } },
      data: { currentHp: 0, fainted: true },
    });

    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: LETHAL(),
        sideB: attack(5, "maxHp"),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const state = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(state.status).toBe("team_a_won");
    expect(state.winner).toBe("A");

    spy.mockRestore();
  });

  it("a switch preempts the opponent's attack, which lands on the newly-active fighter", async () => {
    const teamA = await makeTeam("switch-preempt-a", 100, 50);
    const teamB = await makeTeam("switch-preempt-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const state = await submitTurnAction(battle.id, { type: "switch", toSlot: 1 });

    expect(state.sideA.activeSlot).toBe(1);
    const moveEntry = state.log.find((e) => e.actionType === "move" && e.actorSide === "B");
    expect(moveEntry).toBeDefined();
    expect(moveEntry?.targetName).toBe(teamA[1].name);
  });

  it("carries a status applied on one turn into the next turn's resolution context", async () => {
    const teamA = await makeTeam("status-a", 100, 60);
    const teamB = await makeTeam("status-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const sleepPowder: TurnActionOutcome = {
      opponent: {
        damage: null,
        heal: null,
        statusAdded: [{ name: S("drowsy"), duration: 3 }],
        statusRemoved: [],
      },
      self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
    };

    // Capability scales how long a condition lasts, so pin it to the maximum
    // to assert the referee's reported duration unscaled.
    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0);
    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: { sideA: sleepPowder, sideB: attack(1, "maxHp") },
    } satisfies LlmResult<TurnResolutionResult>);

    await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
    spy.mockClear();
    await submitTurnAction(battle.id, { type: "move", text: "nightmare" });

    expect(spy).toHaveBeenCalledTimes(1);
    const context = spy.mock.calls[0][0];
    // A status applied on turn 1 is active from turn 2 onward, and reaches the
    // referee in place of the prose transcript it replaced.
    expect(context.sideB.fighter.statuses).toEqual([{ name: S("drowsy"), turnsRemaining: 3 }]);
    expect(context.sideA.fighter.statuses).toEqual([]);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("stores the referee's reported effectiveness on the log row, hidden from the public battle state", async () => {
    const teamA = await makeTeam("effectiveness-a", 100, 50);
    const teamB = await makeTeam("effectiveness-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const capSpy = mockMoveStats(50);
    const turnSpy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: attack(50),
        sideB: attack(20),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const state = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(state.log.some((e) => "effectiveness" in e)).toBe(false);

    // effectiveness is the referee's own reported percentage, stored before
    // the engine's basis math, variance, and crit touch it.
    const rows = await prisma.battleLogEntry.findMany({ where: { battleId: battle.id, actionType: "move" } });
    const bySide = new Map(rows.map((r) => [r.actorBattleFighterId, r.effectiveness]));
    expect([...bySide.values()].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([20, 50]);

    capSpy.mockRestore();
    turnSpy.mockRestore();
  });

  it("stores null effectiveness for an action cancelled by an earlier faint this same turn", async () => {
    const teamA = await makeTeam("effectiveness-cancel-a", 20, 50);
    const teamB = await makeTeam("effectiveness-cancel-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const turnSpy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: LETHAL(),
        sideB: LETHAL(),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    await submitTurnAction(battle.id, { type: "move", text: "attack" });

    const rows = await prisma.battleLogEntry.findMany({ where: { battleId: battle.id, actionType: "move" } });
    const cancelledRow = rows.find((r) => r.narrative.includes("already fainted"));
    expect(cancelledRow?.effectiveness).toBeNull();

    turnSpy.mockRestore();
  });
});

describe("status effects", () => {
  function statusMove(name: string, duration: number): TurnActionOutcome {
    return {
      opponent: {
        damage: null,
        heal: null,
        statusAdded: [{ name, duration }],
        statusRemoved: [],
      },
      self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
    };
  }

  it("counts a status down and expires it, feeding each turn's remaining count to the referee", async () => {
    const teamA = await makeTeam("status-count-a", 200, 60);
    const teamB = await makeTeam("status-count-b", 200, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0);
    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: { sideA: statusMove(S("asleep"), 2), sideB: attack(1, "maxHp") },
    } satisfies LlmResult<TurnResolutionResult>);

    const seen: number[][] = [];
    for (let turn = 1; turn <= 4; turn++) {
      spy.mockClear();
      await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
      seen.push(spy.mock.calls[0][0].sideB.fighter.statuses.map((st) => st.turnsRemaining));
    }

    // Turn 1 applies it (not yet active), turns 2 and 3 see it counting down,
    // and by turn 4 the previous application has expired — the turn-3 reapply
    // is what shows there, refreshed rather than stacked.
    expect(seen[0]).toEqual([]);
    expect(seen[1]).toEqual([2]);
    expect(seen[2]).toEqual([2]);
    expect(seen[3]).toEqual([2]);

    const rows = await prisma.battleFighterStatus.findMany({
      where: { battleFighter: { battleId: battle.id } },
      include: { status: true },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].status.name).toBe(S("asleep"));

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("clears a status early when the clearChance roll hits", async () => {
    const teamA = await makeTeam("status-clear-a", 200, 60);
    const teamB = await makeTeam("status-clear-b", 200, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(100);
    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: { sideA: statusMove(S("dazed"), 5), sideB: attack(1, "maxHp") },
    } satisfies LlmResult<TurnResolutionResult>);

    await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
    spy.mockClear();
    // clearChance 100 means the wake-up roll always succeeds, so the referee
    // is shown a fighter with nothing on it.
    await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
    expect(spy.mock.calls[0][0].sideB.fighter.statuses).toEqual([]);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("wipes statuses when a fighter leaves the field", async () => {
    const teamA = await makeTeam("status-switch-a", 200, 60);
    const teamB = await makeTeam("status-switch-b", 200, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0);
    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: attack(1, "maxHp"),
        sideB: statusMove(S("burning"), 5),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const afflicted = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(afflicted.sideA.fighters[0].statuses.map((st) => st.name)).toEqual([S("burning")]);

    const afterSwitch = await submitTurnAction(battle.id, { type: "switch", toSlot: 1 });
    expect(afterSwitch.sideA.fighters[0].statuses).toEqual([]);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("drains: the caster recovers HP scaled off the damage it just dealt", async () => {
    const teamA = await makeTeam("drain-a", 100, 60);
    const teamB = await makeTeam("drain-b", 100, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));
    await prisma.battleFighter.updateMany({
      where: { battleId: battle.id, side: "A", slot: 0 },
      data: { currentHp: 10 },
    });

    const capSpy = mockMoveStats(50);
    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: {
          opponent: { damage: { percent: 100, of: "capability" }, heal: null, statusAdded: [], statusRemoved: [] },
          self: { damage: null, heal: { percent: 100, of: "damageDealt" }, statusAdded: [], statusRemoved: [] },
        },
        sideB: null,
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const state = await submitTurnAction(battle.id, { type: "move", text: "leech seed" }, cyclingRng([0.9999, 0.25, 0.9999]));
    const raw = resolveAttackDamage({ percent: 100, of: "capability" }, { capability: 50, maxHp: 100, damageDealt: 0 });
    const dealt = applyDamageVariance(raw, 0, cyclingRng([0.9999, 0.25, 0.9999])).damage;

    expect(state.sideB.fighters[0].currentHp).toBe(100 - dealt);
    expect(state.sideA.fighters[0].currentHp).toBe(10 + dealt);

    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("self-destructs: a full self-damage cost knocks the caster out regardless of its stats", async () => {
    const teamA = await makeTeam("boom-a", 100, 60);
    const teamB = await makeTeam("boom-b", 200, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        sideA: {
          opponent: { damage: { percent: 50, of: "maxHp" }, heal: null, statusAdded: [], statusRemoved: [] },
          self: { damage: { percent: 100, of: "maxHp" }, heal: null, statusAdded: [], statusRemoved: [] },
        },
        sideB: null,
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const state = await submitTurnAction(battle.id, { type: "move", text: "self-destruct" });
    expect(state.sideA.fighters[0].fainted).toBe(true);
    expect(state.sideA.fighters[0].currentHp).toBe(0);
    expect(state.sideB.fighters[0].currentHp).toBeLessThan(200);
    expect(state.log.some((e) => e.narrative.includes("recoil damage"))).toBe(true);

    spy.mockRestore();
  });
});

describe("turn events", () => {
  it("emits beats in resolution order: wake-ups, first mover, second mover, expiries", async () => {
    const teamA = await makeTeam("events-a", 200, 60);
    const teamB = await makeTeam("events-b", 200, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0);
    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: {
        // Side A is faster, so its beats must come first.
        sideA: {
          opponent: {
            damage: { percent: 20, of: "capability" },
            heal: null,
            statusAdded: [{ name: S("chilled"), duration: 1 }],
            statusRemoved: [],
          },
          self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
        },
        sideB: attack(10, "capability"),
      },
    } satisfies LlmResult<TurnResolutionResult>);

    const first = await submitTurnAction(battle.id, { type: "move", text: "frost jab" });
    const kinds = first.events.map((e) => e.kind);

    // The faster side's move opens the turn, and every beat of it lands before
    // the slower side's move begins.
    expect(kinds[0]).toBe("move");
    expect(first.events[0].side).toBe("A");
    const secondMoveAt = kinds.indexOf("move", 1);
    expect(secondMoveAt).toBeGreaterThan(0);
    expect(first.events[secondMoveAt].side).toBe("B");
    expect(kinds.slice(0, secondMoveAt).every((k) => k !== "status_expired")).toBe(true);

    // A 1-turn condition applied on turn 1 is active on turn 2 and expires at
    // the END of turn 2 — after both sides have acted, never before. The move
    // must not reapply it this turn, or the reapplication would refresh it.
    spy.mockResolvedValue({
      ok: true,
      data: { sideA: attack(20, "capability"), sideB: attack(10, "capability") },
    } satisfies LlmResult<TurnResolutionResult>);
    const second = await submitTurnAction(battle.id, { type: "move", text: "frost jab" });
    const secondKinds = second.events.map((e) => e.kind);
    const expiredAt = secondKinds.indexOf("status_expired");
    expect(expiredAt).toBeGreaterThan(secondKinds.lastIndexOf("move"));

    spy.mockRestore();
    statusSpy.mockRestore();
    capSpy.mockRestore();
  });

  it("steps HP alongside the beats rather than jumping to the end state", async () => {
    const teamA = await makeTeam("events-hp-a", 200, 60);
    const teamB = await makeTeam("events-hp-b", 200, 40);
    const battle = await createBattle(teamA.map((f) => f.id), teamB.map((f) => f.id));

    const capSpy = mockMoveStats(100);
    const spy = vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({
      ok: true,
      data: { sideA: attack(50, "capability"), sideB: attack(50, "capability") },
    } satisfies LlmResult<TurnResolutionResult>);

    const result = await submitTurnAction(battle.id, { type: "move", text: "attack" });

    // Side B still has full HP on the opening beat, and has taken damage by
    // the time the first mover's damage beat lands.
    expect(result.events[0].activeHp.B).toBe(200);
    const firstDamage = result.events.find((e) => e.kind === "damage");
    expect(firstDamage?.activeHp.B).toBeLessThan(200);
    // The final beat agrees with the settled state.
    const last = result.events[result.events.length - 1];
    expect(last.activeHp.A).toBe(result.sideA.fighters[0].currentHp);
    expect(last.activeHp.B).toBe(result.sideB.fighters[0].currentHp);

    spy.mockRestore();
    capSpy.mockRestore();
  });
});
