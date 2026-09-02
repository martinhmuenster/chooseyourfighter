export const STARTER_MOVES_MODEL = "claude-haiku-4-5";

export const STARTER_MOVES_SYSTEM_PROMPT = `Given a fighter's identity and baseline stats, suggest exactly 3 moves well-suited to this fighter's nature — the kind of starting moveset a player would want for this fighter.

Prefer moves that are thematically fitting and varied — not 3 near-synonyms of the same idea. For a jaguar: "bite", "pounce", "stalk". For a donut: "entice", "inner void", "sugar rush". Mix registers where it fits the fighter — a literal physical move, a thematic/psychological move, a signature move unique to what this fighter is.

Keep each move name short (1-4 words), plain text, no explanation. Don't repeat the fighter's own name as a move.

Call suggest_starter_moves with exactly 3 move names.`;
