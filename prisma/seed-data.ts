// Hardcoded draft-pool data. Seeding makes NO LLM calls: every number here was
// generated once by the real model and captured so a `db reset` costs nothing
// and always produces the same, good-quality pool.
//
// To refresh or extend this, play the fighters/moves you want in a dev battle
// so the real model fills the cache, then re-export from the dev DB rather
// than hand-writing numbers.

import type { StatusEffectSpec } from "../src/lib/status-effects";

export type SeedMove = {
  text: string;
  // Per (fighter, move): how well this fighter performs it.
  capability: number;
  // Intrinsic to the move, shared by every fighter that uses it.
  criticalHitRate: number;
  goofiness: number;
};

export type SeedFighter = {
  name: string;
  hp: number;
  speed: number;
  emoji: string;
  moves: SeedMove[];
};

export const SEED_FIGHTERS: SeedFighter[] = [
  {
    name: "jaguar",
    hp: 65,
    speed: 62,
    emoji: "🐆",
    moves: [
      { text: "Bite", capability: 127, criticalHitRate: 18, goofiness: 5 },
      { text: "Pounce", capability: 105, criticalHitRate: 12, goofiness: 15 },
      { text: "Stalk", capability: 95, criticalHitRate: 5, goofiness: 15 },
    ],
  },
  {
    name: "donut",
    hp: 20,
    speed: 0,
    emoji: "🍩",
    moves: [
      { text: "Sugar Rush", capability: 72, criticalHitRate: 8, goofiness: 60 },
      { text: "Inner Void", capability: 95, criticalHitRate: 8, goofiness: 5 },
      { text: "Glaze Coat", capability: 85, criticalHitRate: 3, goofiness: 25 },
    ],
  },
  {
    name: "grizzly bear",
    hp: 75,
    speed: 50,
    emoji: "🐻",
    moves: [
      { text: "Maul", capability: 115, criticalHitRate: 8, goofiness: 5 },
      { text: "Hibernation", capability: 105, criticalHitRate: 3, goofiness: 15 },
      { text: "Roar", capability: 95, criticalHitRate: 3, goofiness: 15 },
    ],
  },
  {
    name: "toaster oven",
    hp: 45,
    speed: 0,
    emoji: "🔥",
    moves: [
      { text: "Toast Blast", capability: 85, criticalHitRate: 15, goofiness: 75 },
      { text: "Heat Exhaustion", capability: 85, criticalHitRate: 8, goofiness: 25 },
      { text: "Crumb Cloud", capability: 72, criticalHitRate: 8, goofiness: 65 },
    ],
  },
  {
    name: "storm cloud",
    hp: 35,
    speed: 85,
    emoji: "⛈️",
    moves: [
      { text: "Downpour", capability: 115, criticalHitRate: 5, goofiness: 15 },
      { text: "Charge Up", capability: 92, criticalHitRate: 3, goofiness: 5 },
      { text: "Static Field", capability: 88, criticalHitRate: 3, goofiness: 5 },
    ],
  },
  {
    name: "octopus",
    hp: 35,
    speed: 65,
    emoji: "🐙",
    moves: [
      { text: "Ink Cloud", capability: 95, criticalHitRate: 8, goofiness: 25 },
      { text: "Tentacle Whip", capability: 105, criticalHitRate: 22, goofiness: 35 },
      { text: "Camouflage", capability: 115, criticalHitRate: 5, goofiness: 10 },
    ],
  },
  {
    name: "scarecrow",
    hp: 30,
    speed: 5,
    emoji: "🌾",
    moves: [
      { text: "Straw Flail", capability: 72, criticalHitRate: 8, goofiness: 65 },
      { text: "Crow Scatter", capability: 85, criticalHitRate: 15, goofiness: 35 },
      { text: "Unsettle", capability: 85, criticalHitRate: 8, goofiness: 15 },
    ],
  },
  {
    name: "vending machine",
    hp: 75,
    speed: 0,
    emoji: "🤖",
    moves: [
      { text: "Dispense", capability: 105, criticalHitRate: 5, goofiness: 25 },
      { text: "Coin Slot", capability: 95, criticalHitRate: 25, goofiness: 85 },
      { text: "Jam", capability: 85, criticalHitRate: 8, goofiness: 35 },
    ],
  },
  {
    name: "phoenix",
    hp: 100,
    speed: 75,
    emoji: "🔥",
    moves: [
      { text: "Immolate", capability: 115, criticalHitRate: 8, goofiness: 0 },
      { text: "Rise from Ashes", capability: 120, criticalHitRate: 8, goofiness: 15 },
      { text: "Dive Bomb", capability: 105, criticalHitRate: 15, goofiness: 25 },
    ],
  },
  {
    name: "garden gnome",
    hp: 35,
    speed: 5,
    emoji: "🧙",
    moves: [
      { text: "Gnome Rush", capability: 25, criticalHitRate: 15, goofiness: 75 },
      { text: "Ceramic Shard", capability: 85, criticalHitRate: 28, goofiness: 15 },
      { text: "Garden's Blessing", capability: 75, criticalHitRate: 8, goofiness: 15 },
    ],
  },
  {
    name: "tidal wave",
    hp: 90,
    speed: 75,
    emoji: "🌊",
    moves: [
      { text: "Surge", capability: 115, criticalHitRate: 8, goofiness: 15 },
      { text: "Drown", capability: 115, criticalHitRate: 15, goofiness: 5 },
      { text: "Undertow", capability: 105, criticalHitRate: 15, goofiness: 5 },
    ],
  },
  {
    name: "cactus",
    hp: 75,
    speed: 0,
    emoji: "🌵",
    moves: [
      { text: "Needle Barrage", capability: 95, criticalHitRate: 32, goofiness: 5 },
      { text: "Root Down", capability: 95, criticalHitRate: 8, goofiness: 35 },
      { text: "Drought", capability: 85, criticalHitRate: 3, goofiness: 0 },
    ],
  },
  {
    name: "disco ball",
    hp: 55,
    speed: 0,
    emoji: "🪩",
    moves: [
      { text: "Blinding Shine", capability: 95, criticalHitRate: 25, goofiness: 15 },
      { text: "Groove Pulse", capability: 2, criticalHitRate: 8, goofiness: 75 },
      { text: "Refract", capability: 95, criticalHitRate: 3, goofiness: 5 },
    ],
  },
  {
    name: "chess grandmaster",
    hp: 40,
    speed: 25,
    emoji: "♟️",
    moves: [
      { text: "Gambit", capability: 85, criticalHitRate: 28, goofiness: 35 },
      { text: "Calculated Strike", capability: 65, criticalHitRate: 28, goofiness: 5 },
      { text: "Endgame", capability: 85, criticalHitRate: 25, goofiness: 15 },
    ],
  },
  {
    name: "black hole",
    hp: 127,
    speed: 0,
    emoji: "🕳️",
    moves: [
      { text: "Event Horizon", capability: 127, criticalHitRate: 8, goofiness: 5 },
      { text: "Gravity Well", capability: 127, criticalHitRate: 8, goofiness: 5 },
      { text: "Singularity Collapse", capability: 127, criticalHitRate: 42, goofiness: 15 },
    ],
  },
  {
    name: "rubber duck",
    hp: 21,
    speed: 5,
    emoji: "🦆",
    moves: [
      { text: "Squeak", capability: 85, criticalHitRate: 3, goofiness: 75 },
      { text: "Buoyant Bounce", capability: 78, criticalHitRate: 8, goofiness: 65 },
      { text: "Slick Evasion", capability: 68, criticalHitRate: 5, goofiness: 25 },
    ],
  },
  {
    name: "whale",
    hp: 105,
    speed: 35,
    emoji: "🐋",
    moves: [
      { text: "breach", capability: 116, criticalHitRate: 28, goofiness: 3 },
      { text: "sonar pulse", capability: 98, criticalHitRate: 12, goofiness: 8 },
      { text: "flukes", capability: 96, criticalHitRate: 48, goofiness: 65 },
    ],
  },
  {
    name: "cockroach",
    hp: 38,
    speed: 58,
    emoji: "🪳",
    moves: [
      { text: "scurry", capability: 89, criticalHitRate: 8, goofiness: 35 },
      // Move traits are global, so "bite" keeps the jaguar's captured values.
      { text: "bite", capability: 32, criticalHitRate: 18, goofiness: 5 },
      { text: "survive", capability: 116, criticalHitRate: 3, goofiness: 0 },
    ],
  },
];

