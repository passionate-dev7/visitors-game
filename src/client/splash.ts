/**
 * VISITORS splash card (spec §8, §10).
 * Lightweight entry: garden thumbnail, badge pulse, visit reveal.
 * Heavy collection UI lives in game.html.
 */

import { requestExpandedMode } from "@devvit/web/client";
import type { InitResponse } from "../shared/types";
import { TOTAL_CREATURES } from "../shared/constants";
import {
  playVisitReveal,
  stashJustUnlocked,
  stashPendingReveal,
  unseenCreatureIds,
} from "./creatures";
import { unlockAudio } from "./audio";

/** Hand-inked flame glyph (no emoji per spec §9). */
const FLAME_ICON_SVG = `<svg class="streak-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M12 2c1 3-2 4-2 7a4 4 0 0 0 8 0c0-1-.5-2-1-3 2 1 3 4 3 6a6 6 0 1 1-12 0c0-4 3-6 4-10z" fill="#e0703a" stroke="#2b2233" stroke-width="1.2" stroke-linejoin="round"/>
</svg>`;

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

    // Persist visits for game entry (init updates lastVisitTs, so game cannot re-fetch them).
    if (data.newVisits.length > 0) {
      stashPendingReveal(data.newVisits);
      stashJustUnlocked(unseenCreatureIds(data.newVisits));
    }

    renderSplashCard(container, data);

    if (data.newVisits.length > 0) {
      unlockAudio();
      await playVisitReveal(data.newVisits);
    }
  } catch (err) {
    console.error("[splash] init error:", err);
    container.innerHTML = `<div class="error-banner">Error: ${err instanceof Error ? err.message : "unknown"}</div>`;
  }
}

function renderSplashCard(container: HTMLElement, data: InitResponse) {
  const { garden, newVisits, distinctSpecies } = data;
  const completionPercent = Math.round((distinctSpecies / TOTAL_CREATURES) * 100);

  const badgeHtml =
    newVisits.length > 0
      ? `<div class="badge badge--pulse" aria-live="polite">${newVisits.length} new visitor${newVisits.length !== 1 ? "s" : ""}!</div>`
      : `<div class="badge-placeholder"></div>`;

  const streakFlame =
    garden.streak > 0
      ? `${FLAME_ICON_SVG} <span>${garden.streak} day${garden.streak !== 1 ? "s" : ""}</span>`
      : "<span>No streak yet</span>";

  const gardenThumb = buildGardenThumbnail();

  container.innerHTML = `
    <div class="splash-card">
      <div class="card-header">
        <div class="card-header-brand">
          <img class="splash-logo" src="assets/logo.png" width="40" height="40" alt="" />
          <h1>Your Garden</h1>
        </div>
        <div class="streak-info">${streakFlame}</div>
      </div>

      <div class="garden-section">
        ${gardenThumb}
        ${badgeHtml}
      </div>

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

      <button type="button" class="open-button">Open Garden</button>
    </div>
  `;

  const btn = container.querySelector<HTMLButtonElement>(".open-button");
  if (btn) {
    btn.addEventListener("click", openGame);
  }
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

document.addEventListener("DOMContentLoaded", init);
