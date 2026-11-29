import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Fighter } from "@prisma/client";
import { prisma } from "./db";
import {
  BattleEngineError,
  createBattle,
  getBattleState,
  getBattleVersion,
  joinBattle,
  submitAction,
  submitTeam,
  submitTurnAction,
  type BattleStateView,
} from "./battle-engine";
import { applyDamageVariance, computeTurnOrder, MAXHP_REFERENCE_CAPABILITY, resolveAttackDamage } from "./battle-damage";
import { MAX_CAPABILITY } from "./battle-status";
import type { StatusEffectSpec } from "./status-effects";
import { TEAM_SIZE } from "./constants";
import { addFeedback, listFeedbackWithContext } from "./battle-feedback";
import { addGeneralFeedback } from "./general-feedback";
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

// Builds a resolve_turn outcome in the structured shape the referee returns.
// `of: "maxHp"` keeps a test's damage independent of whatever capability the
// mock happens to hash out for the move.
function attack(
  percent: number,
  of: "capability" | "maxHp" = "capability",
  extra: Partial<TurnActionOutcome> = {}
): TurnActionOutcome {
  return {
    opponent: { damage: { percent, of }, statusAdded: [], statusRemoved: [] },
    self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
    ...extra,
  };
}

// 200% of the target's own max HP survives the variance floor (0.6x) and is
// still lethal, whatever the fighter's stats are.
const LETHAL = () => attack(200, "maxHp");

function statusMove(name: string, duration: number): TurnActionOutcome {
  return {
    opponent: { damage: null, statusAdded: [{ name, duration }], statusRemoved: [] },
    self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
  };
}

function mockReferee(data: TurnResolutionResult) {
  return vi.spyOn(MockLLM.prototype, "resolveTurn").mockResolvedValue({ ok: true, data } satisfies LlmResult<TurnResolutionResult>);
}

// Crit rate and goofiness are properties of the move, so pinning a test's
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

