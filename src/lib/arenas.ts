// Battle backdrops. One is drawn at random when a battle is created and
// stored on the Battle row, so both players see the same field. The visuals
// live in BattleField.tsx; this file is just the shared list so the server
// can pick one without importing UI code.
export const ARENAS = ["grassland", "forest", "city", "beach", "cave", "snowfield", "volcano", "space"] as const;

export type Arena = (typeof ARENAS)[number];

export function isArena(value: unknown): value is Arena {
  return typeof value === "string" && (ARENAS as readonly string[]).includes(value);
}

export function randomArena(rng: () => number = Math.random): Arena {
  return ARENAS[Math.floor(rng() * ARENAS.length)];
}