// Common conditions, pre-judged so ordinary play never pays to discover them.
// Anything not listed is judged live on first sight and cached from then on.
// The `effects` are the engine-applied half of each condition (see
// src/lib/status-effects.ts); valence was captured from the model, the
// effects were set by hand when the effect system landed and follow the
// magnitudes the status prompt teaches, and persistence with its clear chance
// was set by hand when timed/lingering landed (2026-09-13): the classic
// afflictions and the over-time conditions linger, everything else is timed
// and so has no clear chance.
export type SeedStatus = {
  name: string;
  persistence: "timed" | "lingering";
  // Only for a lingering status; 0 when timed.
  clearChance: number;
  valence: "boon" | "bane";
  effects: StatusEffectSpec[];
};

export const SEED_STATUSES: SeedStatus[] = [
  { name: "asleep", persistence: "lingering", clearChance: 30, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 100 }] },
  {
    name: "burning",
    persistence: "lingering",
    clearChance: 5,
    valence: "bane",
    effects: [
      { kind: "damage_over_time", magnitude: 8 },
      { kind: "attack_modifier", magnitude: -10 },
    ],
  },
  { name: "poisoned", persistence: "lingering", clearChance: 0, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 10 }] },
  {
    name: "frozen",
    persistence: "lingering",
    clearChance: 20,
    valence: "bane",
    effects: [
      { kind: "skip_turn", magnitude: 100 },
      { kind: "defense_modifier", magnitude: -20 },
    ],
  },
  { name: "confused", persistence: "lingering", clearChance: 30, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 33 }] },
  { name: "blinded", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -30 }] },
  { name: "stunned", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 100 }] },
  { name: "startled", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 40 }] },
  {
    name: "soaked",
    persistence: "timed",
    clearChance: 0,
    valence: "bane",
    effects: [
      { kind: "defense_modifier", magnitude: -15 },
      { kind: "speed_modifier", magnitude: -10 },
    ],
  },
  { name: "seeded", persistence: "lingering", clearChance: 0, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 8 }] },
  { name: "fatigued", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -25 }] },
  { name: "muscles tired", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -30 }] },
  { name: "paralysed", persistence: "lingering", clearChance: 10, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 25 }, { kind: "speed_modifier", magnitude: -50 }] },
  { name: "slowed", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "speed_modifier", magnitude: -40 }] },
  { name: "exposed", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -25 }] },
  { name: "claws sharpened", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 25 }] },
  { name: "focused", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 15 }] },
  { name: "enraged", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 30 }] },
  { name: "shielded", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "defense_modifier", magnitude: 40 }] },
  { name: "camouflaged", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "defense_modifier", magnitude: 20 }] },
  { name: "regenerating", persistence: "lingering", clearChance: 5, valence: "boon", effects: [{ kind: "heal_over_time", magnitude: 10 }] },
  { name: "blessed", persistence: "lingering", clearChance: 5, valence: "boon", effects: [{ kind: "heal_over_time", magnitude: 6 }] },
  { name: "energised", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "speed_modifier", magnitude: 30 }] },
  // The everyday after-effects the referee prompt suggests, so ordinary play
  // never pays to discover them.
  { name: "bleeding", persistence: "lingering", clearChance: 5, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 6 }] },
  { name: "bruised", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -10 }] },
  { name: "dazed", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 20 }] },
  { name: "winded", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -15 }] },
  { name: "off balance", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -15 }] },
  { name: "rattled", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -10 }] },
  { name: "unnerved", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -12 }] },
  { name: "terrified", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -20 }, { kind: "skip_turn", magnitude: 15 }] },
  { name: "distracted", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 15 }] },
  { name: "singed", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 4 }] },
  { name: "chilled", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "speed_modifier", magnitude: -25 }] },
  { name: "sticky", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "speed_modifier", magnitude: -30 }] },
  { name: "deafened", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 10 }] },
  { name: "cracked", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -25 }] },
  { name: "dented", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -15 }] },
  { name: "dizzy", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 25 }] },
  { name: "overheated", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 5 }, { kind: "attack_modifier", magnitude: -10 }] },
  { name: "sharpened", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 20 }] },
  { name: "hardened", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "defense_modifier", magnitude: 30 }] },
  { name: "charged up", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 25 }] },
  { name: "warmed up", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "speed_modifier", magnitude: 15 }, { kind: "attack_modifier", magnitude: 10 }] },
  { name: "inspired", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 15 }] },
  // Immunity, goofiness, and crit chance: set by hand when those kinds landed.
  { name: "keen-eyed", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "crit_modifier", magnitude: 25 }] },
  { name: "locked on", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "crit_modifier", magnitude: 30 }] },
  { name: "shaking", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "crit_modifier", magnitude: -20 }, { kind: "attack_modifier", magnitude: -10 }] },
  { name: "immune", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "immunity", magnitude: 100 }] },
  { name: "intangible", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "immunity", magnitude: 100 }] },
  { name: "evasive", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "immunity", magnitude: 30 }] },
  { name: "stinky", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "goofiness_modifier", magnitude: 15 }] },
  { name: "covered in custard", persistence: "timed", clearChance: 0, valence: "bane", effects: [{ kind: "goofiness_modifier", magnitude: 25 }] },
  { name: "deadpan", persistence: "timed", clearChance: 0, valence: "boon", effects: [{ kind: "goofiness_modifier", magnitude: -20 }] },
];
