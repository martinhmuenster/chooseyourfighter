import { NextResponse, type NextRequest } from "next/server";
import { BattleEngineError, getBattleState } from "@/lib/battle-engine";
import { playerTokenFrom } from "@/lib/api-auth";

// ?after=<batchId> returns only event batches newer than the caller's cursor.
// The optional x-player-token header tells the caller which side it controls.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const afterRaw = request.nextUrl.searchParams.get("after");
  const after = afterRaw === null ? undefined : Number(afterRaw);
  try {
    const state = await getBattleState(id, {
      token: playerTokenFrom(request),
      afterBatchId: after !== undefined && Number.isInteger(after) ? after : undefined,
    });
    return NextResponse.json(state);
  } catch (err) {
    if (err instanceof BattleEngineError && err.code === "not_found") {
      return NextResponse.json({ error: "battle not found" }, { status: 404 });
    }
    throw err;
  }
}
