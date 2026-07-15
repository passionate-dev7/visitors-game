/**
 * VISITORS — Redis schema layer (spec §6).
 * Devvit Redis: hashes, sorted sets, kv only. No sAdd — use hSet+hLen for sets.
 * This module owns all redis reads/writes; no other server file touches redis directly.
 */

import { redis } from "@devvit/web/server";
import type { BaitType, CollectionEntry, GardenState, MigratoryCreature } from "../../shared/types";

// ---------------------------------------------------------------------------
// Key builders (spec §6)
// ---------------------------------------------------------------------------

const userGardenKey = (userId: string): string => `visitors:user:${userId}`;
const collectionKey = (userId: string): string => `visitors:collection:${userId}`;
const migratoryKey = (creatureId: string): string => `visitors:migratory:${creatureId}`;
const migrationFeedKey = (): string => `visitors:migratory:feed`;
const collectorsLeaderboardKey = (): string => `visitors:global:collectors`;

// ---------------------------------------------------------------------------
// Garden state (spec §6)
// ---------------------------------------------------------------------------

export async function getGarden(userId: string): Promise<GardenState | undefined> {
  const h = await redis.hGetAll(userGardenKey(userId));
  if (!h || Object.keys(h).length === 0) {
    return undefined;
  }
  return {
    userId,
    lastVisitTs: Number(h.lastVisitTs ?? 0),
    streak: Number(h.streak ?? 0),
    currentBaitId: (h.currentBaitId ?? "seed") as BaitType,
    totalVisits: Number(h.totalVisits ?? 0),
    // Defaults keep pre-existing gardens (written before these fields existed) safe:
    // an empty lastStreakDate is treated as "credit today" rather than an unfair reset.
    lastStreakDate: h.lastStreakDate ?? "",
    lastBaitChangeTs: Number(h.lastBaitChangeTs ?? 0),
  };
}

export async function saveGarden(garden: GardenState): Promise<void> {
  await redis.hSet(userGardenKey(garden.userId), {
    lastVisitTs: String(garden.lastVisitTs),
    streak: String(garden.streak),
    currentBaitId: garden.currentBaitId,
    totalVisits: String(garden.totalVisits),
    lastStreakDate: garden.lastStreakDate,
    lastBaitChangeTs: String(garden.lastBaitChangeTs),
  });
}

/**
 * Increment total visit count for a user.
 */
export async function incrTotalVisits(userId: string, count: number): Promise<number> {
  const result = await redis.hIncrBy(userGardenKey(userId), "totalVisits", count);
  return result;
}

// ---------------------------------------------------------------------------
// Collection (spec §6): hSet where field=creatureId, value=visitCount
// ---------------------------------------------------------------------------

export async function addVisitToCollection(userId: string, creatureId: string): Promise<number> {
  const current = await redis.hGet(collectionKey(userId), creatureId);
  const count = (current ? Number(current) : 0) + 1;
  await redis.hSet(collectionKey(userId), { [creatureId]: String(count) });
  return count;
}

export async function getCollection(userId: string): Promise<CollectionEntry[]> {
  const h = await redis.hGetAll(collectionKey(userId));
  if (!h || Object.keys(h).length === 0) {
    return [];
  }
  return Object.entries(h).map(([creatureId, countStr]) => ({
    creatureId,
    visitCount: Number(countStr),
  }));
}

export async function getCollectionSize(userId: string): Promise<number> {
  const size = await redis.hLen(collectionKey(userId));
  return size ?? 0;
}

// ---------------------------------------------------------------------------
// Migratory creatures (spec §5, §6)
// ---------------------------------------------------------------------------

export async function getMigratory(creatureId: string): Promise<MigratoryCreature | undefined> {
  const json = await redis.get(migratoryKey(creatureId));
  if (!json) {
    return undefined;
  }
  try {
    return JSON.parse(json) as MigratoryCreature;
  } catch (err) {
    console.error(`[redis] corrupt migratory JSON for ${creatureId}:`, err);
    return undefined;
  }
}

export async function saveMigratory(creature: MigratoryCreature): Promise<void> {
  // Cap journey log at 20 entries (spec §5).
  const capped = {
    ...creature,
    journeyLog: creature.journeyLog.slice(-20),
  };
  await redis.set(migratoryKey(creature.creatureId), JSON.stringify(capped));
}

/**
 * Initialize migratory creatures on first setup.
 * Both creatures start unassigned.
 */
export async function initMigratories(): Promise<void> {
  const bramble = await getMigratory("bramble");
  if (!bramble) {
    await saveMigratory({
      creatureId: "bramble",
      currentGardenUserId: "", // Unassigned
      arrivedAt: 0,
      journeyLog: [],
    });
  }

  const pip = await getMigratory("pip");
  if (!pip) {
    await saveMigratory({
      creatureId: "pip",
      currentGardenUserId: "",
      arrivedAt: 0,
      journeyLog: [],
    });
  }
}

/**
 * Add a migration event to the public feed (spec §5).
 * Sorted set: score=timestamp, member="creatureId:fromUser:toUser"
 */
export async function addMigrationEvent(
  creatureId: string,
  fromUserId: string,
  toUserId: string,
  ts: number
): Promise<void> {
  const member = `${creatureId}:${fromUserId}:${toUserId}`;
  await redis.zAdd(migrationFeedKey(), { member, score: ts });
}

// ---------------------------------------------------------------------------
// Leaderboard (spec §6)
// ---------------------------------------------------------------------------

export async function updateCollectorScore(userId: string, distinctCount: number): Promise<void> {
  await redis.zAdd(collectorsLeaderboardKey(), { member: userId, score: distinctCount });
}
