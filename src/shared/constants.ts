/**
 * VISITORS — constants: creature roster (40 species), bait, timings (spec §1-12).
 */

import type { Creature, BaitOption } from "./types";

/**
 * Bait options (spec §11): user selects one daily.
 * Each has a rareWeightMultiplier that boosts rare creature spawn chances.
 */
export const BAIT_OPTIONS: Record<string, BaitOption> = {
  seed: {
    type: "seed",
    label: "Seed Mix (Basic)",
    rareWeightMultiplier: 1.0,
  },
  nectar: {
    type: "nectar",
    label: "Sweet Nectar (Good)",
    rareWeightMultiplier: 1.2,
  },
  moss: {
    type: "moss",
    label: "Damp Moss (Premium)",
    rareWeightMultiplier: 1.5,
  },
  meat: {
    type: "meat",
    label: "Meat Scraps (Good)",
    rareWeightMultiplier: 1.2,
  },
  fish: {
    type: "fish",
    label: "Fish Bait (Premium)",
    rareWeightMultiplier: 1.5,
  },
};

/**
 * Creature roster: 40 species from 5 archetypes x 8 variants, plus 2 one-of-ones.
 * (spec §4, §9: combinatorial generation keeps asset workload feasible).
 * Base weight by rarity (spec §3):
 * - Common: 100 (20 species)
 * - Uncommon: 30 (12 species)
 * - Rare: 6 (6 species)
 * - One-of-one: 1 (2 migratory specials)
 */
