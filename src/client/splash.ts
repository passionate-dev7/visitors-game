/**
 * VISITORS splash card (spec §8, §10).
 * Lightweight entry: garden thumbnail, badge pulse, visit reveal.
 * Heavy collection UI lives in game.html.
 */

import { requestExpandedMode, showToast } from "@devvit/web/client";
import type { InitResponse } from "../shared/types";
import { TOTAL_CREATURES } from "../shared/constants";
import {
  buildMigrationGossipText,
  buildStreakFlexText,
  creatureById,
  isSpecialRarity,
  playVisitReveal,
  renderEmptyGardenState,
  shareToFeedOrClipboard,
  stashJustUnlocked,
  stashPendingReveal,
  stashSessionStreak,
  streakFlameSvg,
  unseenCreatureIds,
} from "./creatures";
import { unlockAudio } from "./audio";

async function init() {
  const container = document.getElementById("app");
  if (!container) {
    console.error("[splash] app container not found");
    return;
  }

  try {
    const res = await fetch("/api/init", { method: "GET" });
    if (!res.ok) {
      console.error("[splash] /api/init returned", res.status);
      container.innerHTML = `<div class="error-banner">Failed to load garden</div>`;
      return;
    }

    const data: InitResponse = await res.json();
    stashSessionStreak(data.garden.streak);

    // Persist visits for game entry (init updates lastVisitTs, so game cannot re-fetch them).
    if (data.newVisits.length > 0) {
      stashPendingReveal(data.newVisits);
      stashJustUnlocked(unseenCreatureIds(data.newVisits));
    }

    renderSplashCard(container, data);

    if (data.newVisits.length > 0) {
      unlockAudio();
      await playVisitReveal(data.newVisits, { streak: data.garden.streak });
    }
  } catch (err) {
    console.error("[splash] init error:", err);
    container.innerHTML = `<div class="error-banner">Error: ${err instanceof Error ? err.message : "unknown"}</div>`;
  }
}

