import { Hono } from "hono";
import { ROSTER } from "../../shared/constants";
import { getMigratory, saveMigratory } from "../core/redis";

export const jobs = new Hono();

/**
 * POST /internal/jobs/expire-migratory-holds — nightly cron.
 * Release migratory creatures stuck >72h in inactive gardens.
 * Called by external cron (spec §5).
 */
jobs.post("/expire-migratory-holds", async (c) => {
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
