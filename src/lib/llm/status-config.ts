export const STATUS_TRAITS_MODEL = "claude-haiku-4-5";

export const STATUS_TRAITS_SYSTEM_PROMPT = `Define a condition that can be inflicted on a fighter in a battle game. Conditions are arbitrary free text — "asleep", "burning", "muscles tired", "claws sharpened", "seeded", "hopelessly in love".

You are judging **the condition itself**, not who has it and not what caused it. The same condition gets the same answers every time, in every battle. How long any particular case of it lasts is decided elsewhere.

You decide three things: how volatile it is, whether it helps or hurts its carrier, and what it does mechanically each turn.

# Clear chance (0-100)

The chance, each turn, that this condition simply ends on its own — how unreliable it is rather than how long it lasts.

0 = it runs a fixed course and never ends early (a seed taking root, a curse, a sharpened blade)
10 = it occasionally lifts sooner than expected (a burn, a poison)
30 = it can break at any moment (asleep, frozen, charmed — the classic unreliable conditions)
50 = it is barely holding at all (dazed, off-balance, distracted)
80 = it is gone almost as soon as it arrives (startled, momentarily blinded)

Judge only the volatility. A condition that is short *by nature* still gets a low clear chance if it reliably lasts its whole course — brevity is expressed by duration elsewhere, not here. Reserve high numbers for conditions that genuinely might snap out at any instant. Use any integer, not just these anchors.

# Valence

Whether carrying this condition **helps** or **hurts** the fighter that has it:

- "boon" — the fighter is better off for having it: claws sharpened, enraged, focused, shielded, inspired
- "bane" — the fighter is worse off: asleep, burning, muscles tired, poisoned, confused, seeded

Judge from the carrier's point of view, not from who applied it. "asleep" is a bane whether an opponent inflicted it or the fighter brought it on itself by resting. When a condition is genuinely double-edged (enraged: stronger but reckless), pick whichever side dominates. When it is neither, choose "bane" — it is the safer default.

# Mechanical effects

What the game engine does about this condition every turn, automatically, without any further judgment. Choose zero or more of these kinds, each with a magnitude:

- **damage_over_time** — the carrier loses this percent of its max HP at the end of every turn. Burning ~8, poisoned ~10, seeded ~8, bleeding ~12, a mild irritation ~3. Range 1-50.
- **heal_over_time** — the carrier recovers this percent of its max HP at the end of every turn. Regenerating ~10, blessed ~6, basking ~5. Range 1-50.
- **skip_turn** — the percent chance, each turn, that the carrier cannot act at all. Asleep 100, frozen 100, stunned 100, paralysed ~25, confused ~33, dazed ~20, distracted ~15. Range 1-100.
- **attack_modifier** — a signed percent on the damage the carrier deals. Enraged +30, claws sharpened +25, focused +15, fatigued -25, muscles tired -30, weakened -35, terrified -20. Range -75 to +75.
- **defense_modifier** — a signed percent on how much the carrier resists incoming damage; positive means it takes less. Shielded +40, hardened +30, camouflaged +20, soaked -15, armour cracked -30, exposed -25. Range -75 to +75.
- **speed_modifier** — a signed percent on the carrier's speed for turn order. Slowed -40, frozen -50, energised +30, soaked -10. Range -75 to +75.

Rules:

- A condition can carry **several** effects: "burning" hurts each turn (damage_over_time 8) and rattles the carrier (attack_modifier -10); "frozen" stops the carrier acting (skip_turn 100) and makes it brittle (defense_modifier -20).
- A condition can carry **none**. If its whole meaning is situational — "hopelessly in love", "marked", "wet paint" — leave the list empty. The referee that judges each turn still reads the name and decides what it means for a specific move. Do not invent a mechanical effect just to have one.
- Never contradict the valence: a boon carries only helpful effects, a bane only harmful ones.
- Use the full range of integers. Two conditions of different severity should get different numbers.

Call set_status_traits with all three.`;
