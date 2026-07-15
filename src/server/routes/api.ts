/**
 * VISITORS API (spec §7).
 * All endpoints server-authoritative. Devvit injects username via context.
 */

import { Hono } from "hono";
import type { Context as HonoContext } from "hono";
import { context, reddit } from "@devvit/web/server";
import { computeVisits, computeMigration } from "../../shared/visit-algo";
import { ROSTER, TOTAL_CREATURES, ROLL_INTERVAL_MS, utcDateString, daysBetweenUtcDates } from "../../shared/constants";
import type {
  InitResponse,
  BaitSelectResponse,
  BaitType,
  CollectionResponse,
  MigratoryJourneyResponse,
  VisitEvent,
} from "../../shared/types";
import {
  getGarden,
  saveGarden,
  getCollection,
  addVisitToCollection,
  incrTotalVisits,
  getMigratory,
  saveMigratory,
  addMigrationEvent,
  updateCollectorScore,
  initMigratories,
} from "../core/redis";

type ErrorResponse = { ok: false; reason: string };

const VALID_BAITS: readonly BaitType[] = ["seed", "nectar", "moss", "meat", "fish"];

function isBaitType(value: string): value is BaitType {
  return (VALID_BAITS as readonly string[]).includes(value);
}

function reject(c: HonoContext, reason: string, status: 422 | 400 | 401 | 404 = 422) {
  return c.json<ErrorResponse>({ ok: false, reason }, status);
}

async function requireUsername(): Promise<string | undefined> {
  if (context.username) return context.username;
  try {
    const u = await reddit.getCurrentUsername();
    return u ?? undefined;
  } catch (err) {
    console.error("[api] getCurrentUsername failed:", err);
    return undefined;
  }
}

export const api = new Hono();

// Initialize migratory creatures on first call.
let migratoriesInitialized = false;

api.get("/init", async (c) => {
  const username = await requireUsername();
  if (!username) return reject(c, "UNAUTHENTICATED", 401);

  if (!migratoriesInitialized) {
    await initMigratories();
    migratoriesInitialized = true;
  }

  const now = Date.now();

  // Get or create garden state.
  let garden = await getGarden(username);
  if (!garden) {
    // First-time user.
    garden = {
      userId: username,
      lastVisitTs: now,
      streak: 1,
      currentBaitId: "seed",
      totalVisits: 0,
      lastStreakDate: utcDateString(now),
      lastBaitChangeTs: now,
    };
    await saveGarden(garden);
    return c.json<InitResponse>({
      garden,
      newVisits: [],
      collection: [],
      distinctSpecies: 0,
    });
  }

  // Compute new visits (spec §3).
  const visitCreatureIds = computeVisits(
    username,
    garden.lastVisitTs,
    garden.currentBaitId,
    garden.streak,
    now
  );

  // Create visit events and update collection.
  const newVisits: VisitEvent[] = [];
  for (const creatureId of visitCreatureIds) {
    await addVisitToCollection(username, creatureId);
    newVisits.push({
      creatureId,
      arrivedAt: now,
      unseen: true, // Client will clear this flag once revealed
    });
  }

  // Check for migration (spec §5).
  const migratingCreatureId = computeMigration(username, garden.currentBaitId, garden.lastVisitTs, 0);
  if (migratingCreatureId) {
    const migratory = await getMigratory(migratingCreatureId);
    // Spec §5: only a creature "currently *not* in this garden" is willing to move.
    // Without this check, a creature already living here would re-"arrive" on every
    // roll, resetting its arrivedAt and appending a same-user->same-user journey entry.
    if (migratory && migratory.currentGardenUserId !== username) {
      const prevGardenUserId = migratory.currentGardenUserId;

      // Move the creature to this garden.
      migratory.currentGardenUserId = username;
      migratory.arrivedAt = now;
      migratory.journeyLog.push({ userId: username, ts: now });
      await saveMigratory(migratory);

      // Log the migration event.
      if (prevGardenUserId) {
        await addMigrationEvent(migratingCreatureId, prevGardenUserId, username, now);
      }

      // Add migration as a special visit event (optional UI treatment).
      const creature = ROSTER.find((r) => r.id === migratingCreatureId);
      if (creature) {
        newVisits.push({
          creatureId: migratingCreatureId,
          arrivedAt: now,
          unseen: true,
        });
      }
    }
  }

  // Update garden state.
  const newTotalVisits = await incrTotalVisits(username, visitCreatureIds.length);
  garden.lastVisitTs = now;
  garden.totalVisits = newTotalVisits;
  // NOTE: streak increment happens on /api/bait call, not here.
  await saveGarden(garden);

  // Get updated collection.
  const collection = await getCollection(username);
  const distinctSpecies = collection.length;

  // Update leaderboard.
  await updateCollectorScore(username, distinctSpecies);

  return c.json<InitResponse>({
    garden,
    newVisits,
    collection,
    distinctSpecies,
  });
});

/**
 * POST /api/bait — select tonight's bait.
 * Rejects if user changed bait twice in same roll window.
 * Increments streak if user hasn't opened today (per UTC date).
 */
