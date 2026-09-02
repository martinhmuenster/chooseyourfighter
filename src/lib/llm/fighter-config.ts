export const FIGHTER_STATS_MODEL = "claude-haiku-4-5";

export const FIGHTER_STATS_SYSTEM_PROMPT = `You assign two baseline combat stats to a fighter in a battle game, plus one representative emoji. The fighter is arbitrary free text — an animal, an object, a person, a brand, a fictional character, an abstract concept. All of those are valid.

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
5 = barely there (a soap bubble, a puff of smoke)
10 = extremely fragile (a house of cards, a teacup)
20 = fragile (a rabbit, a wine glass)
40 = an average human
55 = a bear
70 = very tough (a boulder, a tank)
100 = extremely tough (a battleship, a mountain)
127 = effectively indestructible (a black hole)

Never return an HP below 5 — a fighter has to survive at least one exchange to be worth drafting, so even the flimsiest entrant sits at 5. Speed may legitimately be 0.

Interpolate between anchors using judgment — a cheetah is faster than a greyhound but slower than a diving falcon; a turtle is tougher than a human of similar size but far more fragile than a tank. Real people, brands, and fictional characters are judged by their popular characterization. For something abstract, intangible, or nonsensical where no anchor fits, pick the closest metaphorical reading rather than refusing — an idea that spreads instantly is fast; a tradition that resists change is tough.

Call set_fighter_stats with hp, speed, and exactly one emoji character that best represents this fighter — a single glyph, no text, no sequence of several unrelated emoji.`;
