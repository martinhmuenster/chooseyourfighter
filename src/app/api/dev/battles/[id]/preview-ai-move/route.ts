import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { pickAiAction } from "@/lib/battle-engine";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "not found" }, { status: 403 });
  }
  const { id } = await params;

  const battle = await prisma.battle.findUnique({ where: { id } });
  if (!battle) return NextResponse.json({ error: "battle not found" }, { status: 404 });
  if (battle.controllerA !== "ai" && battle.controllerB !== "ai") {
    return NextResponse.json({ error: "no AI side in this battle" }, { status: 400 });
  }

  const aiSide = battle.controllerA === "ai" ? "A" : "B";
  const slot = aiSide === "A" ? battle.activeSlotA : battle.activeSlotB;
  const activeFighter = await prisma.battleFighter.findUnique({
    where: { battleId_side_slot: { battleId: id, side: aiSide, slot } },
    include: { fighter: true },
  });
  if (!activeFighter) return NextResponse.json({ error: "active fighter not found" }, { status: 404 });

  const action = await pickAiAction(activeFighter.fighterId);
  return NextResponse.json({ action, fighterName: activeFighter.fighter.name });
}
