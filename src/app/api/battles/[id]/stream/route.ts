import type { NextRequest } from "next/server";
import { BattleEngineError, getBattleState, getBattleVersion } from "@/lib/battle-engine";
import { playerTokenFrom } from "@/lib/api-auth";

// Server-sent events: the live push that keeps both players (and spectators)
// in step. The server checks a cheap fingerprint of the battle every
// CHECK_MS and sends the full state view, filtered to batches newer than the
// caller's cursor, the moment anything changes. Serverless has no shared
// memory to publish from, so the database is the bus; checking it here,
// next to the data, is what makes it faster than the client polling.
//
// A stream lives for STREAM_MS and then closes cleanly, inside the function
// time limit; the client reconnects at once with its latest cursor. It is
// read with fetch rather than EventSource so the player token can stay in
// a header instead of the URL.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CHECK_MS = 400;
const STREAM_MS = 50_000;
const HEARTBEAT_MS = 15_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = playerTokenFrom(request);
  const afterRaw = Number(request.nextUrl.searchParams.get("after"));
  let cursor = Number.isInteger(afterRaw) && afterRaw >= 0 ? afterRaw : 0;

  if ((await getBattleVersion(id)) === null) {
    return Response.json({ error: "battle not found" }, { status: 404 });
  }

  const encoder = new TextEncoder();
  const signal = request.signal;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (chunk: string) => controller.enqueue(encoder.encode(chunk));
      const started = Date.now();
      let lastBeat = started;
      // Unset, so the first check always sends: whatever changed between the
      // client's last view and this connection reaches it straight away.
      let version: string | null | undefined;
      try {
        while (!signal.aborted && Date.now() - started < STREAM_MS) {
          const next = await getBattleVersion(id);
          if (next === null) break;
          if (next !== version) {
            version = next;
            const state = await getBattleState(id, { token, afterBatchId: cursor });
            cursor = Math.max(cursor, state.latestBatchId);
            send(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
            lastBeat = Date.now();
            if (state.status !== "in_progress" && state.status !== "waiting_for_opponent") break;
          } else if (Date.now() - lastBeat > HEARTBEAT_MS) {
            // A comment line keeps proxies from closing an idle connection.
            send(": keep-alive\n\n");
            lastBeat = Date.now();
          }
          await sleep(CHECK_MS);
        }
      } catch (err) {
        if (!(err instanceof BattleEngineError)) console.error("[chooseyourfighter] battle stream failed", err);
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed by a client disconnect.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Stops nginx-style proxies from buffering the stream into one lump.
      "X-Accel-Buffering": "no",
    },
  });
}
