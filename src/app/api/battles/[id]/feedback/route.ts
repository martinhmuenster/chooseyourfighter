import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { sideForToken } from "@/lib/battle-engine";
import { addFeedback, MAX_COMMENT_LENGTH } from "@/lib/battle-feedback";
import { playerTokenFrom } from "@/lib/api-auth";

// Body: { batchId: number, beatIndex: number, comment: string }. A comment on
// one beat of the log. Anyone who can read the battle can comment, players and
// spectators alike — the link is the only gate there has ever been — but the
// side is taken from the token, never from the body.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const batchId = (body as { batchId?: unknown } | null)?.batchId;
  const beatIndex = (body as { beatIndex?: unknown } | null)?.beatIndex;
  const comment = (body as { comment?: unknown } | null)?.comment;
  if (
    !Number.isInteger(batchId) ||
    !Number.isInteger(beatIndex) ||
    (beatIndex as number) < 0 ||
    typeof comment !== "string"
  ) {
    return NextResponse.json(
      { error: "body must be {batchId:number, beatIndex:number, comment:string}" },
      { status: 400 }
    );
  }

  const battle = await prisma.battle.findUnique({ where: { id } });
  if (!battle) return NextResponse.json({ error: "battle not found" }, { status: 404 });

  const result = await addFeedback({
    battleId: id,
    batchId: batchId as number,
    beatIndex: beatIndex as number,
    side: sideForToken(battle, playerTokenFrom(request)),
    comment: comment.slice(0, MAX_COMMENT_LENGTH * 2),
  });
  if (!result.ok) {
    const status = result.reason === "not_found" ? 404 : result.reason === "already_commented" ? 409 : 400;
    return NextResponse.json({ error: result.reason }, { status });
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}
