import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { sampleDistinct } from "@/lib/utils";
import { DRAFT_GRID_SIZE } from "@/lib/constants";

const DEFAULT_COUNT = DRAFT_GRID_SIZE;
const MAX_COUNT = 40;

// A random draw from every fighter anyone has ever created, for the draft
// screen's shuffle. ?exclude=1,2,3 keeps fighters already pinned on screen
// out of the draw.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const count = Math.min(MAX_COUNT, Math.max(1, Number(params.get("count")) || DEFAULT_COUNT));
  const exclude = (params.get("exclude") ?? "")
    .split(",")
    .map(Number)
    .filter(Number.isInteger);

  const fighters = await prisma.fighter.findMany({
    where: exclude.length ? { id: { notIn: exclude } } : undefined,
    select: { id: true, name: true, emoji: true, hp: true, speed: true },
  });
  return NextResponse.json({ fighters: sampleDistinct(fighters, count) });
}