// A condition's volatility, valence, and effects live on the shared Status
// row, so a test that asserts durations or ticks has to pin them.
function mockStatusTraits(
  clearChance = 0,
  valence: "boon" | "bane" = "bane",
  effects: StatusEffectSpec[] = [],
  persistence: "timed" | "lingering" = clearChance > 0 ? "lingering" : "timed"
) {
  return vi
    .spyOn(MockLLM.prototype, "judgeStatusTraits")
    .mockResolvedValue({ ok: true, data: { persistence, clearChance, valence, effects } });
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

const ids = (team: Fighter[]) => team.map((f) => f.id);

async function aiBattle(teamA: Fighter[], teamB: Fighter[], goofyMode = false) {
  const { battle } = await createBattle({ teamA: ids(teamA), teamB: ids(teamB), mode: "ai", goofyMode });
  return battle;
}

const allEvents = (state: BattleStateView) => state.batches.flatMap((b) => b.events);

// Pin every move's capability to the reference value unless a test says
// otherwise (mockMoveStats). The mock provider hashes the fighter and move
// names into a capability, and fighter names carry a per-run id, so it is
// effectively random; since 2026-11-28 a maxHp hit on the opponent scales by
// capability / MAXHP_REFERENCE_CAPABILITY, so an unpinned "1% of max HP" jab
// or LETHAL blow would sometimes round to nothing. At the reference value
// those hits are exactly the fixed amounts the tests were written against.
beforeEach(() => {
  vi.spyOn(MockLLM.prototype, "judgeMoveCapability").mockResolvedValue({
    ok: true,
    data: { capability: MAXHP_REFERENCE_CAPABILITY },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.battleLogEntry.deleteMany({ where: { actorBattleFighter: { fighter: { id: { in: createdFighterIds } } } } });
  await prisma.battleFeedback.deleteMany({ where: { battle: { fighters: { some: { fighterId: { in: createdFighterIds } } } } } });
  await prisma.battleTurnContext.deleteMany({ where: { battle: { fighters: { some: { fighterId: { in: createdFighterIds } } } } } });
  await prisma.battleEventBatch.deleteMany({ where: { battle: { fighters: { some: { fighterId: { in: createdFighterIds } } } } } });
  await prisma.battleFighterStatus.deleteMany({ where: { battleFighter: { fighterId: { in: createdFighterIds } } } });
  await prisma.battleFighter.deleteMany({ where: { fighterId: { in: createdFighterIds } } });
  await prisma.fighterMove.deleteMany({ where: { fighterId: { in: createdFighterIds } } });
  await prisma.fighter.deleteMany({ where: { id: { in: createdFighterIds } } });
  await prisma.status.deleteMany({ where: { name: { contains: String(RUN_ID) } } });
  await prisma.generalFeedback.deleteMany({ where: { comment: { contains: String(RUN_ID) } } });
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
    const battle = await aiBattle(teamA, teamB);

    const state = await getBattleState(battle.id);
    expect(state.status).toBe("in_progress");
    expect(state.mode).toBe("ai");
    expect(state.sideA.activeSlot).toBe(0);
    expect(state.sideB.activeSlot).toBe(0);
    expect(state.sideA.fighters).toHaveLength(TEAM_SIZE);
    expect(state.sideA.fighters[0].currentHp).toBe(state.sideA.fighters[0].maxHp);
    expect(state.names).toEqual({ A: "Player 1", B: "AI" });
  });

  it("rejects a team that isn't exactly TEAM_SIZE distinct fighters", async () => {
    const teamA = await makeTeam("wrong-size-a");
    const teamB = await makeTeam("wrong-size-b");
    await expect(
      createBattle({ teamA: ids(teamA).slice(0, TEAM_SIZE - 1), teamB: ids(teamB), mode: "ai" })
    ).rejects.toMatchObject({ code: "invalid_team" } satisfies Partial<BattleEngineError>);
  });

  it("applies HP loss from a resolved turn to both sides", async () => {
    const teamA = await makeTeam("hp-a", 100, 50);
    const teamB = await makeTeam("hp-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(50);
    const turnSpy = mockReferee({ sideA: attack(20), sideB: attack(50) });

    const state = await submitTurnAction(
      battle.id,
      { type: "move", text: "attack" },
      cyclingRng([0.9999, 0.25, 0.9999])
    );

    const cap = { capability: 50, maxHp: 100, damageDealt: 0 };
    const rawA = resolveAttackDamage({ percent: 20, of: "capability" }, cap, "opponent");
    const rawB = resolveAttackDamage({ percent: 50, of: "capability" }, cap, "opponent");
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
    const battle = await aiBattle(teamA, teamB);

    const spy = mockReferee({ sideA: attack(5, "maxHp"), sideB: LETHAL() });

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
    const battle = await aiBattle(teamA, teamB);

    const spy = mockReferee({ sideA: attack(1, "maxHp"), sideB: LETHAL() });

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
    // The free switch is still delivered as a batch, so the other player sees it.
    const last = afterReplace.batches[afterReplace.batches.length - 1];
    expect(last.events.map((e) => e.kind)).toEqual(["switch"]);

    spy.mockRestore();
  });

  it("auto-switches the AI's fainted fighter server-side, with a log entry", async () => {
    const teamA = await makeTeam("ai-switch-a", 100, 50);
    const teamB = await makeTeam("ai-switch-b", 10, 40);
    const battle = await aiBattle(teamA, teamB);

    const spy = mockReferee({ sideA: LETHAL(), sideB: attack(5, "maxHp") });

    const state = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(state.sideB.activeSlot).toBe(1);
    expect(state.sideB.needsSwitch).toBe(false);
    expect(state.log.some((e) => e.actionType === "switch" && e.narrative.startsWith("AI sent out"))).toBe(true);
    // ...and the switch beat rides in the same batch as the turn that caused it.
    const kinds = allEvents(state).map((e) => e.kind);
    expect(kinds[kinds.length - 1]).toBe("switch");

    spy.mockRestore();
  });

  it("flips Battle.status once a side's last fighter faints", async () => {
    const teamA = await makeTeam("win-a", 100, 50);
    const teamB = await makeTeam("win-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);

    // Pre-faint every side B fighter except the active one, so the last hit ends the battle.
    await prisma.battleFighter.updateMany({
      where: { battleId: battle.id, side: "B", slot: { gt: 0 } },
      data: { currentHp: 0, fainted: true },
    });

    const spy = mockReferee({ sideA: LETHAL(), sideB: attack(5, "maxHp") });

    const state = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(state.status).toBe("team_a_won");
    expect(state.winner).toBe("A");
    const end = allEvents(state).find((e) => e.kind === "battle_end");
    expect(end?.text).toBe("Player 1 wins the battle!");

    spy.mockRestore();
  });

  it("a switch preempts the opponent's attack, which lands on the newly-active fighter", async () => {
    const teamA = await makeTeam("switch-preempt-a", 100, 50);
    const teamB = await makeTeam("switch-preempt-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);

    const state = await submitTurnAction(battle.id, { type: "switch", toSlot: 1 });

    expect(state.sideA.activeSlot).toBe(1);
    const moveEntry = state.log.find((e) => e.actionType === "move" && e.actorSide === "B");
    expect(moveEntry).toBeDefined();
    expect(moveEntry?.targetName).toBe(teamA[1].name);
  });

  it("carries a status applied on one turn into the next turn's resolution context, effects included", async () => {
    const teamA = await makeTeam("status-a", 100, 60);
    const teamB = await makeTeam("status-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);

    // Capability scales how long a condition lasts, so pin it to the maximum
    // to assert the referee's reported duration unscaled.
    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0, "bane", [{ kind: "attack_modifier", magnitude: -20 }]);
    const spy = mockReferee({ sideA: statusMove(S("drowsy"), 3), sideB: attack(1, "maxHp") });

    await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
    spy.mockClear();
    await submitTurnAction(battle.id, { type: "move", text: "nightmare" });

    expect(spy).toHaveBeenCalledTimes(1);
    const context = spy.mock.calls[0][0];
    // A status applied on turn 1 is active from turn 2 onward, and reaches the
    // referee with the numbers the engine applies for it.
    expect(context.sideB.fighter.statuses).toEqual([
      { name: S("drowsy"), turnsRemaining: 3, effects: [{ kind: "attack_modifier", magnitude: -20 }], valence: "bane", clearChance: 0 },
    ]);
    expect(context.sideA.fighter.statuses).toEqual([]);
    // Speed and HP are deliberately not part of what the referee sees.
    expect(Object.keys(context.sideA.fighter).sort()).toEqual(["name", "statuses"]);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("puts both fighters' condition lists on the beat that changed them, and on no other beat", async () => {
    const teamA = await makeTeam("snapshot-a", 100, 60);
    const teamB = await makeTeam("snapshot-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0, "bane", [{ kind: "attack_modifier", magnitude: -20 }]);
    const spy = mockReferee({ sideA: statusMove(S("groggy"), 3), sideB: attack(1, "maxHp") });

    const state = await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
    const events = allEvents(state);

    // The beat that inflicted the condition carries the lists as they stood
    // right then, so the badge can appear on that beat during playback...
    const applied = events.find((e) => e.kind === "status_applied");
    expect(applied?.target).toBe("B");
    expect(applied?.statuses?.B).toEqual([
      { name: S("groggy"), turnsRemaining: 3, effects: [{ kind: "attack_modifier", magnitude: -20 }], valence: "bane", clearChance: 0 },
    ]);
    expect(applied?.statuses?.A).toEqual([]);
    // ...and every other beat leaves the lists alone.
    for (const e of events) {
      if (e.kind !== "status_applied") expect(e.statuses).toBeUndefined();
    }

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("stores the referee's reported effectiveness on the log row, hidden from the public battle state", async () => {
    const teamA = await makeTeam("effectiveness-a", 100, 50);
    const teamB = await makeTeam("effectiveness-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(50);
    const turnSpy = mockReferee({ sideA: attack(50), sideB: attack(20) });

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
    const battle = await aiBattle(teamA, teamB);

    const turnSpy = mockReferee({ sideA: LETHAL(), sideB: LETHAL() });

    await submitTurnAction(battle.id, { type: "move", text: "attack" });

    const rows = await prisma.battleLogEntry.findMany({ where: { battleId: battle.id, actionType: "move" } });
    const cancelledRow = rows.find((r) => r.narrative.includes("already fainted"));
    expect(cancelledRow?.effectiveness).toBeNull();

    turnSpy.mockRestore();
  });

  it("fizzles a move the fighter has no command of: no damage, no conditions, and no cost either", async () => {
    const teamA = await makeTeam("fizzle-a", 100, 60);
    const teamB = await makeTeam("fizzle-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    // Capability 2 of 127: a moderate hit scales to 0 HP and a 2-turn
    // condition on the opponent to 0 turns. The cost would have grown.
    const capSpy = mockMoveStats(2);
    const statusSpy = mockStatusTraits(0, "bane", [{ kind: "attack_modifier", magnitude: -25 }]);
    const spy = mockReferee({
      sideA: {
        opponent: { damage: { percent: 35, of: "capability" }, statusAdded: [{ name: S("plank-dazed"), duration: 2 }], statusRemoved: [] },
        self: { damage: null, heal: null, statusAdded: [{ name: S("plank-fatigued"), duration: 3 }], statusRemoved: [] },
        environment: { name: "stormy", duration: 3 },
      },
      sideB: null,
    });

    const state = await submitTurnAction(battle.id, { type: "move", text: "plank smack" });
    const events = allEvents(state).filter((e) => e.side === "A");
    expect(events.map((e) => e.kind)).toEqual(["move", "fizzled"]);
    expect(events[1].text).toContain("couldn't pull it off");
    expect(state.sideA.fighters[0].statuses).toEqual([]);
    expect(state.sideB.fighters[0].statuses).toEqual([]);
    expect(state.sideB.fighters[0].currentHp).toBe(100);
    expect(state.environment).toBeNull();

    // The same referee answer with real command of the move lands all of it.
    // (Capability is cached per fighter and move, so this is a fresh move.)
    capSpy.mockRestore();
    const ableSpy = mockMoveStats(MAX_CAPABILITY);
    const landed = await submitTurnAction(battle.id, { type: "move", text: "plank swing" });
    const kinds = landed.batches[landed.batches.length - 1].events.map((e) => e.kind);
    expect(kinds).not.toContain("fizzled");
    expect(landed.sideA.fighters[0].statuses.map((st) => st.name)).toEqual([S("plank-fatigued")]);
    expect(landed.sideB.fighters[0].statuses.map((st) => st.name)).toEqual([S("plank-dazed")]);

    statusSpy.mockRestore();
    ableSpy.mockRestore();
    spy.mockRestore();
  });

  it("scales a maxHp heal by capability, and fizzles one the fighter has no command of", async () => {
    const teamA = await makeTeam("healcap-a", 100, 60);
    const teamB = await makeTeam("healcap-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    await prisma.battleFighter.updateMany({ where: { battleId: battle.id, side: "A", slot: 0 }, data: { currentHp: 50 } });
    const spy = mockReferee({
      sideA: {
        opponent: { damage: null, statusAdded: [], statusRemoved: [] },
        self: { damage: null, heal: { percent: 35, of: "maxHp" }, statusAdded: [], statusRemoved: [] },
      },
      sideB: null,
    });

    // Capability 0: the heal rounds to nothing, so the move fizzles.
    const noRoute = mockMoveStats(0);
    const fizzled = await submitTurnAction(battle.id, { type: "move", text: "supply drop" });
    expect(allEvents(fizzled).filter((e) => e.side === "A").map((e) => e.kind)).toContain("fizzled");
    expect(fizzled.sideA.fighters[0].currentHp).toBe(50);
    noRoute.mockRestore();

    // At the reference capability the referee's 35% lands in full.
    const typical = mockMoveStats(MAXHP_REFERENCE_CAPABILITY);
    const healed = await submitTurnAction(battle.id, { type: "move", text: "supply crate" });
    expect(healed.sideA.fighters[0].currentHp).toBe(85);
    typical.mockRestore();
    spy.mockRestore();
  });

  it("scales a maxHp hit on the opponent by capability, and fizzles one the fighter has no command of", async () => {
    const teamA = await makeTeam("hpcut-a", 100, 60);
    const teamB = await makeTeam("hpcut-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    const spy = mockReferee({ sideA: attack(40, "maxHp"), sideB: null });

    const noRoute = mockMoveStats(0);
    const fizzled = await submitTurnAction(battle.id, { type: "move", text: "halving curse" });
    expect(allEvents(fizzled).filter((e) => e.side === "A").map((e) => e.kind)).toContain("fizzled");
    expect(fizzled.sideB.fighters[0].currentHp).toBe(100);
    noRoute.mockRestore();

    const typical = mockMoveStats(MAXHP_REFERENCE_CAPABILITY);
    const landed = await submitTurnAction(battle.id, { type: "move", text: "quartering curse" });
    // 40% of 100 at the reference capability, then the usual variance roll.
    const dealt = 100 - landed.sideB.fighters[0].currentHp;
    expect(dealt).toBeGreaterThanOrEqual(Math.round(40 * 0.6));
    expect(dealt).toBeLessThanOrEqual(Math.round(40 * 1.05));
    typical.mockRestore();
    spy.mockRestore();
  });

  it("shows the client a condition's valence and, for a lingering one, its chance to wear off", async () => {
    const teamA = await makeTeam("card-a", 100, 60);
    const teamB = await makeTeam("card-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(20, "boon", [{ kind: "heal_over_time", magnitude: 5 }]);
    const spy = mockReferee({
      sideA: {
        opponent: { damage: null, statusAdded: [], statusRemoved: [] },
        self: { damage: null, heal: null, statusAdded: [{ name: S("rooted"), duration: 3 }], statusRemoved: [] },
      },
      sideB: null,
    });

    const state = await submitTurnAction(battle.id, { type: "move", text: "take root" });
    expect(state.sideA.fighters[0].statuses).toEqual([
      { name: S("rooted"), turnsRemaining: null, effects: [{ kind: "heal_over_time", magnitude: 5 }], valence: "boon", clearChance: 20 },
    ]);

    spy.mockRestore();
    statusSpy.mockRestore();
    capSpy.mockRestore();
  });

  it("does not fizzle a move the referee gave nothing to achieve: a pure cost still costs", async () => {
    const teamA = await makeTeam("nofizzle-a", 100, 60);
    const teamB = await makeTeam("nofizzle-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(2);
    const statusSpy = mockStatusTraits(0, "bane", []);
    const spy = mockReferee({
      sideA: {
        opponent: { damage: null, statusAdded: [], statusRemoved: [] },
        self: { damage: null, heal: null, statusAdded: [{ name: S("winded"), duration: 2 }], statusRemoved: [] },
      },
      sideB: null,
    });

    const state = await submitTurnAction(battle.id, { type: "move", text: "flail" });
    expect(allEvents(state).map((e) => e.kind)).not.toContain("fizzled");
    expect(state.sideA.fighters[0].statuses.map((st) => st.name)).toEqual([S("winded")]);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("still plays a move the referee left out of its answer, as having no effect", async () => {
    const teamA = await makeTeam("omitted-a", 100, 60);
    const teamB = await makeTeam("omitted-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    // The referee answers for B only, though A also moved.
    const spy = mockReferee({ sideA: null, sideB: attack(1, "maxHp") });

    const state = await submitTurnAction(battle.id, { type: "move", text: "formation" });
    const events = allEvents(state);
    const moves = events.filter((e) => e.kind === "move");
    expect(moves.map((e) => e.side)).toEqual(["A", "B"]);
    expect(moves[0].text).toContain("formation");
    expect(events.some((e) => e.kind === "no_effect" && e.side === "A")).toBe(true);
    expect(state.log.filter((l) => l.actionType === "move")).toHaveLength(2);

    spy.mockRestore();
  });

  it("refuses to act for an AI-controlled side", async () => {
    const teamA = await makeTeam("not-yours-a", 100, 50);
    const teamB = await makeTeam("not-yours-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    await expect(submitAction(battle.id, "B", { type: "move", text: "attack" })).rejects.toMatchObject({
      code: "not_your_side",
    } satisfies Partial<BattleEngineError>);
  });
});

describe("status lifecycle", () => {
  it("counts a status down and expires it, feeding each turn's remaining count to the referee", async () => {
    const teamA = await makeTeam("status-count-a", 200, 60);
    const teamB = await makeTeam("status-count-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0);
    const spy = mockReferee({ sideA: statusMove(S("dozy"), 2), sideB: attack(1, "maxHp") });

    const seen: (number | null)[][] = [];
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
    expect(rows[0].status.name).toBe(S("dozy"));

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("a lingering status never counts down: it stays until cured, shown to the referee and the client without a count", async () => {
    const teamA = await makeTeam("linger-a", 200, 60);
    const teamB = await makeTeam("linger-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0, "bane", [{ kind: "damage_over_time", magnitude: 5 }], "lingering");
    const spy = mockReferee({ sideA: statusMove(S("venom"), 1), sideB: attack(1, "maxHp") });

    // Applied with a 1-turn duration, which a timed status would expire at
    // the end of turn 2. A lingering one is still there on turn 5, ticking.
    let state = await submitTurnAction(battle.id, { type: "move", text: "venom" });
    expect(state.sideB.fighters[0].statuses).toEqual([
      { name: S("venom"), turnsRemaining: null, effects: [{ kind: "damage_over_time", magnitude: 5 }], valence: "bane", clearChance: 0 },
    ]);
    spy.mockResolvedValue({ ok: true, data: { sideA: attack(1, "maxHp"), sideB: attack(1, "maxHp") } });
    for (let turn = 2; turn <= 5; turn++) {
      spy.mockClear();
      state = await submitTurnAction(battle.id, { type: "move", text: "jab" });
      expect(spy.mock.calls[0][0].sideB.fighter.statuses.map((st) => st.turnsRemaining)).toEqual([null]);
    }
    expect(state.sideB.fighters[0].statuses.map((st) => st.name)).toEqual([S("venom")]);
    expect(allEvents(state).some((e) => e.kind === "status_expired")).toBe(false);
    expect(allEvents(state).some((e) => e.kind === "status_damage")).toBe(true);

    // A cure is the way out.
    spy.mockResolvedValue({
      ok: true,
      data: {
        sideA: attack(1, "maxHp"),
        sideB: {
          opponent: { damage: null, statusAdded: [], statusRemoved: [] },
          self: { damage: null, heal: null, statusAdded: [], statusRemoved: [S("venom")] },
        },
      },
    });
    const cured = await submitTurnAction(battle.id, { type: "move", text: "jab" });
    expect(cured.sideB.fighters[0].statuses).toEqual([]);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("a timed status never rolls to end early, whatever clear chance the model gave it", async () => {
    const teamA = await makeTeam("timed-a", 200, 60);
    const teamB = await makeTeam("timed-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    // The agent zeroes a timed condition's clear chance on the way in; the
    // engine also refuses to roll one, so a stale row can't either.
    const statusSpy = mockStatusTraits(100, "bane", [], "timed");
    const spy = mockReferee({ sideA: statusMove(S("marked"), 3), sideB: attack(1, "maxHp") });

    await submitTurnAction(battle.id, { type: "move", text: "mark" });
    await prisma.status.update({ where: { name: S("marked") }, data: { clearChance: 100 } });
    spy.mockClear();
    const t2 = await submitTurnAction(battle.id, { type: "move", text: "mark" });
    expect(spy.mock.calls[0][0].sideB.fighter.statuses.map((st) => st.turnsRemaining)).toEqual([3]);
    expect(allEvents(t2).some((e) => e.kind === "status_cleared")).toBe(false);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("clears a lingering status early when the clearChance roll hits", async () => {
    const teamA = await makeTeam("status-clear-a", 200, 60);
    const teamB = await makeTeam("status-clear-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(100);
    const spy = mockReferee({ sideA: statusMove(S("dazed"), 5), sideB: attack(1, "maxHp") });

    await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
    spy.mockClear();
    // clearChance 100 means the wake-up roll always succeeds, so the referee
    // is shown a fighter with nothing on it.
    const state = await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
    expect(spy.mock.calls[0][0].sideB.fighter.statuses).toEqual([]);
    expect(allEvents(state).some((e) => e.kind === "status_cleared")).toBe(true);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("wipes statuses when a fighter leaves the field", async () => {
    const teamA = await makeTeam("status-switch-a", 200, 60);
    const teamB = await makeTeam("status-switch-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0);
    const spy = mockReferee({ sideA: attack(1, "maxHp"), sideB: statusMove(S("smoky"), 5) });

    const afflicted = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    expect(afflicted.sideA.fighters[0].statuses.map((st) => st.name)).toEqual([S("smoky")]);

    const afterSwitch = await submitTurnAction(battle.id, { type: "switch", toSlot: 1 });
    expect(afterSwitch.sideA.fighters[0].statuses).toEqual([]);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("drains: the caster recovers HP scaled off the damage it just dealt", async () => {
    const teamA = await makeTeam("drain-a", 100, 60);
    const teamB = await makeTeam("drain-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    await prisma.battleFighter.updateMany({
      where: { battleId: battle.id, side: "A", slot: 0 },
      data: { currentHp: 10 },
    });

    const capSpy = mockMoveStats(50);
    const spy = mockReferee({
      sideA: {
        opponent: { damage: { percent: 100, of: "capability" }, statusAdded: [], statusRemoved: [] },
        self: { damage: null, heal: { percent: 100, of: "damageDealt" }, statusAdded: [], statusRemoved: [] },
      },
      sideB: null,
    });

    const state = await submitTurnAction(battle.id, { type: "move", text: "leech seed" }, cyclingRng([0.9999, 0.25, 0.9999]));
    const raw = resolveAttackDamage({ percent: 100, of: "capability" }, { capability: 50, maxHp: 100, damageDealt: 0 }, "opponent");
    const dealt = applyDamageVariance(raw, 0, cyclingRng([0.9999, 0.25, 0.9999])).damage;

    expect(state.sideB.fighters[0].currentHp).toBe(100 - dealt);
    expect(state.sideA.fighters[0].currentHp).toBe(10 + dealt);

    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("self-destructs: a full self-damage cost knocks the caster out regardless of its stats", async () => {
    const teamA = await makeTeam("boom-a", 100, 60);
    const teamB = await makeTeam("boom-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const spy = mockReferee({
      sideA: {
        opponent: { damage: { percent: 50, of: "maxHp" }, statusAdded: [], statusRemoved: [] },
        self: { damage: { percent: 100, of: "maxHp" }, heal: null, statusAdded: [], statusRemoved: [] },
      },
      sideB: null,
    });

    const state = await submitTurnAction(battle.id, { type: "move", text: "self-destruct" });
    expect(state.sideA.fighters[0].fainted).toBe(true);
    expect(state.sideA.fighters[0].currentHp).toBe(0);
    expect(state.sideB.fighters[0].currentHp).toBeLessThan(200);
    expect(state.log.some((e) => e.narrative.includes("recoil damage"))).toBe(true);

    spy.mockRestore();
  });
});

describe("mechanical status effects", () => {
  it("damage over time ticks at the end of each active turn and can faint the carrier", async () => {
    const teamA = await makeTeam("dot-a", 200, 60);
    // 10% of 30 max HP = 3 per tick.
    const teamB = await makeTeam("dot-b", 30, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0, "bane", [{ kind: "damage_over_time", magnitude: 10 }]);
    const spy = mockReferee({ sideA: statusMove(S("smoulder"), 3), sideB: null });

    // Turn 1 applies the condition, and it already burns at the end of that
    // same turn: a condition is in effect from the moment it lands.
    const t1 = await submitTurnAction(battle.id, { type: "move", text: "ember" });
    expect(t1.sideB.fighters[0].currentHp).toBe(27);
    const tick = t1.batches[t1.batches.length - 1].events.find((e) => e.kind === "status_damage");
    expect(tick?.target).toBe("B");
    expect(tick?.text).toContain(S("smoulder"));
    expect(tick?.activeHp.B).toBe(27);
    // The landing turn is not one of its counted turns, so it is still whole.
    expect(t1.sideB.fighters[0].statuses).toEqual([
      { name: S("smoulder"), turnsRemaining: 3, effects: [{ kind: "damage_over_time", magnitude: 10 }], valence: "bane", clearChance: 0 },
    ]);

    // Turn 2: refreshed by the same move, it burns again and now counts down.
    const t2 = await submitTurnAction(battle.id, { type: "move", text: "ember" });
    expect(t2.sideB.fighters[0].currentHp).toBe(24);

    // Whittle the carrier down so the next tick is the one that fells it.
    await prisma.battleFighter.updateMany({ where: { battleId: battle.id, side: "B", slot: 0 }, data: { currentHp: 2 } });
    const t3 = await submitTurnAction(battle.id, { type: "move", text: "ember" });
    const kinds = t3.batches[t3.batches.length - 1].events.map((e) => e.kind);
    expect(kinds.indexOf("faint")).toBeGreaterThan(kinds.indexOf("status_damage"));
    // The AI replaced its fainted fighter in the same batch.
    expect(t3.sideB.activeSlot).toBe(1);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("heal over time recovers HP at the end of the turn, capped at max", async () => {
    const teamA = await makeTeam("hot-a", 100, 60);
    const teamB = await makeTeam("hot-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    await prisma.battleFighter.updateMany({ where: { battleId: battle.id, side: "A", slot: 0 }, data: { currentHp: 95 } });

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0, "boon", [{ kind: "heal_over_time", magnitude: 10 }]);
    const spy = mockReferee({
      sideA: {
        opponent: { damage: null, statusAdded: [], statusRemoved: [] },
        self: { damage: null, heal: null, statusAdded: [{ name: S("mending"), duration: 3 }], statusRemoved: [] },
      },
      sideB: null,
    });

    const t1 = await submitTurnAction(battle.id, { type: "move", text: "meditate" });
    // 10% of 100 would be 10, but only 5 HP were missing — and the boon a
    // fighter gives itself starts paying out at the end of that same turn.
    expect(t1.sideA.fighters[0].currentHp).toBe(100);
    expect(allEvents(t1).some((e) => e.kind === "status_heal" && e.text.includes("5 HP"))).toBe(true);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("skip_turn stops the carrier acting: the referee is not asked about its move", async () => {
    const teamA = await makeTeam("skip-a", 200, 60);
    const teamB = await makeTeam("skip-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0, "bane", [{ kind: "skip_turn", magnitude: 100 }]);
    const spy = mockReferee({ sideA: statusMove(S("napping"), 2), sideB: attack(1, "maxHp") });

    const t1 = await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });
    spy.mockClear();
    const t2 = await submitTurnAction(battle.id, { type: "move", text: "sleep powder" });

    const context = spy.mock.calls[0][0];
    expect(context.sideB.action).toBeNull();
    expect(context.sideA.action?.moveText).toBe("sleep powder");
    const skipped = allEvents(t2).find((e) => e.kind === "skipped");
    expect(skipped?.side).toBe("B");
    expect(skipped?.text).toContain(S("napping"));
    // The sleeper took no action, so it dealt no damage this turn.
    expect(t2.sideA.fighters[0].currentHp).toBe(t1.sideA.fighters[0].currentHp);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("skips the referee entirely when nobody can act, but still ticks the end of the turn", async () => {
    const teamA = await makeTeam("skip-both-a", 200, 60);
    const teamB = await makeTeam("skip-both-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0, "bane", [{ kind: "skip_turn", magnitude: 100 }]);
    const both: TurnActionOutcome = {
      opponent: { damage: null, statusAdded: [{ name: S("stasis"), duration: 1 }], statusRemoved: [] },
      self: { damage: null, heal: null, statusAdded: [{ name: S("stasis"), duration: 1 }], statusRemoved: [] },
    };
    const spy = mockReferee({ sideA: both, sideB: attack(1, "maxHp") });

    await submitTurnAction(battle.id, { type: "move", text: "time stop" });
    spy.mockClear();
    const t2 = await submitTurnAction(battle.id, { type: "move", text: "time stop" });
    expect(spy).not.toHaveBeenCalled();
    expect(t2.turnNumber).toBe(2);
    const kinds = t2.batches[t2.batches.length - 1].events.map((e) => e.kind);
    expect(kinds.filter((k) => k === "skipped")).toHaveLength(2);
    expect(kinds.filter((k) => k === "status_expired")).toHaveLength(2);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("attack and defense modifiers scale a hit before variance", async () => {
    const run = async (label: string, effects: StatusEffectSpec[]) => {
      const teamA = await makeTeam(`mod-${label}-a`, 200, 60);
      const teamB = await makeTeam(`mod-${label}-b`, 200, 40);
      const battle = await aiBattle(teamA, teamB);
      const capSpy = mockMoveStats(100);
      const statusSpy = mockStatusTraits(0, "bane", effects);
      const spy = mockReferee({ sideA: statusMove(S(`mod-${label}`), 3), sideB: null });
      await submitTurnAction(battle.id, { type: "move", text: "hex" });
      // Turn 2: the afflicted side B attacks a fresh A; A does nothing.
      spy.mockResolvedValue({ ok: true, data: { sideA: null, sideB: attack(100) } });
      const t2 = await submitTurnAction(battle.id, { type: "move", text: "hex" }, cyclingRng([0.9999, 0.25, 0.9999]));
      statusSpy.mockRestore();
      capSpy.mockRestore();
      spy.mockRestore();
      return 200 - t2.sideA.fighters[0].currentHp;
    };

    const baseline = await run("none", []);
    const weakened = await run("weak", [{ kind: "attack_modifier", magnitude: -50 }]);
    expect(baseline).toBeGreaterThan(0);
    expect(weakened).toBe(Math.round(baseline / 2));
  });

  it("a modifier the first mover inflicts already weakens the second mover's attack that same turn", async () => {
    const run = async (label: string, effects: StatusEffectSpec[]) => {
      const teamA = await makeTeam(`same-turn-${label}-a`, 200, 60);
      const teamB = await makeTeam(`same-turn-${label}-b`, 200, 40);
      const battle = await aiBattle(teamA, teamB);
      const capSpy = mockMoveStats(100);
      const statusSpy = mockStatusTraits(0, "bane", effects);
      // A is faster: it hexes B, then B swings under the hex.
      const spy = mockReferee({ sideA: statusMove(S(`same-turn-${label}`), 3), sideB: attack(100) });
      const t1 = await submitTurnAction(battle.id, { type: "move", text: "hex" }, cyclingRng([0.9999, 0.25, 0.9999]));
      statusSpy.mockRestore();
      capSpy.mockRestore();
      spy.mockRestore();
      return 200 - t1.sideA.fighters[0].currentHp;
    };

    const baseline = await run("none", []);
    const weakened = await run("weak", [{ kind: "attack_modifier", magnitude: -50 }]);
    expect(baseline).toBeGreaterThan(0);
    expect(weakened).toBe(Math.round(baseline / 2));
  });

  it("a skip condition the first mover inflicts can stop the second mover acting that same turn", async () => {
    const teamA = await makeTeam("same-turn-skip-a", 200, 60);
    const teamB = await makeTeam("same-turn-skip-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0, "bane", [{ kind: "skip_turn", magnitude: 100 }]);
    const spy = mockReferee({ sideA: statusMove(S("spored"), 2), sideB: attack(50, "maxHp") });

    const t1 = await submitTurnAction(battle.id, { type: "move", text: "spore" });
    const events = allEvents(t1);
    const kinds = events.map((e) => e.kind);
    // B's move was judged along with A's, but it never happened: the spores
    // landed first. Its skip beat comes after A's move, and B dealt nothing.
    const skipped = events.find((e) => e.kind === "skipped");
    expect(skipped?.side).toBe("B");
    expect(skipped?.text).toContain(S("spored"));
    expect(kinds.indexOf("skipped")).toBeGreaterThan(kinds.indexOf("status_applied"));
    expect(kinds.filter((k) => k === "move")).toHaveLength(1);
    expect(t1.sideA.fighters[0].currentHp).toBe(200);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("immunity blocks a damaging attack and every condition it would have inflicted, but not the mover's own costs", async () => {
    const teamA = await makeTeam("immune-a", 200, 60);
    const teamB = await makeTeam("immune-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(100);
    let statusSpy = mockStatusTraits(0, "boon", [{ kind: "immunity", magnitude: 100 }]);
    // A makes itself immune on turn 1.
    const spy = mockReferee({
      sideA: {
        opponent: { damage: null, statusAdded: [], statusRemoved: [] },
        self: { damage: null, heal: null, statusAdded: [{ name: S("immune"), duration: 3 }], statusRemoved: [] },
      },
      sideB: null,
    });
    await submitTurnAction(battle.id, { type: "move", text: "phase out" });

    // Turn 2: B hits A hard, tries to bruise it, and winds itself doing so.
    statusSpy.mockRestore();
    statusSpy = mockStatusTraits(0, "bane", []);
    spy.mockResolvedValue({
      ok: true,
      data: {
        sideA: null,
        sideB: {
          opponent: { damage: { percent: 100, of: "capability" }, statusAdded: [{ name: S("bruised"), duration: 3 }], statusRemoved: [] },
          self: { damage: null, heal: null, statusAdded: [{ name: S("winded"), duration: 3 }], statusRemoved: [] },
        },
      },
    });
    const t2 = await submitTurnAction(battle.id, { type: "move", text: "phase out" }, cyclingRng([0.9999, 0.25, 0.9999]));

    expect(t2.sideA.fighters[0].currentHp).toBe(200);
    expect(t2.sideA.fighters[0].statuses.map((s) => s.name)).toEqual([S("immune")]);
    expect(t2.sideB.fighters[0].statuses.map((s) => s.name)).toEqual([S("winded")]);
    const events = t2.batches[t2.batches.length - 1].events;
    const blocked = events.find((e) => e.kind === "blocked");
    expect(blocked?.target).toBe("A");
    expect(blocked?.text).toContain(S("immune"));
    expect(events.some((e) => e.kind === "damage")).toBe(false);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("immunity does not block a move that deals no damage", async () => {
    const teamA = await makeTeam("immune-status-a", 200, 60);
    const teamB = await makeTeam("immune-status-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(MAX_CAPABILITY);
    let statusSpy = mockStatusTraits(0, "boon", [{ kind: "immunity", magnitude: 100 }]);
    const spy = mockReferee({
      sideA: {
        opponent: { damage: null, statusAdded: [], statusRemoved: [] },
        self: { damage: null, heal: null, statusAdded: [{ name: S("invulnerable"), duration: 3 }], statusRemoved: [] },
      },
      sideB: null,
    });
    await submitTurnAction(battle.id, { type: "move", text: "phase out" });

    statusSpy.mockRestore();
    statusSpy = mockStatusTraits(0, "bane", []);
    spy.mockResolvedValue({ ok: true, data: { sideA: null, sideB: statusMove(S("cursed"), 3) } });
    const t2 = await submitTurnAction(battle.id, { type: "move", text: "phase out" });

    expect(t2.sideA.fighters[0].statuses.map((s) => s.name)).toEqual([S("invulnerable"), S("cursed")]);
    expect(t2.batches[t2.batches.length - 1].events.some((e) => e.kind === "blocked")).toBe(false);

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("a goofiness modifier on the target makes hits on it goofier in goofy mode and does nothing otherwise", async () => {
    const run = async (label: string, goofyMode: boolean, effects: StatusEffectSpec[]) => {
      const teamA = await makeTeam(`goof-${label}-a`, 200, 60);
      const teamB = await makeTeam(`goof-${label}-b`, 200, 40);
      const battle = await aiBattle(teamA, teamB, goofyMode);
      // A perfectly serious move: goofiness 0 is halved in goofy mode.
      const capSpy = mockMoveStats(100, 0, 0);
      const statusSpy = mockStatusTraits(0, "bane", effects);
      const spy = mockReferee({ sideA: statusMove(S(`goof-${label}`), 3), sideB: null });
      await submitTurnAction(battle.id, { type: "move", text: S("poop throw") });
      spy.mockResolvedValue({ ok: true, data: { sideA: attack(100), sideB: null } });
      const t2 = await submitTurnAction(battle.id, { type: "move", text: S("poop throw") }, cyclingRng([0.9999, 0.25, 0.9999]));
      statusSpy.mockRestore();
      capSpy.mockRestore();
      spy.mockRestore();
      return 200 - t2.sideB.fighters[0].currentHp;
    };
    const stinky: StatusEffectSpec[] = [{ kind: "goofiness_modifier", magnitude: 60 }];

    const goofyPlain = await run("goofy-plain", true, []);
    const goofyStinky = await run("goofy-stinky", true, stinky);
    expect(goofyPlain).toBeGreaterThan(0);
    expect(goofyStinky).toBeGreaterThan(goofyPlain);

    const normalPlain = await run("normal-plain", false, []);
    const normalStinky = await run("normal-stinky", false, stinky);
    expect(normalStinky).toBe(normalPlain);
    // The modifier only ever helps the attacker of a stinky target; it never
    // touches damage in a normal battle.
    expect(normalPlain).toBeGreaterThan(goofyPlain);
  });

  it("a crit modifier on the mover adds to its moves' critical-hit chance", async () => {
    const run = async (label: string, effects: StatusEffectSpec[]) => {
      const teamA = await makeTeam(`crit-${label}-a`, 200, 60);
      const teamB = await makeTeam(`crit-${label}-b`, 200, 40);
      const battle = await aiBattle(teamA, teamB);
      // A coin-flip crit rate: the fixed roll below just misses it, so only a
      // modifier pushing it to 100 can produce a crit.
      const capSpy = mockMoveStats(100, 50, 0);
      const statusSpy = mockStatusTraits(0, "boon", effects);
      // A buffs itself on turn 1, then attacks on turn 2.
      const spy = mockReferee({
        sideA: {
          opponent: { damage: null, statusAdded: [], statusRemoved: [] },
          self: { damage: null, heal: null, statusAdded: [{ name: S(`crit-${label}`), duration: 3 }], statusRemoved: [] },
        },
        sideB: null,
      });
      await submitTurnAction(battle.id, { type: "move", text: S("take aim") });
      spy.mockResolvedValue({ ok: true, data: { sideA: attack(100), sideB: null } });
      // The third rng value is the crit roll: 99.99 only passes a 100% chance.
      const t2 = await submitTurnAction(battle.id, { type: "move", text: S("take aim") }, cyclingRng([0.9999, 0.25, 0.9999]));
      statusSpy.mockRestore();
      capSpy.mockRestore();
      spy.mockRestore();
      const events = t2.batches[t2.batches.length - 1].events;
      return { damage: 200 - t2.sideB.fighters[0].currentHp, crit: events.some((e) => e.text === "A critical hit!") };
    };

    const plain = await run("plain", []);
    const keen = await run("keen", [{ kind: "crit_modifier", magnitude: 50 }]);
    expect(plain.crit).toBe(false);
    expect(keen.crit).toBe(true);
    expect(keen.damage).toBeGreaterThan(plain.damage);
  });

  it("defense modifiers on the target scale the damage it takes", async () => {
    const teamA = await makeTeam("def-a", 200, 60);
    const teamB = await makeTeam("def-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(100);
    const statusSpy = mockStatusTraits(0, "boon", [{ kind: "defense_modifier", magnitude: 50 }]);
    // A shields itself on turn 1, then both attack on turn 2.
    const spy = mockReferee({
      sideA: {
        opponent: { damage: null, statusAdded: [], statusRemoved: [] },
        self: { damage: null, heal: null, statusAdded: [{ name: S("warded"), duration: 3 }], statusRemoved: [] },
      },
      sideB: null,
    });
    await submitTurnAction(battle.id, { type: "move", text: "ward" });
    spy.mockResolvedValue({ ok: true, data: { sideA: attack(100), sideB: attack(100) } });
    const t2 = await submitTurnAction(battle.id, { type: "move", text: "ward" }, cyclingRng([0.9999, 0.25, 0.9999]));
    const takenByA = 200 - t2.sideA.fighters[0].currentHp;
    const takenByB = 200 - t2.sideB.fighters[0].currentHp;
    expect(takenByA).toBe(Math.round(takenByB / 2));

    statusSpy.mockRestore();
    capSpy.mockRestore();
    spy.mockRestore();
  });
});

describe("feedback", () => {
  it("captures the referee's input and answer for every turn it judges", async () => {
    const teamA = await makeTeam("ctx-a", 100, 60);
    const teamB = await makeTeam("ctx-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(77);
    const spy = mockReferee({ sideA: attack(40), sideB: attack(30) });

    await submitTurnAction(battle.id, { type: "move", text: "headbutt" });

    const row = await prisma.battleTurnContext.findUnique({
      where: { battleId_turnNumber: { battleId: battle.id, turnNumber: 1 } },
    });
    expect(row).not.toBeNull();
    const context = JSON.parse(row!.contextJson);
    // The capability the engine used is in here and nowhere else: it is
    // deliberately withheld from the prompt, so without this a complaint
    // about a weak hit cannot be explained after the fact.
    expect(context.sideA.action).toEqual({ moveText: "headbutt", capability: 77 });
    expect(context.sideA.fighter.name).toBe(teamA[0].name);
    expect(row!.promptHash).toMatch(/^[0-9a-f]{12}$/);
    expect(JSON.parse(row!.outcomeJson).sideA.opponent.damage.percent).toBe(40);

    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("records a failed referee call rather than losing the turn's context", async () => {
    const teamA = await makeTeam("ctx-fail-a", 100, 60);
    const teamB = await makeTeam("ctx-fail-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    const spy = vi
      .spyOn(MockLLM.prototype, "resolveTurn")
      .mockResolvedValue({ ok: false, reason: "no_tool_call" });

    await submitTurnAction(battle.id, { type: "move", text: "headbutt" });
    const row = await prisma.battleTurnContext.findUnique({
      where: { battleId_turnNumber: { battleId: battle.id, turnNumber: 1 } },
    });
    expect(JSON.parse(row!.outcomeJson)).toEqual({ failed: "no_tool_call" });

    spy.mockRestore();
  });

  it("pins a comment to one beat, copying its text, and refuses a second from the same side", async () => {
    const teamA = await makeTeam("fb-a", 100, 60);
    const teamB = await makeTeam("fb-b", 100, 40);
    const { battle } = await createBattle({ teamA: ids(teamA), mode: "pvp", nameA: "Ada" });
    const { token: tokenB } = await joinBattle(battle.id, { teamB: ids(teamB) });
    const capSpy = mockMoveStats(60);
    const spy = mockReferee({ sideA: attack(40), sideB: attack(30) });
    await submitAction(battle.id, "A", { type: "move", text: "jab" });
    await submitAction(battle.id, "B", { type: "move", text: "poke" });

    const state = await getBattleState(battle.id, { token: tokenB });
    const batch = state.history[state.history.length - 1];
    const beatIndex = batch.events.findIndex((e) => e.kind === "damage");
    expect(beatIndex).toBeGreaterThanOrEqual(0);

    expect(await addFeedback({ battleId: battle.id, batchId: batch.id, beatIndex, side: "B", comment: "  too much  " })).toEqual({ ok: true });
    // One comment per beat per side; the other side and spectators are free.
    expect(await addFeedback({ battleId: battle.id, batchId: batch.id, beatIndex, side: "B", comment: "again" })).toEqual({
      ok: false,
      reason: "already_commented",
    });
    expect(await addFeedback({ battleId: battle.id, batchId: batch.id, beatIndex, side: "A", comment: "seems fine" })).toEqual({ ok: true });
    expect(await addFeedback({ battleId: battle.id, batchId: batch.id, beatIndex, side: null, comment: "watching" })).toEqual({ ok: true });

    expect(await addFeedback({ battleId: battle.id, batchId: batch.id, beatIndex: 999, side: null, comment: "x" })).toEqual({
      ok: false,
      reason: "invalid_beat",
    });
    expect(await addFeedback({ battleId: battle.id, batchId: batch.id, beatIndex, side: null, comment: "   " })).toEqual({
      ok: false,
      reason: "empty_comment",
    });

    const stored = await prisma.battleFeedback.findFirst({ where: { battleId: battle.id, side: "B" } });
    expect(stored?.comment).toBe("too much");
    expect(stored?.beatText).toBe(batch.events[beatIndex].text);
    expect(stored?.turnNumber).toBe(batch.turnNumber);

    // Each side is told which beats it has commented on, and nobody else's.
    const asB = await getBattleState(battle.id, { token: tokenB });
    expect(asB.commented[batch.id]).toEqual([beatIndex]);
    expect((await getBattleState(battle.id)).commented).toEqual({});

    // The read side joins a comment back to the judgment that produced it.
    const withContext = (await listFeedbackWithContext(20)).find((f) => f.battleId === battle.id && f.side === "B");
    expect(withContext?.comment).toBe("too much");
    expect(withContext?.context?.sideA.action?.capability).toBe(60);
    expect(withContext?.model).toBe("claude-haiku-5-5");

    capSpy.mockRestore();
    spy.mockRestore();
  });
});

describe("two-player battles", () => {
  it("waits for the second player, then starts when they join", async () => {
    const teamA = await makeTeam("pvp-join-a", 100, 60);
    const teamB = await makeTeam("pvp-join-b", 100, 40);
    const { battle, token: tokenA } = await createBattle({ teamA: ids(teamA), mode: "pvp", nameA: "Ada" });

    const waiting = await getBattleState(battle.id, { token: tokenA });
    expect(waiting.status).toBe("waiting_for_opponent");
    expect(waiting.mode).toBe("pvp");
    expect(waiting.you).toBe("A");
    expect(waiting.sideB.fighters).toEqual([]);
    await expect(submitAction(battle.id, "A", { type: "move", text: "wait" })).rejects.toMatchObject({
      code: "not_started",
    } satisfies Partial<BattleEngineError>);

    const { token: tokenB } = await joinBattle(battle.id, { teamB: ids(teamB), nameB: "Bob" });
    const started = await getBattleState(battle.id, { token: tokenB });
    expect(started.status).toBe("in_progress");
    expect(started.you).toBe("B");
    expect(started.names).toEqual({ A: "Ada", B: "Bob" });
    expect(started.sideB.fighters).toHaveLength(TEAM_SIZE);

    // A spectator with no token controls nothing; a second joiner is refused.
    expect((await getBattleState(battle.id)).you).toBeNull();
    await expect(joinBattle(battle.id, { teamB: ids(teamB) })).rejects.toMatchObject({
      code: "already_joined",
    } satisfies Partial<BattleEngineError>);
  });

  it("hands out the link before anyone drafts: seats first, teams in the lobby, start when both are in", async () => {
    const teamA = await makeTeam("pvp-lobby-a", 100, 60);
    const teamB = await makeTeam("pvp-lobby-b", 100, 40);
    const { battle, token: tokenA } = await createBattle({ mode: "pvp", nameA: "Ada" });

    const fresh = await getBattleState(battle.id, { token: tokenA });
    expect(fresh.status).toBe("waiting_for_opponent");
    expect(fresh.joined).toEqual({ A: true, B: false });
    expect(fresh.sideA.fighters).toEqual([]);

    // The joiner takes the seat before the creator has picked a team.
    const { token: tokenB } = await joinBattle(battle.id, { nameB: "Bob" });
    const seated = await getBattleState(battle.id, { token: tokenB });
    expect(seated.status).toBe("waiting_for_opponent");
    expect(seated.joined).toEqual({ A: true, B: true });
    expect(seated.you).toBe("B");

    // Either order works; the battle starts on the second team.
    await submitTeam(battle.id, "B", ids(teamB));
    expect((await getBattleState(battle.id)).status).toBe("waiting_for_opponent");
    await submitTeam(battle.id, "A", ids(teamA));
    const started = await getBattleState(battle.id, { token: tokenA });
    expect(started.status).toBe("in_progress");
    expect(started.sideA.fighters).toHaveLength(TEAM_SIZE);
    expect(started.sideB.fighters).toHaveLength(TEAM_SIZE);

    // A team is set once, and not after the battle has begun.
    await expect(submitTeam(battle.id, "A", ids(teamA))).rejects.toMatchObject({
      code: "battle_started",
    } satisfies Partial<BattleEngineError>);
  });

  it("refuses a second team for a side that already drafted", async () => {
    const teamA = await makeTeam("pvp-twice-a", 100, 60);
    const { battle } = await createBattle({ mode: "pvp" });
    await submitTeam(battle.id, "A", ids(teamA));
    await expect(submitTeam(battle.id, "A", ids(teamA))).rejects.toMatchObject({
      code: "team_already_set",
    } satisfies Partial<BattleEngineError>);
  });

  it("holds the first action until the other side chooses, then resolves once", async () => {
    const teamA = await makeTeam("pvp-turn-a", 100, 60);
    const teamB = await makeTeam("pvp-turn-b", 100, 40);
    const { battle } = await createBattle({ teamA: ids(teamA), mode: "pvp" });
    await joinBattle(battle.id, { teamB: ids(teamB) });

    const capSpy = mockMoveStats(50);
    const spy = mockReferee({ sideA: attack(50), sideB: attack(50) });

    const afterA = await submitAction(battle.id, "A", { type: "move", text: "jab" });
    expect(afterA.turnNumber).toBe(0);
    expect(afterA.pending).toEqual({ A: true, B: false });
    expect(afterA.batches).toEqual([]);
    expect(spy).not.toHaveBeenCalled();

    const afterB = await submitAction(battle.id, "B", { type: "move", text: "poke" });
    expect(afterB.turnNumber).toBe(1);
    expect(afterB.pending).toEqual({ A: false, B: false });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(afterB.sideA.fighters[0].currentHp).toBeLessThan(100);
    expect(afterB.sideB.fighters[0].currentHp).toBeLessThan(100);

    // Both players read the same beats back: the batch is persisted and the
    // cursor hands out only what a client has not seen.
    const fromA = await getBattleState(battle.id, { afterBatchId: 0 });
    expect(fromA.batches).toHaveLength(1);
    expect(fromA.batches[0].events.filter((e) => e.kind === "move")).toHaveLength(2);
    const caughtUp = await getBattleState(battle.id, { afterBatchId: fromA.latestBatchId });
    expect(caughtUp.batches).toEqual([]);

    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("lets a side replace a fainted fighter for free while the other side's choice stays pending", async () => {
    const teamA = await makeTeam("pvp-faint-a", 20, 60);
    const teamB = await makeTeam("pvp-faint-b", 100, 40);
    const { battle } = await createBattle({ teamA: ids(teamA), mode: "pvp" });
    await joinBattle(battle.id, { teamB: ids(teamB) });

    const spy = mockReferee({ sideA: attack(1, "maxHp"), sideB: LETHAL() });
    await submitAction(battle.id, "A", { type: "move", text: "jab" });
    const t1 = await submitAction(battle.id, "B", { type: "move", text: "smash" });
    expect(t1.sideA.needsSwitch).toBe(true);

    // B picks its next move first; A must still replace its fighter.
    const bPending = await submitAction(battle.id, "B", { type: "move", text: "smash" });
    expect(bPending.pending).toEqual({ A: false, B: true });
    await expect(submitAction(battle.id, "A", { type: "move", text: "jab" })).rejects.toMatchObject({
      code: "must_switch",
    } satisfies Partial<BattleEngineError>);

    const replaced = await submitAction(battle.id, "A", { type: "switch", toSlot: 1 });
    expect(replaced.turnNumber).toBe(1);
    expect(replaced.sideA.activeSlot).toBe(1);
    expect(replaced.pending).toEqual({ A: false, B: true });

    // Now A chooses, and the held action from B resolves against the newcomer.
    spy.mockResolvedValue({ ok: true, data: { sideA: attack(1, "maxHp"), sideB: attack(10, "maxHp") } });
    const t2 = await submitAction(battle.id, "A", { type: "move", text: "jab" });
    expect(t2.turnNumber).toBe(2);
    expect(t2.sideA.fighters[1].currentHp).toBeLessThan(20);

    spy.mockRestore();
  });
});

describe("knockouts", () => {
  it("announces a faint only after the move that caused it, never in the first mover's beats", async () => {
    // A is faster and survives its own move; B's attack then knocks A out.
    const teamA = await makeTeam("faint-order-a", 20, 60);
    const teamB = await makeTeam("faint-order-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    const spy = mockReferee({ sideA: attack(5, "maxHp"), sideB: LETHAL() });

    const state = await submitTurnAction(battle.id, { type: "move", text: "jab" });
    const kinds = allEvents(state).map((e) => e.kind);
    const secondMove = kinds.indexOf("move", 1);
    expect(kinds.indexOf("faint")).toBeGreaterThan(secondMove);
    // And the first mover's HP snapshot on its own beats is still full.
    expect(allEvents(state)[0].activeHp.A).toBe(20);

    spy.mockRestore();
  });

  it("never reports more damage than the target had left", async () => {
    const teamA = await makeTeam("overkill-a", 100, 60);
    const teamB = await makeTeam("overkill-b", 30, 40);
    const battle = await aiBattle(teamA, teamB);
    await prisma.battleFighter.updateMany({ where: { battleId: battle.id, side: "B", slot: 0 }, data: { currentHp: 7 } });
    const spy = mockReferee({ sideA: LETHAL(), sideB: null });

    const state = await submitTurnAction(battle.id, { type: "move", text: "smash" });
    const hit = allEvents(state).find((e) => e.kind === "damage" && e.text.includes("took"));
    expect(hit?.text).toContain("took 7 damage");
    const row = await prisma.battleLogEntry.findFirst({ where: { battleId: battle.id, actionType: "move" } });
    expect(row?.damageDealt).toBe(7);

    spy.mockRestore();
  });
});

describe("the field", () => {
  it("a move can set a field condition that the referee sees from the next turn and that expires on time", async () => {
    const teamA = await makeTeam("field-a", 200, 60);
    const teamB = await makeTeam("field-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const spy = mockReferee({
      sideA: { ...attack(0, "maxHp"), environment: { name: "raining", duration: 2 } },
      sideB: null,
    });

    const t1 = await submitTurnAction(battle.id, { type: "move", text: "rain dance" });
    expect(spy.mock.calls[0][0].environment).toBeNull();
    const setBeat = allEvents(t1).find((e) => e.kind === "environment");
    expect(setBeat?.text).toBe("It is now raining!");
    // The beat carries the field so the client can change the weather on it.
    expect(setBeat?.environment).toEqual({ name: "raining", turnsRemaining: 2 });
    expect(t1.environment).toEqual({ name: "raining", turnsRemaining: 2 });

    spy.mockResolvedValue({ ok: true, data: { sideA: attack(1, "maxHp"), sideB: null } });
    spy.mockClear();
    await submitTurnAction(battle.id, { type: "move", text: "water spout" });
    expect(spy.mock.calls[0][0].environment).toEqual({ name: "raining", turnsRemaining: 2 });

    spy.mockClear();
    const t3 = await submitTurnAction(battle.id, { type: "move", text: "water spout" });
    expect(spy.mock.calls[0][0].environment).toEqual({ name: "raining", turnsRemaining: 1 });
    const t3Events = t3.batches[t3.batches.length - 1].events;
    const kinds = t3Events.map((e) => e.kind);
    expect(kinds.indexOf("environment_expired")).toBeGreaterThan(kinds.lastIndexOf("move"));
    expect(t3Events.find((e) => e.kind === "environment_expired")?.environment).toBeNull();
    expect(t3.environment).toBeNull();

    // The field survives a switch, unlike a fighter's own conditions.
    spy.mockResolvedValue({
      ok: true,
      data: { sideA: { ...attack(0, "maxHp"), environment: { name: "dark", duration: 3 } }, sideB: null },
    });
    await submitTurnAction(battle.id, { type: "move", text: "eclipse" });
    const afterSwitch = await submitTurnAction(battle.id, { type: "switch", toSlot: 1 });
    expect(afterSwitch.environment?.name).toBe("dark");

    capSpy.mockRestore();
    spy.mockRestore();
  });

  it("picks an arena at creation and reports it", async () => {
    const teamA = await makeTeam("arena-a");
    const teamB = await makeTeam("arena-b");
    const battle = await aiBattle(teamA, teamB);
    const state = await getBattleState(battle.id);
    expect(typeof state.arena).toBe("string");
    expect(state.arena.length).toBeGreaterThan(0);
  });
});

describe("turn events", () => {
  it("emits beats in resolution order: wake-ups, first mover, second mover, expiries", async () => {
    const teamA = await makeTeam("events-a", 200, 60);
    const teamB = await makeTeam("events-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(MAX_CAPABILITY);
    const statusSpy = mockStatusTraits(0);
    const spy = mockReferee({
      // Side A is faster, so its beats must come first.
      sideA: {
        opponent: {
          damage: { percent: 20, of: "capability" },
          statusAdded: [{ name: S("chilled"), duration: 1 }],
          statusRemoved: [],
        },
        self: { damage: null, heal: null, statusAdded: [], statusRemoved: [] },
      },
      sideB: attack(10, "capability"),
    });

    const first = await submitTurnAction(battle.id, { type: "move", text: "frost jab" });
    const events = allEvents(first);
    const kinds = events.map((e) => e.kind);

    // The faster side's move opens the turn, and every beat of it lands before
    // the slower side's move begins.
    expect(kinds[0]).toBe("move");
    expect(events[0].side).toBe("A");
    const secondMoveAt = kinds.indexOf("move", 1);
    expect(secondMoveAt).toBeGreaterThan(0);
    expect(events[secondMoveAt].side).toBe("B");
    expect(kinds.slice(0, secondMoveAt).every((k) => k !== "status_expired")).toBe(true);
    // A damage beat names the fighter it happened to, not the one that swung.
    const hit = events.find((e) => e.kind === "damage");
    expect(hit?.side).toBe("A");
    expect(hit?.target).toBe("B");

    // A 1-turn condition applied on turn 1 is active on turn 2 and expires at
    // the END of turn 2 — after both sides have acted, never before. The move
    // must not reapply it this turn, or the reapplication would refresh it.
    spy.mockResolvedValue({
      ok: true,
      data: { sideA: attack(20, "capability"), sideB: attack(10, "capability") },
    });
    const second = await submitTurnAction(battle.id, { type: "move", text: "frost jab" });
    const secondKinds = second.batches[second.batches.length - 1].events.map((e) => e.kind);
    const expiredAt = secondKinds.indexOf("status_expired");
    expect(expiredAt).toBeGreaterThan(secondKinds.lastIndexOf("move"));

    spy.mockRestore();
    statusSpy.mockRestore();
    capSpy.mockRestore();
  });

  it("steps HP alongside the beats rather than jumping to the end state", async () => {
    const teamA = await makeTeam("events-hp-a", 200, 60);
    const teamB = await makeTeam("events-hp-b", 200, 40);
    const battle = await aiBattle(teamA, teamB);

    const capSpy = mockMoveStats(100);
    const spy = mockReferee({ sideA: attack(50, "capability"), sideB: attack(50, "capability") });

    const result = await submitTurnAction(battle.id, { type: "move", text: "attack" });
    const events = allEvents(result);

    // Side B still has full HP on the opening beat, and has taken damage by
    // the time the first mover's damage beat lands.
    expect(events[0].activeHp.B).toBe(200);
    const firstDamage = events.find((e) => e.kind === "damage");
    expect(firstDamage?.activeHp.B).toBeLessThan(200);
    // The final beat agrees with the settled state.
    const last = events[events.length - 1];
    expect(last.activeHp.A).toBe(result.sideA.fighters[0].currentHp);
    expect(last.activeHp.B).toBe(result.sideB.fighters[0].currentHp);

    spy.mockRestore();
    capSpy.mockRestore();
  });
});

describe("live stream fingerprint", () => {
  // updatedAt has millisecond resolution; a beat between writes keeps two
  // steps of a fast test from landing in the same millisecond.
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  it("changes on every step a viewer can see, and only then", async () => {
    const teamA = await makeTeam("ver-a", 100, 60);
    const teamB = await makeTeam("ver-b", 100, 40);
    const { battle } = await createBattle({ mode: "pvp", nameA: "Ada" });
    const seen = new Set<string>();
    const step = async () => {
      await tick();
      const version = await getBattleVersion(battle.id);
      expect(version).not.toBeNull();
      expect(seen.has(version!)).toBe(false);
      seen.add(version!);
    };

    await step(); // created
    expect(await getBattleVersion(battle.id)).toBe([...seen][0]); // idle: unchanged
    await joinBattle(battle.id, { nameB: "Bob" });
    await step();
    // The first team only writes fighter rows, not the Battle row.
    await submitTeam(battle.id, "A", ids(teamA));
    await step();
    await submitTeam(battle.id, "B", ids(teamB));
    await step();

    const capSpy = mockMoveStats(50);
    const spy = mockReferee({ sideA: attack(10), sideB: attack(10) });
    await submitAction(battle.id, "A", { type: "move", text: "jab" });
    await step(); // A's choice is pending
    await submitAction(battle.id, "B", { type: "move", text: "poke" });
    await step(); // the turn resolved
    capSpy.mockRestore();
    spy.mockRestore();

    expect(await getBattleVersion("no-such-battle")).toBeNull();
  });

  it("stamps each batch with its server time so viewers can start it together", async () => {
    const teamA = await makeTeam("ver-time-a", 100, 60);
    const teamB = await makeTeam("ver-time-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);
    const capSpy = mockMoveStats(50);
    const spy = mockReferee({ sideA: attack(10), sideB: attack(10) });
    const before = Date.now();
    const state = await submitTurnAction(battle.id, { type: "move", text: "jab" });
    expect(state.batches.length).toBeGreaterThan(0);
    for (const batch of state.batches) {
      expect(batch.createdAt).toBeGreaterThanOrEqual(before - 1000);
      expect(batch.createdAt).toBeLessThanOrEqual(state.serverTime);
    }
    capSpy.mockRestore();
    spy.mockRestore();
  });
});

describe("general feedback", () => {
  it("records where it was sent from, and the battle's turn when it came from one", async () => {
    const teamA = await makeTeam("gfb-a", 100, 60);
    const teamB = await makeTeam("gfb-b", 100, 40);
    const battle = await aiBattle(teamA, teamB);

    const tag = `gfb-${RUN_ID}`;
    expect(await addGeneralFeedback({ comment: `  ${tag} love it  `, page: "/", battleId: null, side: null })).toEqual({ ok: true });
    expect(
      await addGeneralFeedback({ comment: `${tag} too slow`, page: `/battle/${battle.id}`, battleId: battle.id, side: "A" })
    ).toEqual({ ok: true });
    // A battle id that names nothing is dropped, and its side with it.
    await addGeneralFeedback({ comment: `${tag} ghost`, page: "/battle/nope", battleId: "nope", side: "B" });
    expect(await addGeneralFeedback({ comment: "   ", page: "/", battleId: null, side: null })).toEqual({
      ok: false,
      reason: "empty_comment",
    });

    const rows = await prisma.generalFeedback.findMany({ where: { comment: { contains: tag } }, orderBy: { id: "asc" } });
    expect(rows.map((r) => [r.comment, r.battleId, r.side, r.turnNumber])).toEqual([
      [`${tag} love it`, null, null, null],
      [`${tag} too slow`, battle.id, "A", 0],
      [`${tag} ghost`, null, null, null],
    ]);
  });
});

describe("stale choices", () => {
  it("refuses a second choice for the same turn, and a choice made on a board that has moved on", async () => {
    const teamA = await makeTeam("stale-a", 100, 60);
    const teamB = await makeTeam("stale-b", 100, 40);
    const { battle } = await createBattle({ teamA: ids(teamA), mode: "pvp" });
    await joinBattle(battle.id, { teamB: ids(teamB) });
    const capSpy = mockMoveStats(50);
    const spy = mockReferee({ sideA: attack(10), sideB: attack(10) });

    await submitAction(battle.id, "A", { type: "move", text: "jab" }, Math.random, { forTurn: 0 });
    // The buttons came back up (a stale view) and A picked again: refused,
    // and A's first choice stands.
    await expect(
      submitAction(battle.id, "A", { type: "move", text: "uppercut" }, Math.random, { forTurn: 0 })
    ).rejects.toMatchObject({ code: "already_chosen" } satisfies Partial<BattleEngineError>);

    await submitAction(battle.id, "B", { type: "move", text: "poke" }, Math.random, { forTurn: 0 });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].sideA.action?.moveText).toBe("jab");

    // The turn resolved; a click from a board still showing turn 0 must not
    // become turn 1's move.
    await expect(
      submitAction(battle.id, "A", { type: "move", text: "uppercut" }, Math.random, { forTurn: 0 })
    ).rejects.toMatchObject({ code: "stale_turn" } satisfies Partial<BattleEngineError>);
    expect((await getBattleState(battle.id)).pending).toEqual({ A: false, B: false });

    capSpy.mockRestore();
    spy.mockRestore();
  });
});
