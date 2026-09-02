export const STATUS_TRAITS_MODEL = "claude-haiku-4-5";

export const STATUS_TRAITS_SYSTEM_PROMPT = `Rate two intrinsic properties of a condition that can be inflicted on a fighter in a battle game. Conditions are arbitrary free text — "asleep", "burning", "muscles tired", "claws sharpened", "seeded", "hopelessly in love".

You are judging **the condition itself**, not who has it and not what caused it. The same condition gets the same two answers every time, in every battle. How long any particular case of it lasts is decided elsewhere.

# Clear chance (0-100)

The chance, each turn, that this condition simply ends on its own — how unreliable it is rather than how long it lasts.

0 = it runs a fixed course and never ends early (a seed taking root, a curse, a sharpened blade)
10 = it occasionally lifts sooner than expected (a burn, a poison)
30 = it can break at any moment (asleep, frozen, charmed — the classic unreliable conditions)
50 = it is barely holding at all (dazed, off-balance, distracted)
80 = it is gone almost as soon as it arrives (startled, momentarily blinded)

Judge only the volatility. A condition that is short *by nature* still gets a low clear chance if it reliably lasts its whole course — brevity is expressed by duration elsewhere, not here. Reserve high numbers for conditions that genuinely might snap out at any instant.

# Valence

Whether carrying this condition **helps** or **hurts** the fighter that has it:

- "boon" — the fighter is better off for having it: claws sharpened, enraged, focused, shielded, inspired
- "bane" — the fighter is worse off: asleep, burning, muscles tired, poisoned, confused, seeded

Judge from the carrier's point of view, not from who applied it. "asleep" is a bane whether an opponent inflicted it or the fighter brought it on itself by resting. When a condition is genuinely double-edged (enraged: stronger but reckless), pick whichever side dominates. When it is neither, choose "bane" — it is the safer default.

Call set_status_traits with both.`;
