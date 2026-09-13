import { NextResponse, type NextRequest } from "next/server";
import { BattleEngineError, joinBattle } from "@/lib/battle-engine";
import { TEAM_SIZE } from "@/lib/constants";

function parseTeam(value: unknown): number[] | null {
  if (
    !Array.isArray(value) ||
    value.length !== TEAM_SIZE ||
    !value.every((id) => typeof id === "number" && Number.isInteger(id)) ||
    new Set(value).size !== TEAM_SIZE
  ) {
    return null;
  }
  return value as number[];
}

// Body: { name?: string, fighterIds?: number[] }. The second player of a pvp
// battle claims side B and gets its token back. The team is usually drafted
// afterwards in the lobby, but may come along here.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name : undefined;
  const teamB = body?.fighterIds === undefined ? undefined : parseTeam(body.fighterIds);
  if (teamB === null) {
    return NextResponse.json({ error: `fighterIds must be ${TEAM_SIZE} distinct fighter ids` }, { status: 400 });
  }

  try {
    const { token } = await joinBattle(id, { teamB, nameB: name });
    return NextResponse.json({ battleId: id, side: "B", token });
  } catch (err) {
    if (err instanceof BattleEngineError) {
      const status = err.code === "not_found" ? 404 : err.code === "already_joined" ? 409 : 400;
      return NextResponse.json({ error: err.code }, { status });
    }
    throw err;
  }
}
