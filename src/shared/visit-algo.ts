/**
 * VISITORS — deterministic visit computation algorithm (spec §3).
 * Pure function: same inputs always produce identical visit rolls (idempotent, safe for retries).
 */

import {
  CLAMP_MAX_MS,
  MAX_ROLLS,
  MIN_AWAY_MS,
  ROLL_INTERVAL_MS,
  RARITY_WEIGHTS,
  ROSTER,
  streakBonusMultiplier,
} from "./constants";
import type { Creature, BaitType } from "./types";

/**
 * xmur3 hash function (seeding for PRNG).
 * Deterministic string → number seed.
 */
function xmur3(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 0x85ebca6b);
  }
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * mulberry32 PRNG: takes a seed, returns stateful rng.next() function.
 * Produces deterministic sequence from same seed.
 */
interface PRNG {
  next(): number; // [0, 1)
}

function mulberry32(a: number): PRNG {
  let m = a;
  return {
    next(): number {
      m |= 0;
      m = (m + 0x6d2b79f5) | 0;
      let t = Math.imul(m ^ (m >>> 15), 1 | m);
      t = (t + Math.imul(m ^ (t >>> 7), 61 | m)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/**
 * Bait affinity multiplier: boost weight if creature prefers this bait.
 * Otherwise 1.0 baseline.
 */
function baitAffinityMultiplier(creature: Creature, baitId: BaitType): number {
  return creature.baitAffinity.includes(baitId) ? 1.5 : 1.0;
}


/**
 * Core visit computation: deterministic seeded roll of creatures.
 *
 * @param userId - User's ID (for seed)
 * @param lastVisitTs - Previous /api/init timestamp (for seed + elapsed calc)
 * @param currentBaitId - Selected bait type (affects weights)
 * @param streak - Current daily streak (multiplies rare weights)
 * @param now - Current timestamp (for elapsed calc)
 * @param renownMult - Soft rare-weight mult from Reddit renown (default 1)
 * @returns Array of creature IDs visited (in order)
 */
export function computeVisits(
  userId: string,
  lastVisitTs: number,
  currentBaitId: BaitType,
  streak: number,
  now: number,
  renownMult = 1.0
): string[] {
  // Clamp elapsed time to prevent week-long backlogs (spec §3).
  const elapsedMs = Math.max(0, Math.min(now - lastVisitTs, CLAMP_MAX_MS));

  // Min 4h away before rolls compute.
  if (elapsedMs < MIN_AWAY_MS) {
    return [];
  }

  // Seed from (userId, lastVisitTs, baitId): deterministic, idempotent.
  const seedStr = `${userId}:${lastVisitTs}:${currentBaitId}`;
  const seedNum = xmur3(seedStr);
  const rng = mulberry32(seedNum);

  // Number of rolls: every 8h = 1 roll, capped at 6 (spec §3).
  const numRolls = Math.min(Math.floor(elapsedMs / ROLL_INTERVAL_MS), MAX_ROLLS);
  if (numRolls === 0) {
    // Elapsed time between MIN_AWAY_MS and first roll interval = no creatures yet.
    return [];
  }

  // Roll creatures, applying affinity + streak multipliers.
  const visits: string[] = [];
  const streakMult = streakBonusMultiplier(streak);

  // Filter to exclude migratory creatures (they're handled separately in section 5).
  // Hoisted out of the roll loop: the roster never changes between rolls.
  const available = ROSTER.filter((c) => !c.isOneOfOne);

  for (let i = 0; i < numRolls; i++) {
    // Weight each available creature.
    const renown = Number.isFinite(renownMult) && renownMult > 0 ? renownMult : 1.0;
    const weighted = available.map((c) => {
      const baseWeight = RARITY_WEIGHTS[c.rarity] || 1;
      const affinityMult = baitAffinityMultiplier(c, currentBaitId);
      // Rare creatures get streak + soft renown reputation; commons stay stable.
      const streakMult2 = c.rarity === "rare" ? streakMult * renown : 1.0;
      return {
        creature: c,
        weight: baseWeight * affinityMult * streakMult2,
      };
    });

    // Normalize and pick one.
    const totalWeight = weighted.reduce((a, b) => a + b.weight, 0);
    let pick = rng.next() * totalWeight;

    for (const { creature, weight } of weighted) {
      pick -= weight;
      if (pick <= 0) {
        visits.push(creature.id);
        break;
      }
    }
  }

  return visits;
}

/**
 * Migration roll (spec §5): check if a migratory creature should move to this garden.
 * Separate RNG stream position (independent from visit rolls).
 *
 * @param userId - Current garden's user ID
 * @param currentBaitId - Current bait (affects migration weight)
 * @param lastVisitTs - For seed (same as visits)
 * @returns Creature ID if migration occurs, null otherwise
 */
export function computeMigration(
  userId: string,
  currentBaitId: BaitType,
  lastVisitTs: number,
  migrationsAlreadyResolved: number // Count of migrations already resolved this pass
): string | null {
  // Migration roll happens after visits (separate stream position).
  // For determinism, we re-seed with a distinct marker.
  const seedStr = `${userId}:${lastVisitTs}:${currentBaitId}:migration:${migrationsAlreadyResolved}`;
  const seedNum = xmur3(seedStr);
  const rng = mulberry32(seedNum);

  // Only two migratory creatures; one has affinity to this bait, maybe.
  const migratory = ROSTER.filter((c) => c.isOneOfOne);

  // Weight each migratory: base 1, boosted by affinity.
  const weighted = migratory.map((c) => {
    const baseWeight = RARITY_WEIGHTS[c.rarity] || 1;
    const affinityMult = baitAffinityMultiplier(c, currentBaitId);
    return {
      creature: c,
      weight: baseWeight * affinityMult,
    };
  });

  const totalWeight = weighted.reduce((a, b) => a + b.weight, 0);
  let pick = rng.next() * totalWeight;

  for (const { creature, weight } of weighted) {
    pick -= weight;
    if (pick <= 0) {
      // Migration succeeds with ~10% probability (low base weight).
      // NOTE: must return/break here regardless of outcome — without the break,
      // `pick` stays <= 0 for every remaining creature in the list, so each one
      // would incorrectly get its own independent 10% roll on top of the winner.
      return rng.next() < 0.1 ? creature.id : null;
    }
  }

  return null;
}

/**
 * Verify visit computation is deterministic:
 * same inputs → same output (unit test helper).
 */
export function testDeterminism(
  userId: string,
  lastVisitTs: number,
  baitId: BaitType,
  streak: number,
  now: number
): { visits1: string[]; visits2: string[]; match: boolean } {
  const visits1 = computeVisits(userId, lastVisitTs, baitId, streak, now);
  const visits2 = computeVisits(userId, lastVisitTs, baitId, streak, now);
  const match = JSON.stringify(visits1) === JSON.stringify(visits2);
  return { visits1, visits2, match };
}
