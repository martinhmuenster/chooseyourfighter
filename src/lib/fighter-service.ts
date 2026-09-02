import type { Fighter } from "@prisma/client";
import { prisma } from "./db";
import { getLLMProvider } from "./llm";
import { isDev } from "./utils";
import { getOrCreateMoveCapability } from "./move-service";

export function normalizeFighterName(raw: string): string {
  return raw.toLowerCase().trim().replace(/\s+/g, " ");
}

export type FighterLookupResult =
  | { found: true; fighter: Fighter; source: "cache" | "llm" }
  | { found: false; reason: "invalid_name" | "llm_rejected" };

export async function getOrCreateFighter(rawName: string): Promise<FighterLookupResult> {
  const normalizedName = normalizeFighterName(rawName);
  if (!normalizedName) return { found: false, reason: "invalid_name" };

  const cached = await prisma.fighter.findUnique({ where: { normalizedName } });
  if (cached) {
    if (isDev) console.log(`[chooseyourfighter] fighter "${normalizedName}" — found in cache`);
    return { found: true, fighter: cached, source: "cache" };
  }

  if (isDev) console.log(`[chooseyourfighter] fighter "${normalizedName}" — not found, calling LLM`);

  const llm = getLLMProvider();
  const result = await llm.generateFighterStats(rawName.trim());
  if (!result.ok) {
    if (isDev) console.log(`[chooseyourfighter] fighter "${normalizedName}" — LLM rejected (${result.reason})`);
    return { found: false, reason: "llm_rejected" };
  }

  const created = await prisma.fighter.create({
    data: {
      name: rawName.trim(),
      normalizedName,
      hp: result.data.hp,
      speed: result.data.speed,
      emoji: result.data.emoji,
    },
  });

  await seedStarterMoves(created);

  return { found: true, fighter: created, source: "llm" };
}

// Pre-populate a brand-new fighter's move-capability table with a few
// LLM-suggested starting moves, so it has real moves to draw presets from
// immediately rather than only the generic fallback. Soft-fails: a fighter
// is still usable with zero starter moves if this call fails.
async function seedStarterMoves(fighter: Fighter): Promise<void> {
  const llm = getLLMProvider();
  const suggestions = await llm.suggestStarterMoves({
    name: fighter.name,
    hp: fighter.hp,
    speed: fighter.speed,
  });
  if (!suggestions.ok) {
    if (isDev) {
      console.log(
        `[chooseyourfighter] fighter "${fighter.normalizedName}" — starter move suggestion failed (${suggestions.reason}), no starter moves seeded`
      );
    }
    return;
  }

  for (const moveName of suggestions.data) {
    await getOrCreateMoveCapability(fighter.id, moveName);
  }
}
