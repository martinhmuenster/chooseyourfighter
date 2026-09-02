import type { FighterMove, Move } from "@prisma/client";
import { prisma } from "./db";
import { getLLMProvider } from "./llm";
import { isDev } from "./utils";
import { PRESET_MOVE_COUNT } from "./constants";

// Fallback only — every fighter created since the starter-moveset feature
// landed has real LLM-suggested moves from birth, so this only matters for
// a fighter whose starter-move generation failed at creation time.
export const DEFAULT_GENERIC_MOVES = ["attack", "special move", "defend"];

export function normalizeMoveText(raw: string): string {
  return raw.toLowerCase().trim().replace(/\s+/g, " ");
}

export type CapabilityLookupResult =
  | {
      found: true;
      capability: FighterMove & { move: Move };
      source: "cache" | "llm";
    }
  | { found: false; reason: "invalid_move" | "fighter_not_found" };

// A move's intrinsic traits are judged once for the whole game, not once per
// fighter, so the twentieth fighter to use "bite" costs no LLM call and gets
// exactly the same critical rate and goofiness as the first.
export async function getOrCreateMove(rawMoveText: string): Promise<Move | null> {
  const normalizedText = normalizeMoveText(rawMoveText);
  if (!normalizedText) return null;

  const cached = await prisma.move.findUnique({ where: { normalizedText } });
  if (cached) return cached;

  if (isDev) console.log(`[chooseyourfighter] move "${normalizedText}" — no traits cached, calling LLM`);

  const llm = getLLMProvider();
  const traits = await llm.judgeMoveTraits(rawMoveText.trim());

  // A traits failure must not block the turn: fall back to the schema defaults
  // so the move is still playable and can be re-judged later.
  const data = traits.ok
    ? { criticalHitRate: traits.data.criticalHitRate, goofiness: traits.data.goofiness, reasoning: traits.data.reasoning }
    : {};

  // Two turns can race on the same brand-new move; whoever loses just reads
  // the row the winner wrote.
  return prisma.move
    .create({ data: { text: rawMoveText.trim(), normalizedText, ...data } })
    .catch(async () => {
      const existing = await prisma.move.findUnique({ where: { normalizedText } });
      if (!existing) throw new Error(`Failed to create or find move "${normalizedText}"`);
      return existing;
    });
}

export async function getOrCreateMoveCapability(
  fighterId: number,
  rawMoveText: string
): Promise<CapabilityLookupResult> {
  const move = await getOrCreateMove(rawMoveText);
  if (!move) return { found: false, reason: "invalid_move" };

  const cached = await prisma.fighterMove.findUnique({
    where: { fighterId_moveId: { fighterId, moveId: move.id } },
    include: { move: true },
  });
  if (cached) {
    if (isDev) console.log(`[chooseyourfighter] move "${move.normalizedText}" for fighter ${fighterId} — found in cache`);
    const bumped = await prisma.fighterMove.update({
      where: { id: cached.id },
      data: { lastUsedAt: new Date() },
      include: { move: true },
    });
    return { found: true, capability: bumped, source: "cache" };
  }

  const fighter = await prisma.fighter.findUnique({ where: { id: fighterId } });
  if (!fighter) return { found: false, reason: "fighter_not_found" };

  if (isDev) console.log(`[chooseyourfighter] move "${move.normalizedText}" for "${fighter.name}" — no capability cached, calling LLM`);

  const llm = getLLMProvider();
  const result = await llm.judgeMoveCapability(
    { name: fighter.name, hp: fighter.hp, speed: fighter.speed },
    move.text
  );
  if (!result.ok) return { found: false, reason: "invalid_move" };

  const created = await prisma.fighterMove.create({
    data: {
      fighterId,
      moveId: move.id,
      capability: result.data.capability,
      reasoning: result.data.reasoning,
    },
    include: { move: true },
  });
  return { found: true, capability: created, source: "llm" };
}

function sampleDistinct<T>(items: T[], count: number, rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

// PRESET_MOVE_COUNT random moves from this fighter's own discovered
// moveset (always non-empty for a fighter created with starter moves) —
// falls back to generic defaults only if the fighter has none at all.
export async function getPresetMoves(
  fighterId: number,
  count = PRESET_MOVE_COUNT,
  rng: () => number = Math.random
): Promise<string[]> {
  const known = await prisma.fighterMove.findMany({
    where: { fighterId },
    select: { move: { select: { text: true } } },
  });

  if (known.length === 0) return DEFAULT_GENERIC_MOVES.slice(0, count);
  return sampleDistinct(known.map((m) => m.move.text), count, rng);
}
