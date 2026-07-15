/**
 * VISITORS — shared domain types (spec §1-12).
 * CONTRACT FILE: server and client both import from here.
 */

/**
 * Rarity tiers (spec §4).
 */
export type RarityTier = "common" | "uncommon" | "rare" | "migratory";

/**
 * Creature definition (spec §4).
 * Creatures are combinatorial: 5 base archetypes x 8 palette variants = 40 species
 * + 2 migratory one-of-ones (Bramble, Pip).
 */
export interface Creature {
  /** Unique identifier e.g. "thistlewren", "bramble" */
  id: string;
  /** Display name */
  name: string;
  /** Rarity tier determining base weight in visit rolls */
  rarity: RarityTier;
  /** Which bait(s) this creature prefers (affects weight in visit rolls) */
  baitAffinity: BaitType[];
  /** Base archetype (bird, moth, mammal, amphibian, insect) for art generation */
  archetype: "bird" | "moth" | "mammal" | "amphibian" | "insect";
  /** Palette variant index (0-7) for combinatorial rendering */
  variant: number;
  /** True if this is a migratory one-of-one */
  isOneOfOne: boolean;
}

/**
 * Bait types (spec §11): user selects one per day to influence visit rolls.
 */
export type BaitType = "seed" | "nectar" | "meat" | "moss" | "fish";

export interface BaitOption {
  type: BaitType;
  label: string;
  /** Multiplier on rare-creature weight */
  rareWeightMultiplier: number;
}

/**
 * A single visit event (one creature arrived during a roll).
 */
export interface VisitEvent {
  /** Creature ID that visited */
  creatureId: string;
  /** Timestamp when computed (user's last /api/init call) */
  arrivedAt: number;
  /** Was this visit brand-new (unseen by user yet)? */
  unseen: boolean;
}

/**
 * User's persistent garden state (spec §6).
 */
export interface GardenState {
  userId: string;
  /** Last time user called /api/init (when visits were computed) */
  lastVisitTs: number;
  /** Current streak (increments daily if user opens + sets bait, resets to 0 if 1 full day missed) */
  streak: number;
  /** Current selected bait type (for tonight's rolls) */
  currentBaitId: BaitType;
  /** Total visit count across all rolls */
  totalVisits: number;
  /** UTC calendar date (YYYY-MM-DD) the streak was last credited, compared by date string per spec §11 */
  lastStreakDate: string;
  /** Timestamp of the last bait *change* (not re-selection), used to enforce the one-change-per-roll-window rule (spec §7) */
  lastBaitChangeTs: number;
}

/**
 * Collection entry: tracks visit count for each collected creature.
 */
export interface CollectionEntry {
  creatureId: string;
  visitCount: number;
}

/**
 * Migratory creature state (spec §5): a single global instance per one-of-one.
 */
export interface MigratoryCreature {
  creatureId: string;
  /** Current garden holder's user ID */
  currentGardenUserId: string;
  /** When this creature arrived in its current garden (for 72h expiry check) */
  arrivedAt: number;
  /** Journey log: last 20 stops with user ID and timestamp */
  journeyLog: Array<{ userId: string; ts: number }>;
}

/**
 * Migration event (for public feed, spec §5).
 */
export interface MigrationEvent {
  creatureId: string;
  fromUserId: string;
  toUserId: string;
  ts: number;
}

/**
 * API response shapes (spec §7).
 */
export interface InitResponse {
  /** Garden state + computation results */
  garden: GardenState;
  /** New visits discovered in this compute pass */
  newVisits: VisitEvent[];
  /** User's full collection (all creatures + visit counts) */
  collection: CollectionEntry[];
  /** Current distinct species collected (for progress %) */
  distinctSpecies: number;
}

export interface BaitSelectResponse {
  garden: GardenState;
  accepted: boolean;
  reason?: string;
}

export interface CollectionResponse {
  collection: CollectionEntry[];
  distinctSpecies: number;
  completionPercent: number;
}

export interface MigratoryJourneyResponse {
  creature: Creature;
  /** Current holder (username when known — social envy is the point). */
  current: {
    isHeld: boolean;
    arrivedAt: number;
    /** Live holder username when someone has it. */
    holderUsername?: string;
  };
  journey: Array<{
    description: string;
    ts: number;
    /** Real holder when known (u/name drama on the feed). */
    userId?: string;
  }>;
}

/** Public peek at another gardener (visit-a-friend). */
export interface PublicGardenResponse {
  username: string;
  streak: number;
  currentBaitId: BaitType;
  totalVisits: number;
  distinctSpecies: number;
  /** Top collected creature ids (sample). */
  topCreatures: string[];
  /** Migratory held here, if any. */
  holdingMigratoryId?: string;
}
