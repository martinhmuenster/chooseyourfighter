import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "not found" }, { status: 403 });
  }
  const { id } = await params;

  await prisma.$transaction([
    prisma.battleLogEntry.deleteMany({ where: { battleId: id } }),
    // Statuses hang off BattleFighter, so they have to go first.
    prisma.battleFighterStatus.deleteMany({ where: { battleFighter: { battleId: id } } }),
    prisma.battleFighter.deleteMany({ where: { battleId: id } }),
    prisma.battle.deleteMany({ where: { id } }),
  ]);

  return NextResponse.json({ ok: true });
}
