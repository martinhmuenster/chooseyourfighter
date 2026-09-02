import { NextResponse } from "next/server";
import { BattleEngineError, getBattleState } from "@/lib/battle-engine";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const state = await getBattleState(id);
    return NextResponse.json(state);
  } catch (err) {
    if (err instanceof BattleEngineError && err.code === "not_found") {
      return NextResponse.json({ error: "battle not found" }, { status: 404 });
    }
    throw err;
  }
}
