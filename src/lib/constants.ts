// Shared, framework-agnostic constants — safe to import from both client
// components and server-only code (no prisma/LLM imports here).
export const TEAM_SIZE = 3;
// The draft screen shows a 6 x 3 grid: the curated pool topped up at random
// from every fighter in the database.
export const DRAFT_GRID_SIZE = 18;
// Phones (below the sm breakpoint) show only the first 12, as 4 rows of 3,
// to keep the screen uncluttered. The rest are hidden with CSS, not dropped,
// so the pool and the shuffle are the same on every device.
export const DRAFT_GRID_SIZE_MOBILE = 12;
export const PRESET_MOVE_COUNT = 3;
export const STARTER_MOVE_COUNT = 3;
// A fighter has to survive a couple of exchanges to be worth drafting, so
// even the flimsiest entrant sits here. Enforced by the profile prompt, the
// clamp on its answer, and the mock.
export const MIN_FIGHTER_HP = 20;
