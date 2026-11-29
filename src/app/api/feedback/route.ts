import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { sideForToken } from "@/lib/battle-engine";
import { MAX_COMMENT_LENGTH } from "@/lib/battle-feedback-shared";
import { addGeneralFeedback } from "@/lib/general-feedback";
import { playerTokenFrom } from "@/lib/api-auth";

// Body: { comment: string, page?: string, battleId?: string }. General
// feedback, not tied to a beat. Sent from a battle page it carries the battle
// id; the side, as everywhere, comes from the token and never the body.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as
    | { comment?: unknown; page?: unknown; battleId?: unknown }
    | null;
  if (typeof body?.comment !== "string") {
    return NextResponse.json({ error: "body must be {comment:string, page?:string, battleId?:string}" }, { status: 400 });
  }
  const battleId = typeof body.battleId === "string" && body.battleId ? body.battleId : null;
  const battle = battleId ? await prisma.battle.findUnique({ where: { id: battleId } }) : null;

  const result = await addGeneralFeedback({
    comment: body.comment.slice(0, MAX_COMMENT_LENGTH * 2),
    page: typeof body.page === "string" ? body.page : "/",
    battleId,
    side: battle ? sideForToken(battle, playerTokenFrom(request)) : null,
  });
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: 400 });
  return NextResponse.json({ ok: true }, { status: 201 });
}
