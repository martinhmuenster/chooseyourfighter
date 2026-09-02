import { NextResponse } from "next/server";
import { deleteBattle } from "@/lib/battle-engine";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "not found" }, { status: 403 });
  }
  const { id } = await params;
  await deleteBattle(id);
  return NextResponse.json({ ok: true });
}
