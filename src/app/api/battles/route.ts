import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { createBattle } from "@/lib/battle-engine";
import { TEAM_SIZE } from "@/lib/constants";

function sampleTeam<T>(items: T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const playerFighterIds = body?.playerFighterIds;
  const goofyMode = body?.goofyMode === true;
  if (
    !Array.isArray(playerFighterIds) ||
    playerFighterIds.length !== TEAM_SIZE ||
    !playerFighterIds.every((id) => typeof id === "number") ||
    new Set(playerFighterIds).size !== TEAM_SIZE
  ) {
    return NextResponse.json(
      { error: `playerFighterIds must be ${TEAM_SIZE} distinct fighter ids` },
      { status: 400 }
    );
  }

  const pool = await prisma.draftPoolEntry.findMany({ select: { fighterId: true } });
  if (pool.length < TEAM_SIZE) {
    return NextResponse.json({ error: "draft pool is too small" }, { status: 503 });
  }
  const aiFighterIds = sampleTeam(pool.map((p) => p.fighterId), TEAM_SIZE);

  const battle = await createBattle(playerFighterIds, aiFighterIds, goofyMode);
  return NextResponse.json({ battleId: battle.id }, { status: 201 });
}