api.post("/bait", async (c) => {
  const username = await requireUsername();
  if (!username) return reject(c, "UNAUTHENTICATED", 401);

  let body: { baitId?: string };
  try {
    body = (await c.req.json()) as { baitId?: string };
  } catch {
    return reject(c, "BAD_JSON", 400);
  }

  const baitId = body.baitId;
  if (!baitId || !isBaitType(baitId)) {
    return reject(c, "INVALID_BAIT", 400);
  }

  const now = Date.now();
  let garden = await getGarden(username);
  if (!garden) {
    // Shouldn't happen (created on /api/init), but handle gracefully.
    garden = {
      userId: username,
      lastVisitTs: now,
      streak: 1,
      currentBaitId: baitId,
      totalVisits: 0,
      lastStreakDate: utcDateString(now),
      lastBaitChangeTs: now,
    };
    await saveGarden(garden);
    return c.json<BaitSelectResponse>({
      garden,
      accepted: true,
    });
  }

  // Reject a second *change* within the same roll window to prevent gaming the
  // affinity weighting (spec §7). Re-selecting the already-active bait is a no-op,
  // not a "change", so it never trips this guard.
  const isChange = baitId !== garden.currentBaitId;
  if (isChange && garden.lastBaitChangeTs > 0 && now - garden.lastBaitChangeTs < ROLL_INTERVAL_MS) {
    return reject(c, "BAIT_LOCKED_UNTIL_NEXT_ROLL_WINDOW", 422);
  }

  // Streak logic (spec §11): increments once per UTC calendar day the user both
  // opens the app and sets a bait choice; compared by date string (not raw elapsed
  // ms) to avoid timezone-boundary edge cases. Missing a full calendar day resets to 0.
  const today = utcDateString(now);
  const lastStreakDate = garden.lastStreakDate || today;
  const dayGap = daysBetweenUtcDates(lastStreakDate, today);

  if (dayGap === 0) {
    // Already credited today; bait can still change, streak stays put.
  } else if (dayGap === 1) {
    garden.streak = garden.streak + 1;
  } else {
    // Missed one or more full calendar days: reset, then credit today as day 1.
    garden.streak = 1;
  }
  garden.lastStreakDate = today;

  if (isChange) {
    garden.lastBaitChangeTs = now;
  }
  garden.currentBaitId = baitId;
  await saveGarden(garden);

  return c.json<BaitSelectResponse>({
    garden,
    accepted: true,
  });
});

/**
 * GET /api/collection — full photo log with completion %.
 */
api.get("/collection", async (c) => {
  const username = await requireUsername();
  if (!username) return reject(c, "UNAUTHENTICATED", 401);

  const collection = await getCollection(username);
  const distinctSpecies = collection.length;
  const completionPercent = Math.round((distinctSpecies / TOTAL_CREATURES) * 100);

  return c.json<CollectionResponse>({
    collection,
    distinctSpecies,
    completionPercent,
  });
});

/**
 * GET /api/migratory/:creatureId — journey history for a one-of-one.
 */
api.get("/migratory/:creatureId", async (c) => {
  const creatureId = c.req.param("creatureId");

  const creature = ROSTER.find((r) => r.id === creatureId);
  if (!creature || !creature.isOneOfOne) {
    return reject(c, "CREATURE_NOT_FOUND", 404);
  }

  const migratory = await getMigratory(creatureId);
  if (!migratory) {
    return reject(c, "MIGRATORY_NOT_FOUND", 404);
  }

  // Format journey: anonymized per spec.
  const journey = migratory.journeyLog.map((entry) => ({
    description: `a gardener in the wild`,
    ts: entry.ts,
  }));

  // Never send the real current holder's username to the client — the journey
  // log entries above are already anonymized ("a gardener in the wild"); leaking
  // the raw currentGardenUserId here would defeat that anonymization entirely.
  const result: MigratoryJourneyResponse = {
    creature,
    current: {
      isHeld: migratory.currentGardenUserId !== "",
      arrivedAt: migratory.arrivedAt,
    },
    journey,
  };

  return c.json(result);
});

/**
 * POST /internal/jobs/expire-migratory-holds — nightly cron.
 * Release migratory creatures stuck >72h in inactive gardens.
 * Called by external cron (spec §5).
 */
api.post("/internal/jobs/expire-migratory-holds", async (c) => {
  const now = Date.now();
  const HOLD_TTL = 72 * 60 * 60 * 1000; // 72 hours

  for (const creature of ROSTER.filter((r) => r.isOneOfOne)) {
    const migratory = await getMigratory(creature.id);
    if (!migratory || !migratory.currentGardenUserId) {
      continue;
    }

    const heldDuration = now - migratory.arrivedAt;
    if (heldDuration > HOLD_TTL) {
      // Release back to unassigned pool.
      migratory.currentGardenUserId = "";
      migratory.arrivedAt = 0;
      await saveMigratory(migratory);
    }
  }

  return c.json({ ok: true, processed: true });
});