export const ROSTER: Creature[] = [
  // === COMMON (20) ===
  // Bird variants (5x8=40; we'll use 4 for common birds)
  {
    id: "thistlewren_seed_1",
    name: "Thistlewren",
    rarity: "common",
    baitAffinity: ["seed"],
    archetype: "bird",
    variant: 0,
    isOneOfOne: false,
  },
  {
    id: "thistlewren_seed_2",
    name: "Thistlewren (Speckled)",
    rarity: "common",
    baitAffinity: ["seed"],
    archetype: "bird",
    variant: 1,
    isOneOfOne: false,
  },
  {
    id: "dapplemoth_nectar_1",
    name: "Dapplemoth",
    rarity: "common",
    baitAffinity: ["nectar"],
    archetype: "moth",
    variant: 0,
    isOneOfOne: false,
  },
  {
    id: "dapplemoth_nectar_2",
    name: "Dapplemoth (Golden)",
    rarity: "common",
    baitAffinity: ["nectar"],
    archetype: "moth",
    variant: 1,
    isOneOfOne: false,
  },
  {
    id: "brushmouse_seed_1",
    name: "Brushmouse",
    rarity: "common",
    baitAffinity: ["seed"],
    archetype: "mammal",
    variant: 0,
    isOneOfOne: false,
  },
  {
    id: "brushmouse_seed_2",
    name: "Brushmouse (Russet)",
    rarity: "common",
    baitAffinity: ["seed"],
    archetype: "mammal",
    variant: 1,
    isOneOfOne: false,
  },
  {
    id: "peepers_moss_1",
    name: "Peepers",
    rarity: "common",
    baitAffinity: ["moss"],
    archetype: "amphibian",
    variant: 0,
    isOneOfOne: false,
  },
  {
    id: "peepers_moss_2",
    name: "Peepers (Crimson-eyed)",
    rarity: "common",
    baitAffinity: ["moss"],
    archetype: "amphibian",
    variant: 1,
    isOneOfOne: false,
  },
  {
    id: "dotfly_nectar_1",
    name: "Dotfly",
    rarity: "common",
    baitAffinity: ["nectar"],
    archetype: "insect",
    variant: 0,
    isOneOfOne: false,
  },
  {
    id: "dotfly_nectar_2",
    name: "Dotfly (Azure)",
    rarity: "common",
    baitAffinity: ["nectar"],
    archetype: "insect",
    variant: 1,
    isOneOfOne: false,
  },
  // Remaining 10 common (filling slots via variant combos)
  {
    id: "wrenlet_seed_3",
    name: "Wrenlet",
    rarity: "common",
    baitAffinity: ["seed"],
    archetype: "bird",
    variant: 2,
    isOneOfOne: false,
  },
  {
    id: "wrenlet_seed_4",
    name: "Wrenlet (Pale)",
    rarity: "common",
    baitAffinity: ["seed"],
    archetype: "bird",
    variant: 3,
    isOneOfOne: false,
  },
  {
    id: "lacewing_moss_1",
    name: "Lacewing",
    rarity: "common",
    baitAffinity: ["moss"],
    archetype: "insect",
    variant: 2,
    isOneOfOne: false,
  },
  {
    id: "lacewing_moss_2",
    name: "Lacewing (Amber)",
    rarity: "common",
    baitAffinity: ["moss"],
    archetype: "insect",
    variant: 3,
    isOneOfOne: false,
  },
  {
    id: "fieldmouse_meat_1",
    name: "Fieldmouse",
    rarity: "common",
    baitAffinity: ["meat"],
    archetype: "mammal",
    variant: 2,
    isOneOfOne: false,
  },
  {
    id: "fieldmouse_meat_2",
    name: "Fieldmouse (Fawn)",
    rarity: "common",
    baitAffinity: ["meat"],
    archetype: "mammal",
    variant: 3,
    isOneOfOne: false,
  },
  {
    id: "greentoad_moss_1",
    name: "Greentoad",
    rarity: "common",
    baitAffinity: ["moss"],
    archetype: "amphibian",
    variant: 2,
    isOneOfOne: false,
  },
  {
    id: "greentoad_moss_2",
    name: "Greentoad (Jade)",
    rarity: "common",
    baitAffinity: ["moss"],
    archetype: "amphibian",
    variant: 3,
    isOneOfOne: false,
  },
  {
    id: "owletfly_nectar_3",
    name: "Owletfly",
    rarity: "common",
    baitAffinity: ["nectar"],
    archetype: "insect",
    variant: 4,
    isOneOfOne: false,
  },
  {
    id: "owletfly_nectar_4",
    name: "Owletfly (Copper)",
    rarity: "common",
    baitAffinity: ["nectar"],
    archetype: "insect",
    variant: 5,
    isOneOfOne: false,
  },

  // === UNCOMMON (12) ===
  {
    id: "coalpaw_meat_1",
    name: "Coalpaw",
    rarity: "uncommon",
    baitAffinity: ["meat"],
    archetype: "mammal",
    variant: 4,
    isOneOfOne: false,
  },
  {
    id: "coalpaw_meat_2",
    name: "Coalpaw (Sable)",
    rarity: "uncommon",
    baitAffinity: ["meat"],
    archetype: "mammal",
    variant: 5,
    isOneOfOne: false,
  },
  {
    id: "verdigris_toad_moss_1",
    name: "Verdigris Toad",
    rarity: "uncommon",
    baitAffinity: ["moss"],
    archetype: "amphibian",
    variant: 4,
    isOneOfOne: false,
  },
  {
    id: "verdigris_toad_moss_2",
    name: "Verdigris Toad (Slate)",
    rarity: "uncommon",
    baitAffinity: ["moss"],
    archetype: "amphibian",
    variant: 5,
    isOneOfOne: false,
  },
  {
    id: "shadowmoth_meat_1",
    name: "Shadowmoth",
    rarity: "uncommon",
    baitAffinity: ["meat"],
    archetype: "moth",
    variant: 2,
    isOneOfOne: false,
  },
  {
    id: "shadowmoth_meat_2",
    name: "Shadowmoth (Burgundy)",
    rarity: "uncommon",
    baitAffinity: ["meat"],
    archetype: "moth",
    variant: 3,
    isOneOfOne: false,
  },
  {
    id: "birdtalon_seed_1",
    name: "Birdtalon",
    rarity: "uncommon",
    baitAffinity: ["seed"],
    archetype: "bird",
    variant: 4,
    isOneOfOne: false,
  },
  {
    id: "birdtalon_seed_2",
    name: "Birdtalon (Slate)",
    rarity: "uncommon",
    baitAffinity: ["seed"],
    archetype: "bird",
    variant: 5,
    isOneOfOne: false,
  },
  {
    id: "pixelfly_fish_1",
    name: "Pixelfly",
    rarity: "uncommon",
    baitAffinity: ["fish"],
    archetype: "insect",
    variant: 6,
    isOneOfOne: false,
  },
  {
    id: "pixelfly_fish_2",
    name: "Pixelfly (Iridescent)",
    rarity: "uncommon",
    baitAffinity: ["fish"],
    archetype: "insect",
    variant: 7,
    isOneOfOne: false,
  },
  {
    id: "fernhawk_nectar_1",
    name: "Fernhawk",
    rarity: "uncommon",
    baitAffinity: ["nectar"],
    archetype: "bird",
    variant: 6,
    isOneOfOne: false,
  },
  {
    id: "fernhawk_nectar_2",
    name: "Fernhawk (Verdant)",
    rarity: "uncommon",
    baitAffinity: ["nectar"],
    archetype: "bird",
    variant: 7,
    isOneOfOne: false,
  },

  // === RARE (6) ===
  {
    id: "skyglass_heron_fish",
    name: "Skyglass Heron",
    rarity: "rare",
    baitAffinity: ["fish"],
    archetype: "bird",
    variant: 6,
    isOneOfOne: false,
  },
  {
    id: "emberfox_nectar",
    name: "Emberfox",
    rarity: "rare",
    baitAffinity: ["nectar"],
    archetype: "mammal",
    variant: 6,
    isOneOfOne: false,
  },
  {
    id: "midnight_moth_meat",
    name: "Midnight Moth",
    rarity: "rare",
    baitAffinity: ["meat"],
    archetype: "moth",
    variant: 4,
    isOneOfOne: false,
  },
  {
    id: "crystalwing_insect",
    name: "Crystalwing",
    rarity: "rare",
    baitAffinity: ["nectar"],
    archetype: "insect",
    variant: 5,
    isOneOfOne: false,
  },
  {
    id: "goldenheron_seed",
    name: "Goldenheron",
    rarity: "rare",
    baitAffinity: ["seed"],
    archetype: "bird",
    variant: 7,
    isOneOfOne: false,
  },
  {
    id: "shimmer_toad_moss",
    name: "Shimmer Toad",
    rarity: "rare",
    baitAffinity: ["moss"],
    archetype: "amphibian",
    variant: 6,
    isOneOfOne: false,
  },

  // === MIGRATORY ONE-OF-ONES (2) ===
  {
    id: "bramble",
    name: "Bramble, the Moth-Owl",
    rarity: "migratory",
    baitAffinity: ["seed"],
    archetype: "moth",
    variant: 6,
    isOneOfOne: true,
  },
  {
    id: "pip",
    name: "Pip, the Garden Sprite",
    rarity: "migratory",
    baitAffinity: ["moss"],
    archetype: "mammal",
    variant: 7,
    isOneOfOne: true,
  },
];

