// Asks the real model to profile a fighter and prints the SeedFighter entry
// to paste into prisma/seed-data.ts, so the seed stays real model output.
//
//   npx ts-node --compiler-options '{"module":"CommonJS"}' scripts/capture-seed-fighter.ts "whale" "cockroach"
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();
import { ClaudeLLM } from "../src/lib/llm/claude";

async function main() {
  const llm = new ClaudeLLM();
  for (const name of process.argv.slice(2)) {
    const profile = await llm.generateFighterProfile(name);
    if (!profile.ok) throw new Error(`profile failed for ${name}: ${profile.reason}`);
    const { hp, speed, emoji, starterMoves } = profile.data;
    const moves = await Promise.all(
      starterMoves.map(async (text) => {
        const [traits, cap] = await Promise.all([
          llm.judgeMoveTraits(text),
          llm.judgeMoveCapability({ name, hp, speed }, text),
        ]);
        if (!traits.ok || !cap.ok) throw new Error(`move failed for ${name}/${text}`);
        return `      { text: ${JSON.stringify(text)}, capability: ${cap.data.capability}, criticalHitRate: ${traits.data.criticalHitRate}, goofiness: ${traits.data.goofiness} },`;
      })
    );
    console.log(`  {\n    name: ${JSON.stringify(name)},\n    hp: ${hp},\n    speed: ${speed},\n    emoji: ${JSON.stringify(emoji)},\n    moves: [\n${moves.join("\n")}\n    ],\n  },`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
