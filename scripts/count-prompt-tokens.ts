// Reports the token count of every prompt, and flags the referee's if its
// cacheable prefix has slipped below Haiku 4.5's 4096-token prompt-cache
// minimum — below that line the prompt silently stops caching and every turn
// pays full price. The prefix the cache sees is tools + system (in that
// order), so the referee is counted with its tool definition.
//
//   npm run count-tokens
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();
import Anthropic from "@anthropic-ai/sdk";
import { BATTLE_RESOLUTION_MODEL, BATTLE_RESOLUTION_SYSTEM_PROMPT } from "../src/lib/llm/battle-config";
import { RESOLVE_TURN_TOOL } from "../src/lib/llm/battle-agent";
import { FIGHTER_PROFILE_MODEL, FIGHTER_PROFILE_SYSTEM_PROMPT } from "../src/lib/llm/fighter-config";
import { MOVE_CAPABILITY_MODEL, MOVE_CAPABILITY_SYSTEM_PROMPT } from "../src/lib/llm/move-config";
import { MOVE_TRAITS_MODEL, MOVE_TRAITS_SYSTEM_PROMPT } from "../src/lib/llm/move-traits-config";
import { STATUS_TRAITS_MODEL, STATUS_TRAITS_SYSTEM_PROMPT } from "../src/lib/llm/status-config";

const HAIKU_CACHE_MINIMUM = 4096;

const PROMPTS: { name: string; model: string; text: string; tools?: Anthropic.Tool[]; cached: boolean }[] = [
  {
    name: "battle referee",
    model: BATTLE_RESOLUTION_MODEL,
    text: BATTLE_RESOLUTION_SYSTEM_PROMPT,
    tools: [RESOLVE_TURN_TOOL],
    cached: true,
  },
  { name: "fighter profile", model: FIGHTER_PROFILE_MODEL, text: FIGHTER_PROFILE_SYSTEM_PROMPT, cached: false },
  { name: "move capability", model: MOVE_CAPABILITY_MODEL, text: MOVE_CAPABILITY_SYSTEM_PROMPT, cached: false },
  { name: "move traits", model: MOVE_TRAITS_MODEL, text: MOVE_TRAITS_SYSTEM_PROMPT, cached: false },
  { name: "status traits", model: STATUS_TRAITS_MODEL, text: STATUS_TRAITS_SYSTEM_PROMPT, cached: false },
];

async function main() {
  const client = new Anthropic();
  let failed = false;
  for (const prompt of PROMPTS) {
    const { input_tokens } = await client.messages.countTokens({
      model: prompt.model,
      system: prompt.text,
      tools: prompt.tools,
      messages: [{ role: "user", content: "x" }],
    });
    let note = "";
    if (prompt.cached && input_tokens < HAIKU_CACHE_MINIMUM) {
      note = `  <-- BELOW the ${HAIKU_CACHE_MINIMUM}-token cache minimum; this prompt will not cache`;
      failed = true;
    }
    console.log(`${prompt.name.padEnd(18)} ${String(input_tokens).padStart(6)} tokens (${prompt.model})${note}`);
  }
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
