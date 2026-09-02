import { NextResponse, type NextRequest } from "next/server";
import { getOrCreateFighter } from "@/lib/fighter-service";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name : "";
  if (!name.trim()) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }

  const result = await getOrCreateFighter(name);
  if (!result.found) {
    return NextResponse.json({ error: result.reason }, { status: 422 });
  }

  return NextResponse.json({ fighter: result.fighter, source: result.source });
}
