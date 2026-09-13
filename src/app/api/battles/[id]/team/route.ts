import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { BattleEngineError, sideForToken, submitTeam } from "@/lib/battle-engine";
import { playerTokenFrom } from "@/lib/api-auth";
import { TEAM_SIZE } from "@/lib/constants";

// Body: { fighterIds: number[] }. A seated player's drafted team, for the side
// the x-player-token header speaks for. The battle starts once both are in.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const fighterIds = body?.fighterIds;
  if (
    !Array.isArray(fighterIds) ||
    fighterIds.length !== TEAM_SIZE ||
    !fighterIds.every((n) => typeof n === "number" && Number.isInteger(n)) ||
    new Set(fighterIds).size !== TEAM_SIZE
  ) {
    return NextResponse.json({ error: `fighterIds must be ${TEAM_SIZE} distinct fighter ids` }, { status: 400 });
  }

  const battle = await prisma.battle.findUnique({ where: { id } });
  if (!battle) return NextResponse.json({ error: "battle not found" }, { status: 404 });
  const side = sideForToken(battle, playerTokenFrom(request));
  if (!side) return NextResponse.json({ error: "missing or invalid player token" }, { status: 403 });

  try {
    await submitTeam(id, side, fighterIds);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof BattleEngineError) {
      const status =
        err.code === "not_found" ? 404 : err.code === "battle_started" || err.code === "team_already_set" ? 409 : 400;
      return NextResponse.json({ error: err.code === "invalid_team" ? "unknown fighter id" : err.code }, { status });
    }
    throw err;
  }
}
