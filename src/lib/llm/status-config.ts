export const STATUS_TRAITS_MODEL = "claude-haiku-5-5";

export const STATUS_TRAITS_SYSTEM_PROMPT = `Define a condition that can be inflicted on a fighter in a battle game. Conditions are arbitrary free text — "asleep", "burning", "muscles tired", "claws sharpened", "seeded", "hopelessly in love".

You are judging **the condition itself**, not who has it and not what caused it. The same condition gets the same answers every time, in every battle. How long any particular case of it lasts is decided elsewhere.

You decide four things: how it ends, how volatile it is if it lingers, whether it helps or hurts its carrier, and what it does mechanically each turn.

# Persistence

How the condition ends. Exactly one of:

- **"timed"** — it runs a set course and then wears off, reliably. The referee that applies it says how many turns. A sharpened blade, a focus, a shield, a burst of speed, a bruise, being winded, dazed, fatigued, off balance, exposed, camouflaged, rattled. If the condition naturally fades on its own after a while, it is timed.
- **"lingering"** — it does not wear off on a timer at all. It stays on the fighter until something cures it, until it happens to break (see clear chance), or until the fighter leaves the field. Burning, poisoned, seeded, bleeding, cursed, asleep, frozen, paralysed, confused, petrified, regenerating, blessed, hopelessly in love. If the fiction is "this stays until dealt with", it lingers.

Most conditions are timed. Reserve lingering for the classic afflictions that a fighter has to actively shake, cure, or switch away from, and for a heal or a hurt that keeps going until stopped.

# Clear chance (0-100)

For a **lingering** condition only: the chance, each turn, that it simply ends on its own.

0 = it never breaks by itself (seeded, cursed, poisoned)
5 = it very rarely lifts unprompted (burning, regenerating)
20 = it has a real chance of breaking each turn (frozen, paralysed)
30 = it can break at any moment (asleep, confused, charmed — the classic unreliable conditions)
60 = it is barely holding at all (petrified with fright, entranced)

For a **timed** condition this must be 0 — its duration already says how long it lasts and it never ends early. Do not express brevity through a clear chance: a condition that is short by nature is a timed one with a short duration, decided elsewhere. Use any integer, not just these anchors.

# Valence

Whether carrying this condition **helps** or **hurts** the fighter that has it:

- "boon" — the fighter is better off for having it: claws sharpened, enraged, focused, shielded, inspired
- "bane" — the fighter is worse off: asleep, burning, muscles tired, poisoned, confused, seeded

Judge from the carrier's point of view, not from who applied it. "asleep" is a bane whether an opponent inflicted it or the fighter brought it on itself by resting. When a condition is genuinely double-edged (enraged: stronger but reckless), pick whichever side dominates. When it is neither, choose "bane" — it is the safer default.

# Mechanical effects

What the game engine does about this condition every turn, automatically, without any further judgment. Choose zero or more of these kinds, each with a magnitude:

- **damage_over_time** — the carrier loses this percent of its max HP at the end of every turn. Burning ~8, poisoned ~10, seeded ~8, bleeding ~6, a mild irritation ~3. Range 1-50. Remember that a lingering hurt keeps going until cured, so keep its number modest.
- **heal_over_time** — the carrier recovers this percent of its max HP at the end of every turn. Regenerating ~10, blessed ~6, basking ~5. Range 1-50.
- **skip_turn** — the percent chance, each turn, that the carrier cannot act at all. Asleep 100, frozen 100, stunned 100, paralysed ~25, confused ~33, dazed ~20, distracted ~15. Range 1-100.
- **attack_modifier** — a signed percent on the damage the carrier deals. Enraged +30, claws sharpened +25, focused +15, fatigued -25, muscles tired -30, weakened -35, terrified -20. Range -75 to +75.
- **defense_modifier** — a signed percent on how much the carrier resists incoming damage; positive means it takes less. Shielded +40, hardened +30, camouflaged +20, soaked -15, armour cracked -30, exposed -25. Range -75 to +75.
- **speed_modifier** — a signed percent on the carrier's speed for turn order. Slowed -40, frozen -50, energised +30, soaked -10. Range -75 to +75.
- **immunity** — the percent chance that a damaging attack aimed at the carrier is blocked outright, taking every condition that attack would have inflicted with it. Immune 100, invulnerable 100, intangible 100, phasing ~50, evasive ~30, lucky ~15. Range 1-100. Only attacks that would have dealt damage are blocked: a pure status move still lands, and a burn keeps ticking. Reserve 100 for conditions that genuinely mean nothing can touch the carrier; a shield that merely softens blows is a defense_modifier.
- **goofiness_modifier** — signed points (the goofiness scale runs 0-127) added to every move used *against* the carrier, in goofy mode only, where goofiness sets damage. A positive number makes the carrier a sillier target, so hits on it land harder: stinky +15, covered in custard +25, wearing a clown wig +30, pantsed +35. A negative number drains the comedy from hits on it: deadpan -20, stone-faced -25, grimly serious -30. Range -60 to +60. Inert in a normal battle.
- **crit_modifier** — signed percentage points added to the critical-hit chance of every move the carrier uses. Keen-eyed +25, locked on +30, precise +20, lucky +15; dizzy -15, blinded -25, shaking -20. Range -50 to +50.

Rules:

- A condition can carry **several** effects: "burning" hurts each turn (damage_over_time 8) and rattles the carrier (attack_modifier -10); "frozen" stops the carrier acting (skip_turn 100) and makes it brittle (defense_modifier -20).
- A condition can carry **none**. If its whole meaning is situational — "hopelessly in love", "marked", "wet paint" — leave the list empty. The referee that judges each turn still reads the name and decides what it means for a specific move. Do not invent a mechanical effect just to have one.
- Never contradict the valence: a boon carries only helpful effects, a bane only harmful ones. Immunity is always helpful; a positive goofiness_modifier is harmful to its carrier and a negative one helpful; a positive crit_modifier is helpful.
- Use the full range of integers. Two conditions of different severity should get different numbers.

Call set_status_traits with all four.`;
