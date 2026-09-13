import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { BattleEngineError, createBattle } from "@/lib/battle-engine";
import { TEAM_SIZE } from "@/lib/constants";
import { sampleDistinct } from "@/lib/utils";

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

// Body: { fighterIds?: number[], mode: "ai" | "pvp", goofyMode?: boolean, name?: string }
// Returns the battle id plus the creator's side-A token. An AI battle needs
// the team up front; a pvp battle can be created without one so the creator
// has a link to share while drafting in the lobby.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const mode = body?.mode === "pvp" ? "pvp" : "ai";
  const goofyMode = body?.goofyMode === true;
  const name = typeof body?.name === "string" ? body.name : undefined;
  const rawTeam = body?.fighterIds ?? body?.playerFighterIds;
  const teamA = rawTeam === undefined && mode === "pvp" ? undefined : parseTeam(rawTeam);
  if (teamA === null) {
    return NextResponse.json({ error: `fighterIds must be ${TEAM_SIZE} distinct fighter ids` }, { status: 400 });
  }

  let teamB: number[] | undefined;
  if (mode === "ai") {
    // The AI drafts from every fighter in the database, avoiding the player's
    // own picks when there are enough others to choose from.
    const all = (await prisma.fighter.findMany({ select: { id: true } })).map((f) => f.id);
    const others = all.filter((id) => !teamA!.includes(id));
    const candidates = others.length >= TEAM_SIZE ? others : all;
    if (candidates.length < TEAM_SIZE) {
      return NextResponse.json({ error: "not enough fighters to draft an opponent" }, { status: 503 });
    }
    teamB = sampleDistinct(candidates, TEAM_SIZE);
  }

  try {
    const { battle, token } = await createBattle({ teamA, teamB, mode, goofyMode, nameA: name });
    return NextResponse.json({ battleId: battle.id, side: "A", token }, { status: 201 });
  } catch (err) {
    if (err instanceof BattleEngineError && err.code === "invalid_team") {
      return NextResponse.json({ error: "unknown fighter id" }, { status: 400 });
    }
    throw err;
  }
}
