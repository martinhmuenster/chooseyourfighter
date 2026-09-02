"use client";

import type { Side } from "@/lib/battle-types";

// Which side this browser controls in a given battle, and the credential that
// proves it. Lives in localStorage so a reload, or a second tab, keeps the
// seat. Spectators have no entry.
export type BattleIdentity = { side: Side; token: string; name?: string };

const key = (battleId: string) => `cyf:battle:${battleId}`;

export function loadIdentity(battleId: string): BattleIdentity | null {
  try {
    const raw = window.localStorage.getItem(key(battleId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BattleIdentity>;
    if ((parsed.side !== "A" && parsed.side !== "B") || typeof parsed.token !== "string") return null;
    return { side: parsed.side, token: parsed.token, name: parsed.name };
  } catch {
    return null;
  }
}

export function saveIdentity(battleId: string, identity: BattleIdentity): void {
  try {
    window.localStorage.setItem(key(battleId), JSON.stringify(identity));
  } catch {
    // Private mode or storage disabled: the seat lasts for this page only.
  }
}

const NAME_KEY = "cyf:player-name";

export function loadPlayerName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function savePlayerName(name: string): void {
  try {
    window.localStorage.setItem(NAME_KEY, name);
  } catch {
    // ignore
  }
}
