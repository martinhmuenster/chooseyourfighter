import { NextResponse, type NextRequest } from "next/server";
import { BattleEngineError, submitTurnAction, type BattleAction } from "@/lib/battle-engine";

function parseAction(body: unknown): BattleAction | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.type === "move" && typeof b.text === "string" && b.text.trim()) {
    return { type: "move", text: b.text };
  }
  if (b.type === "switch" && typeof b.toSlot === "number") {
    return { type: "switch", toSlot: b.toSlot };
  }
  return null;
}

const ERROR_STATUS: Record<BattleEngineError["code"], number> = {
  not_found: 404,
  battle_over: 409,
  must_switch: 409,
  invalid_switch_target: 400,
};

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const action = parseAction(body);
  if (!action) {
    return NextResponse.json(
      { error: 'body must be {type:"move",text} or {type:"switch",toSlot}' },
      { status: 400 }
    );
  }

  try {
    const state = await submitTurnAction(id, action);
    return NextResponse.json(state);
  } catch (err) {
    if (err instanceof BattleEngineError) {
      return NextResponse.json({ error: err.code }, { status: ERROR_STATUS[err.code] });
    }
    throw err;
  }
}
