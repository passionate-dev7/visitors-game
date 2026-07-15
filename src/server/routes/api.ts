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

/**
 * First-open welcome visitors (2 commons). Seeded by username so the same user
 * always sees the same pair if init retries before redis write lands.
 */
function pickWelcomeVisitors(username: string): string[] {
  const commons = ROSTER.filter((c) => c.rarity === "common" && !c.isOneOfOne);
  if (commons.length === 0) return [];
  let h = 2166136261;
  for (let i = 0; i < username.length; i++) {
    h ^= username.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const a = commons[Math.abs(h) % commons.length]!;
  const b = commons[Math.abs(h >>> 8) % commons.length]!;
  if (a.id === b.id) {
    const other = commons[(Math.abs(h) + 1) % commons.length]!;
    return [a.id, other.id === a.id ? a.id : other.id].filter(
      (id, i, arr) => arr.indexOf(id) === i
    );
  }
  return [a.id, b.id];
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
    // First-time user. lastBaitChangeTs stays 0 so the first real bait pick is never
    // blocked by the one-change-per-roll-window lock (create was not a "change").
    garden = {
      userId: username,
      lastVisitTs: now,
      streak: 1,
      currentBaitId: "seed",
      totalVisits: 0,
      lastStreakDate: utcDateString(now),
      lastBaitChangeTs: 0,
    };

    // Welcome visitors: 2 commons so the first open is not an empty field guide.
    // Deterministic pick from username so retries are idempotent-ish for display.
    const welcomeIds = pickWelcomeVisitors(username);
    const newVisits: VisitEvent[] = [];
    for (const creatureId of welcomeIds) {
      await addVisitToCollection(username, creatureId);
      newVisits.push({ creatureId, arrivedAt: now, unseen: true });
    }
    garden.totalVisits = welcomeIds.length;
    await saveGarden(garden);
    await updateCollectorScore(username, welcomeIds.length);

    return c.json<InitResponse>({
      garden,
      newVisits,
      collection: await getCollection(username),
      distinctSpecies: welcomeIds.length,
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

      // Migratory sighting counts for the field guide too (not just the reveal card).
      const creature = ROSTER.find((r) => r.id === migratingCreatureId);
      if (creature) {
        await addVisitToCollection(username, migratingCreatureId);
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
    // lastBaitChangeTs=0: this first pick is the lock-in, not a mid-window swap.
    garden = {
      userId: username,
      lastVisitTs: now,
      streak: 1,
      currentBaitId: baitId,
      totalVisits: 0,
      lastStreakDate: utcDateString(now),
      lastBaitChangeTs: 0,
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
  // lastBaitChangeTs===0 means the user has never locked a bait change (e.g. brand
  // new garden still on default seed) — first real pick always allowed.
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
 * GET /api/garden/:username — public friend visit (no private timestamps).
 * Social envy without full garden control.
 */
api.get("/garden/:username", async (c) => {
  const me = await requireUsername();
  if (!me) return reject(c, "UNAUTHENTICATED", 401);
  const target = c.req.param("username").trim().replace(/^u\//i, "");
  if (!target || !/^[A-Za-z0-9_-]{2,32}$/.test(target)) return reject(c, "BAD_USERNAME", 400);

  const garden = await getGarden(target);
  if (!garden) return reject(c, "GARDEN_NOT_FOUND", 404);

  const collection = await getCollection(target);
  const topCreatures = [...collection]
    .sort((a, b) => b.visitCount - a.visitCount)
    .slice(0, 6)
    .map((e) => e.creatureId);

  let holdingMigratoryId: string | undefined;
  for (const mid of ["bramble", "pip"] as const) {
    const m = await getMigratory(mid);
    if (m?.currentGardenUserId === target) {
      holdingMigratoryId = mid;
      break;
    }
  }

  return c.json({
    username: target,
    streak: garden.streak,
    currentBaitId: garden.currentBaitId,
    totalVisits: garden.totalVisits,
    distinctSpecies: collection.length,
    topCreatures,
    ...(holdingMigratoryId ? { holdingMigratoryId } : {}),
  });
});

/**
 * POST /api/simulate-overnight — backdate lastVisitTs by 12h so the next /api/init
 * rolls real overnight visitors. Used for multiplayer demos and E2E (mod menu +
 * in-app control for any authenticated gardener).
 */
api.post("/simulate-overnight", async (c) => {
  const username = await requireUsername();
  if (!username) return reject(c, "UNAUTHENTICATED", 401);

  const now = Date.now();
  let garden = await getGarden(username);
  if (!garden) {
    garden = {
      userId: username,
      lastVisitTs: now - 12 * 60 * 60 * 1000,
      streak: 1,
      currentBaitId: "seed",
      totalVisits: 0,
      lastStreakDate: utcDateString(now),
      lastBaitChangeTs: 0,
    };
  } else {
    // 12h covers MIN_AWAY (4h) + one ROLL_INTERVAL (8h) for at least one roll.
    garden.lastVisitTs = now - 12 * 60 * 60 * 1000;
    // Unlock bait so the gardener can re-bait before the simulated night.
    garden.lastBaitChangeTs = 0;
  }
  await saveGarden(garden);

  return c.json({
    ok: true as const,
    garden,
    hint: "Refresh or re-open the post to reveal overnight visitors.",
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

  // Real garden holders (critics: anonymity killed Reddit-y envy / friend drama).
  const journey = migratory.journeyLog.map((entry) => ({
    description: entry.userId ? `u/${entry.userId}'s garden` : "a garden in the wild",
    ts: entry.ts,
    userId: entry.userId,
  }));

  const holder = migratory.currentGardenUserId || undefined;
  const result: MigratoryJourneyResponse = {
    creature,
    current: {
      isHeld: !!holder,
      arrivedAt: migratory.arrivedAt,
      ...(holder ? { holderUsername: holder } : {}),
    },
    journey,
  };

  return c.json(result);
});

/**
 * POST /api/share: feed-native flex via reddit.submitComment when post context exists.
 * Body: { text } (streak / rare / gossip). Server-side only.
 */
api.post("/share", async (c) => {
  const username = await requireUsername();
  if (!username) return reject(c, "UNAUTHENTICATED", 401);
  if (!context.postId) return reject(c, "NO_POST_CONTEXT", 400);

  let body: { text?: string };
  try {
    body = (await c.req.json()) as { text?: string };
  } catch {
    return reject(c, "BAD_JSON", 400);
  }

  const text = (body.text ?? "").trim().slice(0, 900);
  if (!text) return reject(c, "MISSING_TEXT", 400);

  try {
    const comment = await reddit.submitComment({ id: context.postId, text });
    return c.json({ ok: true as const, commentId: comment.id });
  } catch (err) {
    console.error("[share] submitComment failed:", err);
    return reject(c, "SHARE_FAILED", 422);
  }
});

