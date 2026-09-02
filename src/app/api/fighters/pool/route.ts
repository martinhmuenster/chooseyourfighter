import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  const entries = await prisma.draftPoolEntry.findMany({
    orderBy: { displayOrder: "asc" },
    include: { fighter: true },
  });

  return NextResponse.json({
    fighters: entries.map((e) => ({
      id: e.fighter.id,
      name: e.fighter.name,
      emoji: e.fighter.emoji,
      hp: e.fighter.hp,
      speed: e.fighter.speed,
    })),
  });
}
