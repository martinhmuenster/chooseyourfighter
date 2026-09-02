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
// src/lib/status-effects.ts); clearChance and valence were captured from the
// model, the effects were set by hand when the effect system landed and
// follow the magnitudes the status prompt teaches.
export type SeedStatus = {
  name: string;
  clearChance: number;
  valence: "boon" | "bane";
  effects: StatusEffectSpec[];
};

export const SEED_STATUSES: SeedStatus[] = [
  { name: "asleep", clearChance: 30, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 100 }] },
  {
    name: "burning",
    clearChance: 10,
    valence: "bane",
    effects: [
      { kind: "damage_over_time", magnitude: 8 },
      { kind: "attack_modifier", magnitude: -10 },
    ],
  },
  { name: "poisoned", clearChance: 10, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 10 }] },
  {
    name: "frozen",
    clearChance: 30,
    valence: "bane",
    effects: [
      { kind: "skip_turn", magnitude: 100 },
      { kind: "defense_modifier", magnitude: -20 },
    ],
  },
  { name: "confused", clearChance: 30, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 33 }] },
  { name: "blinded", clearChance: 40, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -30 }] },
  { name: "stunned", clearChance: 45, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 100 }] },
  { name: "startled", clearChance: 80, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 40 }] },
  {
    name: "soaked",
    clearChance: 20,
    valence: "bane",
    effects: [
      { kind: "defense_modifier", magnitude: -15 },
      { kind: "speed_modifier", magnitude: -10 },
    ],
  },
  { name: "seeded", clearChance: 0, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 8 }] },
  { name: "fatigued", clearChance: 15, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -25 }] },
  { name: "muscles tired", clearChance: 15, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -30 }] },
  { name: "paralysed", clearChance: 10, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 25 }, { kind: "speed_modifier", magnitude: -50 }] },
  { name: "slowed", clearChance: 15, valence: "bane", effects: [{ kind: "speed_modifier", magnitude: -40 }] },
  { name: "exposed", clearChance: 20, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -25 }] },
  { name: "claws sharpened", clearChance: 0, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 25 }] },
  { name: "focused", clearChance: 15, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 15 }] },
  { name: "enraged", clearChance: 15, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 30 }] },
  { name: "shielded", clearChance: 10, valence: "boon", effects: [{ kind: "defense_modifier", magnitude: 40 }] },
  { name: "camouflaged", clearChance: 15, valence: "boon", effects: [{ kind: "defense_modifier", magnitude: 20 }] },
  { name: "regenerating", clearChance: 5, valence: "boon", effects: [{ kind: "heal_over_time", magnitude: 10 }] },
  { name: "blessed", clearChance: 5, valence: "boon", effects: [{ kind: "heal_over_time", magnitude: 6 }] },
  { name: "energised", clearChance: 15, valence: "boon", effects: [{ kind: "speed_modifier", magnitude: 30 }] },
  // The everyday after-effects the referee prompt suggests, so ordinary play
  // never pays to discover them.
  { name: "bleeding", clearChance: 10, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 6 }] },
  { name: "bruised", clearChance: 15, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -10 }] },
  { name: "dazed", clearChance: 50, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 20 }] },
  { name: "winded", clearChance: 30, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -15 }] },
  { name: "off balance", clearChance: 50, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -15 }] },
  { name: "rattled", clearChance: 40, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -10 }] },
  { name: "unnerved", clearChance: 35, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -12 }] },
  { name: "terrified", clearChance: 25, valence: "bane", effects: [{ kind: "attack_modifier", magnitude: -20 }, { kind: "skip_turn", magnitude: 15 }] },
  { name: "distracted", clearChance: 50, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 15 }] },
  { name: "singed", clearChance: 20, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 4 }] },
  { name: "chilled", clearChance: 20, valence: "bane", effects: [{ kind: "speed_modifier", magnitude: -25 }] },
  { name: "sticky", clearChance: 25, valence: "bane", effects: [{ kind: "speed_modifier", magnitude: -30 }] },
  { name: "deafened", clearChance: 30, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 10 }] },
  { name: "cracked", clearChance: 0, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -25 }] },
  { name: "dented", clearChance: 0, valence: "bane", effects: [{ kind: "defense_modifier", magnitude: -15 }] },
  { name: "dizzy", clearChance: 40, valence: "bane", effects: [{ kind: "skip_turn", magnitude: 25 }] },
  { name: "overheated", clearChance: 20, valence: "bane", effects: [{ kind: "damage_over_time", magnitude: 5 }, { kind: "attack_modifier", magnitude: -10 }] },
  { name: "sharpened", clearChance: 0, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 20 }] },
  { name: "hardened", clearChance: 0, valence: "boon", effects: [{ kind: "defense_modifier", magnitude: 30 }] },
  { name: "charged up", clearChance: 5, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 25 }] },
  { name: "warmed up", clearChance: 10, valence: "boon", effects: [{ kind: "speed_modifier", magnitude: 15 }, { kind: "attack_modifier", magnitude: 10 }] },
  { name: "inspired", clearChance: 15, valence: "boon", effects: [{ kind: "attack_modifier", magnitude: 15 }] },
];
