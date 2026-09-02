import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { DRAFT_GRID_SIZE } from "@/lib/constants";
import { sampleDistinct } from "@/lib/utils";

const FIGHTER_FIELDS = { id: true, name: true, emoji: true, hp: true, speed: true } as const;

// The draft grid: the curated pool in its display order, topped up with a
// random draw from everything else in the database so the grid is always
// DRAFT_GRID_SIZE wide and every fighter anyone has ever invented can show up.
export async function GET() {
  const entries = await prisma.draftPoolEntry.findMany({
    orderBy: { displayOrder: "asc" },
    include: { fighter: { select: FIGHTER_FIELDS } },
  });
  const curated = entries.map((e) => e.fighter).slice(0, DRAFT_GRID_SIZE);
  const missing = DRAFT_GRID_SIZE - curated.length;
  const extras =
    missing > 0
      ? sampleDistinct(
          await prisma.fighter.findMany({
            where: { id: { notIn: curated.map((f) => f.id) } },
            select: FIGHTER_FIELDS,
          }),
          missing
        )
      : [];
  return NextResponse.json({ fighters: [...curated, ...extras] });
}
