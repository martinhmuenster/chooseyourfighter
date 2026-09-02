// Shared, framework-agnostic constants — safe to import from both client
// components and server-only code (no prisma/LLM imports here).
export const TEAM_SIZE = 3;
// The draft screen shows a 6 x 3 grid: the curated pool topped up at random
// from every fighter in the database.
export const DRAFT_GRID_SIZE = 18;
export const PRESET_MOVE_COUNT = 3;
export const STARTER_MOVE_COUNT = 3;
// A fighter has to survive a couple of exchanges to be worth drafting, so
// even the flimsiest entrant sits here. Enforced by the profile prompt, the
// clamp on its answer, and the mock.
export const MIN_FIGHTER_HP = 20;
