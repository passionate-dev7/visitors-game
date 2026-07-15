import { Hono } from "hono";
import type { UiResponse } from "@devvit/web/shared";
import { context, reddit } from "@devvit/web/server";
import { createPost } from "../core/post";
import { getGarden, saveGarden } from "../core/redis";
import { utcDateString } from "../../shared/constants";

export const menu = new Hono();

menu.post("/post-create", async (c) => {
  try {
    const post = await createPost();

    return c.json<UiResponse>(
      {
        navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>(
      {
        showToast: "Failed to create post",
      },
      400
    );
  }
});

/**
 * Mod menu: backdate the caller's garden 12h so the next post open rolls visitors.
 * Multiplayer demos need this — MIN_AWAY is 4h and ROLL_INTERVAL is 8h.
 */
menu.post("/simulate-overnight", async (c) => {
  try {
    const username = context.username ?? (await reddit.getCurrentUsername());
    if (!username) {
      return c.json<UiResponse>({ showToast: "Not signed in" }, 401);
    }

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
      garden.lastVisitTs = now - 12 * 60 * 60 * 1000;
      garden.lastBaitChangeTs = 0;
    }
    await saveGarden(garden);

    return c.json<UiResponse>(
      {
        showToast: "Night advanced 12h. Re-open the VISITORS post to reveal arrivals.",
      },
      200
    );
  } catch (error) {
    console.error(`[menu] simulate-overnight failed:`, error);
    return c.json<UiResponse>({ showToast: "Could not simulate overnight" }, 400);
  }
});