function renderSplashCard(container: HTMLElement, data: InitResponse) {
  const { garden, newVisits, distinctSpecies } = data;
  const completionPercent = Math.round((distinctSpecies / TOTAL_CREATURES) * 100);
  const tooSoon = garden.totalVisits === 0 && newVisits.length === 0;

  const badgeHtml = buildNewBadge(newVisits.map((v) => v.creatureId));

  const streak = garden.streak;
  const streakHot = streak >= 3;
  const streakFlame =
    streak > 0
      ? `${streakFlameSvg(streak)} <span class="streak-label${streakHot ? " streak-label--hot" : ""}">${
          streakHot ? `Nights of bait: ${streak}` : `${streak} day${streak !== 1 ? "s" : ""}`
        }</span>`
      : "<span>No streak yet</span>";

  // Critics: viral CTA gated behind streak≥3 = zero shares. Allow any streak + rare flex.
  const streakShare =
    streak > 0
      ? `<button type="button" class="streak-share-btn" data-streak="${streak}">Share streak</button>`
      : newVisits.length > 0
        ? `<button type="button" class="streak-share-btn" data-streak="0">Share visitors</button>`
        : "";

  // Zero-visit theater: always answer "what changed / when next" (critic retention)
  const nextRollHint = tooSoon
    ? `<p class="next-roll-hint" role="status">Bait is set. Visitors arrive while you are away (about 4h+).</p>`
    : newVisits.length === 0
      ? `<p class="next-roll-hint" role="status">Quiet night. Next rolls while you are gone. Come back later.</p>`
      : "";

  const gardenBody = tooSoon
    ? renderEmptyGardenState()
    : `${buildGardenThumbnail()}${badgeHtml}`;

  let firstMigrant: ReturnType<typeof creatureById>;
  for (const v of newVisits) {
    const c = creatureById(v.creatureId);
    if (c && (c.rarity === "migratory" || c.isOneOfOne)) {
      firstMigrant = c;
      break;
    }
  }
  const gossipBanner =
    firstMigrant != null
      ? `<div class="gossip-banner" role="status">
          <p class="gossip-line">${escapeSplash(
            buildMigrationGossipText(firstMigrant.name, firstMigrant.id)
          )}</p>
          <button type="button" class="gossip-copy-btn" data-creature="${escapeSplashAttr(firstMigrant.id)}" data-name="${escapeSplashAttr(firstMigrant.name)}">Copy theory seed</button>
        </div>`
      : "";

  container.innerHTML = `
    <div class="splash-card">
      <div class="card-header">
        <div class="card-header-brand">
          <img class="splash-logo" src="assets/logo.png" width="40" height="40" alt="" />
          <h1>Your Garden</h1>
        </div>
        <div class="streak-info${streakHot ? " streak-info--hot" : ""}">${streakFlame}</div>
      </div>

      <div class="garden-section${tooSoon ? " garden-section--empty" : ""}">
        ${gardenBody}
      </div>
      ${nextRollHint}

      ${gossipBanner}
      ${streakShare}

      <div class="stats-row">
        <div class="stat">
          <div class="stat-label">Collected</div>
          <div class="stat-value">${distinctSpecies}/${TOTAL_CREATURES}</div>
        </div>
        <div class="stat">
          <div class="stat-label">Progress</div>
          <div class="stat-value">${completionPercent}%</div>
        </div>
        <div class="stat">
          <div class="stat-label">Visits</div>
          <div class="stat-value">${garden.totalVisits}</div>
        </div>
      </div>

      <button type="button" class="open-button">${tooSoon ? "Enter garden · place bait" : "Play · photograph visitors"}</button>
    </div>
  `;

  const btn = container.querySelector<HTMLButtonElement>(".open-button");
  if (btn) {
    btn.addEventListener("click", openGame);
  }

  const shareBtn = container.querySelector<HTMLButtonElement>(".streak-share-btn");
  if (shareBtn) {
    shareBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      unlockAudio();
      const n = Number(shareBtn.getAttribute("data-streak") ?? streak);
      const text =
        n > 0
          ? buildStreakFlexText(n)
          : `VISITORS: new guests overnight. What's in your garden?`;
      void shareToFeedOrClipboard(text).then((result) => {
        if (result === "posted") {
          showToast("Shared to comments.");
          shareBtn.textContent = "Posted!";
        } else if (result === "copied") {
          showToast("Copied. Paste it in a comment.");
          shareBtn.textContent = "Copied!";
        } else {
          showToast("Could not share.");
        }
      });
    });
  }

  const gossipBtn = container.querySelector<HTMLButtonElement>(".gossip-copy-btn");
  if (gossipBtn) {
    gossipBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      unlockAudio();
      const id = gossipBtn.getAttribute("data-creature") ?? "";
      const name = gossipBtn.getAttribute("data-name") ?? "visitor";
      void shareToFeedOrClipboard(buildMigrationGossipText(name, id)).then((result) => {
        if (result === "posted") {
          showToast("Theory posted to comments.");
          gossipBtn.textContent = "Posted!";
        } else if (result === "copied") {
          showToast("Theory seed copied for the comments.");
          gossipBtn.textContent = "Copied!";
        } else {
          showToast("Could not share.");
        }
      });
    });
  }
}

/** Pulse badge: "N NEW" + rare callout when present. */
function buildNewBadge(creatureIds: string[]): string {
  if (creatureIds.length === 0) {
    return `<div class="badge-placeholder"></div>`;
  }
  const n = creatureIds.length;
  let rareName: string | null = null;
  for (const id of creatureIds) {
    const c = creatureById(id);
    if (c && (isSpecialRarity(c.rarity) || c.isOneOfOne)) {
      rareName = c.name;
      break;
    }
  }
  const rareBit = rareName
    ? `<span class="badge-rare"> including a rare!</span>`
    : "";
  return `<div class="badge badge--pulse" aria-live="polite"><span class="badge-count">${n} NEW</span>${rareBit}</div>`;
}

/** Storybook creature sheet as garden preview (object-fit crop). */
function buildGardenThumbnail(): string {
  return `<img
    class="garden-thumbnail"
    src="assets/art/creatures-sheet.png"
    alt="Garden visitors"
    width="360"
    height="148"
    decoding="async"
  />`;
}

function openGame(e: MouseEvent) {
  try {
    unlockAudio();
    requestExpandedMode(e, "game");
  } catch (err) {
    console.error("[splash] open game error:", err);
  }
}

function escapeSplash(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeSplashAttr(s: string): string {
  return escapeSplash(s).replace(/'/g, "&#39;");
}

document.addEventListener("DOMContentLoaded", init);
