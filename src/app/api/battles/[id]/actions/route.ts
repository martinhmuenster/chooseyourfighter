import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { BattleEngineError, sideForToken, submitAction, type BattleAction } from "@/lib/battle-engine";
import { playerTokenFrom } from "@/lib/api-auth";

// A turn can make several model calls in a row (referee, plus traits and
// capability for a move never seen before). Vercel's default 10s is too
// tight for that; 60s is the Hobby-plan ceiling.
export const maxDuration = 60;

function parseAction(body: unknown): BattleAction | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.type === "move" && typeof b.text === "string" && b.text.trim()) {
    return { type: "move", text: b.text.trim().slice(0, 80) };
  }
  if (b.type === "switch" && typeof b.toSlot === "number" && Number.isInteger(b.toSlot)) {
    return { type: "switch", toSlot: b.toSlot };
  }
  return null;
}

const ERROR_STATUS: Record<BattleEngineError["code"], number> = {
  not_found: 404,
  not_started: 409,
  battle_over: 409,
  must_switch: 409,
  resolving: 409,
  stale_turn: 409,
  already_chosen: 409,
  already_joined: 409,
  battle_started: 409,
  team_already_set: 409,
  invalid_switch_target: 400,
  invalid_action: 400,
  invalid_team: 400,
  not_your_side: 403,
};

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const action = parseAction(body);
  if (!action) {
    return NextResponse.json(
      { error: 'body must be {type:"move",text} or {type:"switch",toSlot}' },
      { status: 400 }
    );
  }

  const battle = await prisma.battle.findUnique({ where: { id } });
  if (!battle) return NextResponse.json({ error: "battle not found" }, { status: 404 });
  const side = sideForToken(battle, playerTokenFrom(request));
  if (!side) return NextResponse.json({ error: "missing or invalid player token" }, { status: 403 });

  try {
    // The turn the client chose on, if it says; see submitAction.
    const forTurn = (body as { forTurn?: unknown }).forTurn;
    const state = await submitAction(id, side, action, Math.random, {
      forTurn: Number.isInteger(forTurn) ? (forTurn as number) : undefined,
    });
    return NextResponse.json(state);
  } catch (err) {
    if (err instanceof BattleEngineError) {
      return NextResponse.json({ error: err.code }, { status: ERROR_STATUS[err.code] });
    }
    throw err;
  }
}
