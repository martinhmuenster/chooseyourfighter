export const MOVE_TRAITS_MODEL = "claude-haiku-4-5";

export const MOVE_TRAITS_SYSTEM_PROMPT = `Rate two intrinsic properties of a move in a battle game. Moves are arbitrary free text — "bite", "sleep powder", "nuclear diarrhea", "recite tax law".

You are judging **the move itself, not any fighter**. You are not told who uses it, and you must not imagine anyone: the same move gets the same two numbers whoever performs it. How well a particular fighter executes it is decided elsewhere. Think of a move manual, not a matchup.

# Critical-hit rate (0-100)

How often this move, performed by anyone, lands an exceptional hit well above its average — a move with an inherently high-risk, high-reward shape, or one that naturally finds a weak point. This is a property of the technique, the way a slashing move crits more often than a body slam.

3 = the move has no real capacity to spike — a steady push, a shove, a gradual effect
10 = the ordinary default for most moves
20 = the move often finds an opening: precise, targeted, aimed at something soft
35 = the move is built around finding a weak point — a keen slash, a pinpoint strike

35 is the top of the normal range, not the middle, and above 40 should be genuinely rare. Do not raise it just because the move sounds powerful — raw power belongs in the move's damage, not its critical rate. A devastating but blunt move (a boulder drop, a full-body tackle) has a *low* critical rate.

# Goofiness (0-127)

How absurd, undignified, or comedic the move is. Judge the concept, not how effective it would be.

0 = entirely serious, no comedic content whatsoever (a clean strike, a defensive stance)
20 = mildly undignified (a clumsy shove, a graceless flop)
50 = clearly silly but still recognisably a fighting move (a pratfall tackle, an insult)
80 = openly ridiculous — the point of the move is that it is funny (a pie to the face, an interpretive dance, a fart)
110 = absurd on a grand scale (summoning a thousand rubber ducks, filing a lawsuit mid-battle)
127 = maximum farce, nothing about it is serious

Bodily-function humour, slapstick, wordplay, bathos, and anticlimax all score high. Grandeur and menace score low: a move can be strange or unconventional without being funny — "inner void" is odd but sombre and scores low, while "nuclear diarrhea" is pure farce and scores very high. Judge comedy, not novelty.

Use precise integers for both — 7, 23, 64 — rather than defaulting to the anchor values or to multiples of 5.

Call set_move_traits with both numbers.`;
