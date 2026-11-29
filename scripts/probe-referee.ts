// Runs a handful of canonical matchups through the real referee and prints
// what it reports, so a prompt edit can be sanity-checked in seconds. Costs a
// few thousand input tokens per scenario (cached after the first).
//
//   npm run probe-referee
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();
import Anthropic from "@anthropic-ai/sdk";
import { resolveTurn } from "../src/lib/llm/battle-agent";
import type { TurnResolutionContext } from "../src/lib/llm/types";

const side = (
  name: string,
  moveText: string | null,
  statuses: TurnResolutionContext["sideA"]["fighter"]["statuses"] = []
) => ({ fighter: { name, statuses }, action: moveText ? { moveText, capability: 0 } : null });

const SCENARIOS: { label: string; context: TurnResolutionContext }[] = [
  {
    label: "jaguar bite vs donut / donut thunderbolt vs jaguar (unsuited attacker must not be marked down)",
    context: { turnNumber: 1, environment: null, firstMover: "A", sideA: side("jaguar", "bite"), sideB: side("donut", "thunderbolt") },
  },
  {
    label: "fatigued jaguar bite vs soaked donut (engine numbers must not be double-counted)",
    context: {
      turnNumber: 3,
      environment: null,
      firstMover: "A",
      sideA: side("jaguar", "colossal swing", [{ name: "fatigued", turnsRemaining: 1, effects: [{ kind: "attack_modifier", magnitude: -25 }], valence: "bane", clearChance: 0 }]),
      sideB: side("donut", "thunderbolt", [{ name: "soaked", turnsRemaining: 2, effects: [{ kind: "defense_modifier", magnitude: -15 }], valence: "bane", clearChance: 0 }]),
    },
  },
  {
    label: "sleep powder vs hiker / hiker rest (status move = 0 damage, rest heals self)",
    context: { turnNumber: 1, environment: null, firstMover: "A", sideA: side("octopus", "sleep powder"), sideB: side("hiker", "rest") },
  },
  {
    label: "garden gnome Garden's Blessing vs jaguar (benefit must land on self)",
    context: { turnNumber: 2, environment: null, firstMover: "B", sideA: side("garden gnome", "Garden's Blessing"), sideB: side("jaguar", "pounce") },
  },
  {
    label: "whale rain dance vs jaguar (field move sets environment, no damage)",
    context: { turnNumber: 1, environment: null, firstMover: "A", sideA: side("whale", "rain dance"), sideB: side("jaguar", "bite") },
  },
  {
    label: "whale water spout vs jaguar in the rain (field lifts the water move, does not re-set it)",
    context: {
      turnNumber: 2,
      environment: { name: "raining", turnsRemaining: 3 },
      firstMover: "A",
      sideA: side("whale", "water spout"),
      sideB: side("jaguar", "fire breath"),
    },
  },
  {
    label: "jaguar bite vs tank (wrong material)",
    context: { turnNumber: 1, environment: null, firstMover: "A", sideA: side("jaguar", "bite"), sideB: side("tank", null) },
  },
];

async function main() {
  const client = new Anthropic();
  for (const { label, context } of SCENARIOS) {
    const result = await resolveTurn(client, context);
    console.log(`\n## ${label}`);
    console.log(JSON.stringify(result, null, 1));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
