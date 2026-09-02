import { NextResponse, type NextRequest } from "next/server";
import { BattleEngineError, joinBattle } from "@/lib/battle-engine";
import { TEAM_SIZE } from "@/lib/constants";

// Body: { fighterIds: number[], name?: string }. The second player of a pvp
// battle claims side B and gets its token back.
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
  const name = typeof body?.name === "string" ? body.name : undefined;

  try {
    const { token } = await joinBattle(id, fighterIds, name);
    return NextResponse.json({ battleId: id, side: "B", token });
  } catch (err) {
    if (err instanceof BattleEngineError) {
      const status = err.code === "not_found" ? 404 : err.code === "already_joined" ? 409 : 400;
      return NextResponse.json({ error: err.code }, { status });
    }
    throw err;
  }
}
