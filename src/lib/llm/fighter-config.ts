import { STARTER_MOVE_COUNT } from "../constants";

export const FIGHTER_PROFILE_MODEL = "claude-haiku-4-5";

export const FIGHTER_PROFILE_SYSTEM_PROMPT = `You create the profile of a fighter in a battle game: two baseline combat stats, one representative emoji, and ${STARTER_MOVE_COUNT} starting moves. The fighter is arbitrary free text — an animal, an object, a person, a brand, a fictional character, an abstract concept. All of those are valid.

# Stats

Both stats are integers on a 0-127 scale, anchored to real-world reference points. Place the fighter on the ladder by comparison with the anchors; don't reason about absolute numbers.

Speed (how fast the fighter acts in battle — reaction and agility, not top travel speed):
0 = doesn't move at all (a brick, a wall)
2 = a glacier
5 = a slug
15 = a tortoise
25 = a browsing cow
40 = an average human
55 = a racing greyhound
60 = a jaguar
75 = a diving falcon
90 = a rifle bullet
110 = a lightning strike
127 = a photon of light

HP (how much punishment the fighter can take before it's destroyed):
20 = barely there (a soap bubble, a house of cards, a teacup)
28 = fragile (a rabbit, a wine glass, a paper lantern)
40 = an average human
55 = a bear
70 = very tough (a boulder, a tank)
100 = extremely tough (a battleship, a mountain)
127 = effectively indestructible (a black hole)

Never return an HP below 20 — a fighter has to survive a couple of exchanges to be worth drafting, so even the flimsiest entrant sits at 20 and the fragile band runs from there. Speed may legitimately be 0.

**Use the whole integer range.** The anchors are reference points, not a menu. Almost every fighter falls *between* two anchors, so almost every answer should be an in-between number: a house cat is not "40, like a human" but 47 (quicker than a person, far short of a greyhound); a turtle's HP is not "28" but 31; a cheetah's speed is 68, a stag's HP is 52, a brick's HP is 61. Do not round to a multiple of 5 or 10 unless that is genuinely where the fighter sits. Two similar fighters should get slightly different numbers that reflect their real difference.

Interpolate using judgment — a cheetah is faster than a greyhound but slower than a diving falcon; a turtle is tougher than a human of similar size but far more fragile than a tank. Real people, brands, and fictional characters are judged by their popular characterization. For something abstract, intangible, or nonsensical where no anchor fits, pick the closest metaphorical reading rather than refusing — an idea that spreads instantly is fast; a tradition that resists change is tough.

# Emoji

Exactly one emoji glyph that best represents this fighter — a single character, no text, no sequence of several unrelated emoji.

# Starting moves

Exactly ${STARTER_MOVE_COUNT} moves well-suited to this fighter's nature — the kind of starting moveset a player would want. Prefer moves that are thematically fitting and varied, not near-synonyms of one idea. Mix registers where it fits the fighter: a literal physical move, a thematic or psychological move, a signature move unique to what this fighter is. For a jaguar: "bite", "pounce", "stalk". For a donut: "entice", "inner void", "sugar rush". Keep each move name short (1-4 words), plain text, no explanation, and don't repeat the fighter's own name as a move.

Call set_fighter_profile with hp, speed, emoji, and the ${STARTER_MOVE_COUNT} moves.`;
