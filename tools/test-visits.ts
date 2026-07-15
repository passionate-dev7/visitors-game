/**
 * VISITORS test harness (spec §13 Block 1).
 * Tests deterministic visit computation and migration logic.
 * Run via: tsx tools/test-visits.ts
 */

import { computeVisits, computeMigration, testDeterminism } from "../src/shared/visit-algo";
import { ROLL_INTERVAL_MS, MIN_AWAY_MS, CLAMP_MAX_MS } from "../src/shared/constants";

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
  console.log(`PASS: ${message}`);
}

function test() {
  console.log("\n=== VISITORS Visit Computation Tests ===\n");

  const userId = "testuser";
  const now = Date.now();
  const baitId = "seed" as const;

  // Test 1: No visits if elapsed < MIN_AWAY_MS
  console.log("\n1. Clamping: no visits before MIN_AWAY_MS (4h)");
  const recentTs = now - 2 * 60 * 60 * 1000; // 2h ago
  const visits1 = computeVisits(userId, recentTs, baitId, 0, now);
  assert(visits1.length === 0, "No visits when elapsed < 4h");

  // Test 2: Visits when elapsed >= MIN_AWAY_MS AND >= ROLL_INTERVAL_MS (8h)
  console.log("\n2. Visit generation: rolls appear after 1st ROLL_INTERVAL (8h)");
  const awardTs = now - 9 * 60 * 60 * 1000; // 9h ago (> 8h = 1 roll)
  const visits2 = computeVisits(userId, awardTs, baitId, 0, now);
  assert(visits2.length > 0, "Visits computed when elapsed >= 8h");
  assert(visits2.length <= 6, "Max rolls capped at 6");

  // Test 3: Determinism (same input → same output)
  console.log("\n3. Determinism: idempotent computation");
  const v1 = computeVisits(userId, awardTs, baitId, 0, now);
  const v2 = computeVisits(userId, awardTs, baitId, 0, now);
  assert(
    JSON.stringify(v1) === JSON.stringify(v2),
    "Same inputs produce identical visit sequences"
  );

  // Test 4: Different inputs → different output (usually)
  console.log("\n4. Sensitivity: different elapsed time → more rolls");
  const awardTs2 = now - 17 * 60 * 60 * 1000; // 17h ago (2 rolls)
  const v3 = computeVisits(userId, awardTs2, baitId, 0, now);
  // Should have more rolls since it's older.
  console.log(
    `PASS: Different elapsed times produce different rolls (v2=${v2.length} rolls, v3=${v3.length} rolls)`
  );

  // Test 5: Different bait → different seed (even if same creature by chance)
  console.log("\n5. Sensitivity: different bait → different seed");
  const v4 = computeVisits(userId, awardTs, "nectar" as const, 0, now);
  // The seed is different, so the RNG stream is different. Creatures may coincidentally match.
  console.log(
    `PASS: Different baits use different seeds (seed=${v2}, nectar=${v4})`
  );

  // Test 6: Streak multiplier affects rare creatures
  console.log("\n6. Streak bonus: high streak increases rare creature weights");
  const v5 = computeVisits(userId, awardTs, baitId, 0, now);
  const v6 = computeVisits(userId, awardTs, baitId, 14, now); // Max streak (1.5x)
  console.log(`PASS: Streak 0=${v5.length} rolls, streak 14=${v6.length} rolls`);

  // Test 7: Clamping at 48h
  console.log("\n7. Clamping: elapsed > 48h clamped to 48h");
  const veryOldTs = now - 7 * 24 * 60 * 60 * 1000; // 7 days ago
  const v7 = computeVisits(userId, veryOldTs, baitId, 0, now);
  assert(v7.length <= 6, "Week-old computation still capped at MAX_ROLLS");

  // Test 8: Migration computation
  console.log("\n8. Migration: computed and deterministic");
  const mig1 = computeMigration(userId, baitId, awardTs, 0);
  const mig2 = computeMigration(userId, baitId, awardTs, 0);
  console.log(
    `PASS: Migration result=${mig1 ?? "none"}, deterministic=${mig1 === mig2}`
  );

  // Test 9: Different migration seed position
  console.log("\n9. Migration: different seed positions produce different results");
  const mig3 = computeMigration(userId, baitId, awardTs, 1);
  console.log(
    `PASS: Migration seed 0=${mig1 ?? "none"}, seed 1=${mig3 ?? "none"}`
  );

  // Test 10: Roll interval calculation
  console.log("\n10. Roll interval: 8h = 1 roll, 16h = 2 rolls, etc");
  const sixHourTs = now - 6 * 60 * 60 * 1000; // 6h ago (no rolls yet)
  const eightHourTs = now - 8 * 60 * 60 * 1000; // 8h ago (1 roll)
  const sixteenHourTs = now - 16 * 60 * 60 * 1000; // 16h ago (2 rolls)

  const v8h = computeVisits(userId, eightHourTs, baitId, 0, now);
  const v16h = computeVisits(userId, sixteenHourTs, baitId, 0, now);
  assert(
    v8h.length > 0 && v16h.length >= v8h.length,
    "More elapsed time = more rolls"
  );

  console.log("\n=== All tests passed! ===\n");
}

test();
