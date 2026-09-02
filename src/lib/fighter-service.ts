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

  // One call decides stats, emoji, and starter moves together.
  const result = await getLLMProvider().generateFighterProfile(rawName.trim());
  if (!result.ok) {
    if (isDev) console.log(`[chooseyourfighter] fighter "${normalizedName}" — LLM rejected (${result.reason})`);
    return { found: false, reason: "llm_rejected" };
  }

  const created = await prisma.fighter
    .create({
      data: {
        name: rawName.trim(),
        normalizedName,
        hp: result.data.hp,
        speed: result.data.speed,
        emoji: result.data.emoji,
      },
    })
    .catch(() => null);
  if (!created) {
    // Two players can name the same new fighter at once; the loser reads the
    // row the winner wrote and skips seeding.
    const existing = await prisma.fighter.findUnique({ where: { normalizedName } });
    if (!existing) return { found: false, reason: "llm_rejected" };
    return { found: true, fighter: existing, source: "cache" };
  }

  // Each starter move needs its traits and this fighter's capability at it —
  // independent judgments, so they run side by side. Soft-fails: a fighter is
  // still usable with zero starter moves.
  await Promise.all(result.data.starterMoves.map((move) => getOrCreateMoveCapability(created.id, move)));

  return { found: true, fighter: created, source: "llm" };
}
