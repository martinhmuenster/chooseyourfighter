"use client";

import { PLAYER_TOKEN_HEADER } from "@/lib/api-auth";
import type { BattleStateView } from "@/lib/battle-types";

// How a stream finished: "ended" is the server closing it on schedule (or the
// battle finishing), so reconnect at once; "failed" means the connection
// could not be made or broke, so back off and poll instead.
export type StreamOutcome = "ended" | "failed" | "aborted";

// Reads /api/battles/[id]/stream with fetch rather than EventSource, so the
// player token travels in a header instead of the URL. Each `state` event is
// a full BattleStateView handed to `onState`.
export async function readBattleStream(
  url: string,
  token: string | null,
  onState: (state: BattleStateView) => void,
  signal: AbortSignal
): Promise<StreamOutcome> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: token ? { [PLAYER_TOKEN_HEADER]: token } : {},
      cache: "no-store",
      signal,
    });
  } catch {
    return signal.aborted ? "aborted" : "failed";
  }
  if (!res.ok || !res.body) return "failed";

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return "ended";
      buffer += value;
      // Events are separated by a blank line.
      let split: number;
      while ((split = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        let event = "message";
        const data: string[] = [];
        for (const line of frame.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
        }
        if (event === "state" && data.length) {
          try {
            onState(JSON.parse(data.join("\n")) as BattleStateView);
          } catch {
            // A malformed frame is skipped; the next change resends everything.
          }
        }
      }
    }
  } catch {
    return signal.aborted ? "aborted" : "failed";
  } finally {
    reader.releaseLock();
  }
}