/**
 * Base weight for each rarity tier in visit rolls (spec §3).
 */
export const RARITY_WEIGHTS: Record<string, number> = {
  common: 100,
  uncommon: 30,
  rare: 6,
  migratory: 1,
};

/**
 * Visit computation timing (spec §3, §11).
 */
export const ROLL_INTERVAL_MS = 8 * 60 * 60 * 1000; // 8 hours
export const MAX_ROLLS = 6; // Maximum rolls per /api/init
export const MIN_AWAY_MS = 4 * 60 * 60 * 1000; // 4 hours minimum
export const CLAMP_MAX_MS = 48 * 60 * 60 * 1000; // Cap at 48h to prevent week-long backlog abuse

/**
 * Streak mechanic (spec §11).
 * Streak increments once per UTC calendar day if user opens + sets bait.
 * Missing a full calendar day resets to 0.
 * Max bonus at 14+ days: +50% to rare weights.
 */
export const STREAK_BONUS_AT = 14;
export const STREAK_BONUS_MAX = 0.5; // +50%

/**
 * Calculate streak bonus multiplier (spec §3).
 * Linear ramp: min(1 + streak * 0.036, 1.5)
 * At 14 days: 1 + 14*0.036 = 1.504, capped at 1.5
 */
export function streakBonusMultiplier(streak: number): number {
  return Math.min(1 + streak * 0.036, 1.5);
}

/**
 * UTC calendar date string (YYYY-MM-DD) for a timestamp (spec §11).
 * Streak logic compares by date string, not raw elapsed ms, to avoid
 * timezone-boundary edge cases (e.g. a 20h gap that crosses UTC midnight
 * twice should not both increment AND reset the streak in the same call).
 */
export function utcDateString(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

/**
 * Whole-day difference between two UTC date strings (b - a), e.g.
 * daysBetweenUtcDates("2026-07-07", "2026-07-08") === 1.
 */
export function daysBetweenUtcDates(a: string, b: string): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  const da = Date.parse(`${a}T00:00:00Z`);
  const db = Date.parse(`${b}T00:00:00Z`);
  return Math.round((db - da) / msPerDay);
}

/**
 * Collection completion (40 species total for 100%).
 */
export const TOTAL_CREATURES = ROSTER.length;
