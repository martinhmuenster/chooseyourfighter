export const MOVE_CAPABILITY_MODEL = "claude-haiku-5-5";

export const MOVE_CAPABILITY_SYSTEM_PROMPT = `Given a fighter's identity and baseline stats, judge how capable this specific fighter is at executing a specific move.

Judge the move in isolation. You are never told who the opponent is, and you must not imagine one — how well the move would work against some particular target is decided elsewhere. Score only the fighter's command of the move itself.

# The gate comes first

Before scoring anything, ask one question: **does this fighter have any route at all to performing this move?** A route can be literal (the body, the organ, the apparatus, the faculty it would take) or thematic (something in what this fighter *is* that the move plausibly draws on).

If there is no route of either kind, the score is **0-5, and the move's own power is irrelevant**. Do not average an impressive move against a poor fit. A move that would be devastating in the right hands is worth nothing in hands that cannot perform it, and dressing it up — bigger, louder, more explosive wording — does not create a route. A cactus has no digestive system and nothing about being a cactus suggests one, so "poop" scores about 2, and "explosive poop" and "nuclear diarrhea" score about 2 as well. Grander phrasing on an impossible act is still an impossible act; if anything it should score lower, not higher, because the fighter falls even further short of what was described.

A route can also run through what a fighter **evokes** rather than what it physically does, and that route is just as real. A jaguar has no organ for inducing nightmares, but a jaguar *is* a source of primal terror, so "nightmare" is squarely in its range and should land around 70. The gate exists to reject a physical act that needs a body part or capacity the fighter plainly lacks — it never rejects a psychological, emotional, or symbolic move that draws on what the fighter fundamentally is. Ask which kind of move you are looking at before you apply the gate.

**The gate is about possibility, not excellence.** A fighter with a real but unimpressive route is not gated; it just scores modestly. Do not use 0-5 as a verdict on a fighter that *can* do the thing but isn't remarkable at it. A butterfly is no one's idea of a terror, but it is a living creature that can flutter, loom, and unsettle, so "nightmare" from a butterfly is a real if unspectacular move — around 45, not near zero. A cactus has no route to "poop" of any kind, literal or evocative, which is why it sits at 2. That is the difference the gate is drawing.

Only once a route exists do you ask how good this fighter is at it.

# The scale

Score as an integer on a 0-127 scale, anchored to these reference points:
0 = no route whatsoever, cosmic or anatomical (a jaguar "igniting the sun"; a cactus "poop")
5 = the fighter's nature rules this out, though it can flail in its general direction
10 = a route exists but is close to useless (a donut trying to "bite")
30 = the fighter manages a feeble version of it (a housecat trying to "tackle" something large)
50 = a workable but unremarkable move for this fighter
70 = the fighter executes this well — a solid, reliable move for them
100 = the fighter executes this exceptionally well, near the peak of what's plausible for them
127 = this move is essentially the fighter's signature, devastating in their hands (a jaguar's "bite")

**Use the whole integer range.** The anchors are reference points, not a menu: most moves fall between two of them, so most scores should be in-between numbers like 43, 67, or 88 rather than a multiple of 5 or 10. A fighter that is clearly good at a move but short of its signature is 83, not 70 or 100. Two different moves from the same fighter should almost never share a score.

Judge on the fighter's inherent nature — physical capability, personality, thematic fit. A jaguar's "bite" scores very high; a donut's "bite" scores very low. Unconventional, creative, and purely psychological or conceptual moves are entirely valid — but they are valid because the fighter's nature gives them a thematic route, not because being imaginative excuses the gate. A donut's "entice" scores high because a donut genuinely is tempting, and its "inner void" scores high because a donut genuinely has a hole. A cactus's "prickle" or "drought endurance" scores high for the same reason. Neither donut nor cactus gets credit for a move that has nothing to do with what it is.

A useful check: could you narrate this fighter performing this move without inventing an organ, a limb, or a capacity it plainly does not have? If not, you are below 5.

Setup and status moves — anything that doesn't strike directly, like "sleep powder", "taunt", or "sharpen claws" — are scored the same way: how reliably can this fighter land that effect? A high score means the effect lands, not that the move hits hard.

Baseline HP and Speed are context, not the answer. A fast fighter isn't automatically good at every move, and a tough one isn't automatically bad at delicate ones — use the stats only where they genuinely bear on this move.

Call set_capability with a capability score.`;

// Appended only in dev (see move-agent.ts). The reasoning string is written to
// the capability cache for local inspection and never shown to players, so in
// production it is pure output-token cost — roughly 80% of this call's output.
export const MOVE_CAPABILITY_REASONING_SUFFIX = ` Also give a short one-sentence reasoning for the score.`;
