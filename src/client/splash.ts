/**
 * VISITORS splash card (spec §8, §10).
 * Lightweight entry: garden thumbnail, badge pulse, visit reveal.
 * Heavy collection UI lives in game.html.
 */

import { requestExpandedMode } from "@devvit/web/client";
import type { InitResponse, VisitEvent } from "../shared/types";
import { TOTAL_CREATURES } from "../shared/constants";
import {
  creatureById,
  creatureSvg,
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

  const gardenSvg = buildGardenThumbnail(newVisits);

  container.innerHTML = `
    <div class="splash-card">
      <div class="card-header">
        <h1>Your Garden</h1>
        <div class="streak-info">${streakFlame}</div>
      </div>

      <div class="garden-section">
        ${gardenSvg}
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

/** Illustrated garden with up to 3 recent visitor silhouettes (spec §8). */
function buildGardenThumbnail(newVisits: VisitEvent[]): string {
  const visitors = newVisits
    .slice(0, 3)
    .map((v) => creatureById(v.creatureId))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const creatureLayers = visitors
    .map((creature, i) => {
      const x = 28 + i * 56;
      // Inline a compact art group positioned in the garden.
      const p = creature;
      return `
        <g transform="translate(${x}, 52) scale(0.72)">
          ${creatureSvg(p, "md").replace(/<\/?svg[^>]*>/g, "")}
        </g>
      `;
    })
    .join("");

  return `
    <svg class="garden-thumbnail" viewBox="0 0 200 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Garden preview">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#cfe6d4"/>
          <stop offset="100%" stop-color="#e8f0d8"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="200" height="150" fill="url(#sky)"/>
      <ellipse cx="160" cy="28" rx="22" ry="10" fill="#f5f0e0" opacity="0.7"/>
      <path d="M0 118 Q50 100 100 118 T200 118 L200 150 L0 150 Z" fill="#5a7a3a"/>
      <path d="M0 128 Q60 112 120 128 T200 130 L200 150 L0 150 Z" fill="#3d5c28"/>
      <path d="M12 118 L16 98 L20 118" fill="#2d5016" stroke="#2b2233" stroke-width="0.8"/>
      <path d="M40 120 L45 96 L50 120" fill="#3d6b45" stroke="#2b2233" stroke-width="0.8"/>
      <path d="M158 116 L163 92 L168 116" fill="#2d5016" stroke="#2b2233" stroke-width="0.8"/>
      <path d="M178 118 L184 100 L190 118" fill="#4a7c25" stroke="#2b2233" stroke-width="0.8"/>
      <ellipse cx="100" cy="132" rx="36" ry="8" fill="#6b4f2a" opacity="0.45"/>
      ${creatureLayers}
      <rect x="0.5" y="0.5" width="199" height="149" fill="none" stroke="#2b2233" stroke-width="1" opacity="0.25" rx="6"/>
    </svg>
  `;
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
