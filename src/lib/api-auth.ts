import type { NextRequest } from "next/server";

export const PLAYER_TOKEN_HEADER = "x-player-token";

// The per-side credential a client presents. Absent for spectators.
export function playerTokenFrom(request: NextRequest): string | null {
  const token = request.headers.get(PLAYER_TOKEN_HEADER)?.trim();
  return token || null;
}
