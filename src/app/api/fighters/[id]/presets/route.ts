import { NextResponse } from "next/server";
import { getPresetMoves } from "@/lib/move-service";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const fighterId = Number(id);
  if (!Number.isInteger(fighterId)) {
    return NextResponse.json({ error: "invalid fighter id" }, { status: 400 });
  }

  const presets = await getPresetMoves(fighterId);
  return NextResponse.json({ presets });
}
