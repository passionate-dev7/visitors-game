/**
 * VISITORS game view (spec §12, §10).
 * Collection grid with creature SVG art, bait picker, migration tracker,
 * and visit reveal when pending visitors exist.
 */

import { showToast } from "@devvit/web/client";
import type {
  BaitSelectResponse,
  CollectionResponse,
  InitResponse,
  MigratoryJourneyResponse,
  VisitEvent,
} from "../shared/types";
import { ROSTER, BAIT_OPTIONS } from "../shared/constants";
import {
  baitAttractsLine,
  creatureSvg,
  hasRevealPlayed,
  isSpecialRarity,
  playVisitReveal,
  rarityLabel,
  stashPendingReveal,
  takePendingReveal,
} from "./creatures";

type ViewName = "collection" | "bait" | "migration";

async function init() {
  const container = document.getElementById("game-container");
  if (!container) {
    console.error("[game] game-container not found");
    return;
  }

  try {
    // Collection for the grid; init for any visits if splash did not run first.
    const [collRes, initRes] = await Promise.all([
      fetch("/api/collection", { method: "GET" }),
      fetch("/api/init", { method: "GET" }),
    ]);

    if (!collRes.ok) {
      console.error("[game] /api/collection returned", collRes.status);
      container.innerHTML = `<div class="error-banner">Failed to load collection</div>`;
      return;
    }

    const collData: CollectionResponse = await collRes.json();
    let pending: VisitEvent[] = takePendingReveal();

    if (initRes.ok) {
      const initData: InitResponse = await initRes.json();
      if (initData.newVisits.length > 0) {
        stashPendingReveal(initData.newVisits);
        if (pending.length === 0) {
          pending = initData.newVisits;
        }
      }
    } else {
      console.error("[game] /api/init returned", initRes.status);
    }

    renderGameUI(container, collData);

    if (pending.length > 0 && !hasRevealPlayed()) {
      await playVisitReveal(pending);
    }
  } catch (err) {
    console.error("[game] init error:", err);
    container.innerHTML = `<div class="error-banner">Error: ${err instanceof Error ? err.message : "unknown"}</div>`;
  }
}

function renderGameUI(container: HTMLElement, collData: CollectionResponse) {
  const collectedIds = new Set(collData.collection.map((e) => e.creatureId));
  const visitCounts = new Map(collData.collection.map((e) => [e.creatureId, e.visitCount]));

  container.innerHTML = `
    <div class="game-ui">
      <div class="game-header">
        <h1>Your Garden</h1>
        <div class="completion">${collData.completionPercent}% of the field guide filled</div>
      </div>

      <div class="game-tabs" role="tablist">
        <button type="button" class="tab-btn active" data-view="collection" role="tab" aria-selected="true">Collection</button>
        <button type="button" class="tab-btn" data-view="bait" role="tab" aria-selected="false">Tonight's Bait</button>
        <button type="button" class="tab-btn" data-view="migration" role="tab" aria-selected="false">Migration</button>
      </div>

      <div class="view-container">
        <div id="collection-view" class="view-panel active" role="tabpanel">
          ${renderCollectionGrid(collectedIds)}
        </div>
        <div id="bait-view" class="view-panel" role="tabpanel">
          ${renderBaitPicker()}
        </div>
        <div id="migration-view" class="view-panel" role="tabpanel">
          ${renderMigrationTracker()}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const view = btn.getAttribute("data-view");
      if (view === "collection" || view === "bait" || view === "migration") {
        switchView(container, view);
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>(".bait-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      const baitId = btn.getAttribute("data-bait");
      if (baitId) {
        void selectBait(baitId, container);
      }
    });
  });

  container.querySelectorAll<HTMLElement>(".creature-cell").forEach((cell) => {
    cell.addEventListener("click", () => {
      const creatureId = cell.getAttribute("data-creature");
      if (creatureId) {
        showCreatureDetail(creatureId, collectedIds, visitCounts);
      }
    });
  });

  container.querySelectorAll<HTMLElement>(".migratory-item").forEach((item) => {
    item.addEventListener("click", () => {
      const creatureId = item.getAttribute("data-creature");
      if (creatureId) {
        void viewMigrationJourney(creatureId);
      }
    });
  });
}

function renderCollectionGrid(collectedIds: Set<string>): string {
  const grid = ROSTER.map((creature) => {
    const collected = collectedIds.has(creature.id);
    const special = collected && isSpecialRarity(creature.rarity);
    const art = collected
      ? creatureSvg(creature, "sm", { className: special ? "art-special" : "" })
      : creatureSvg(creature, "sm", { silhouette: true });

    return `
      <button type="button" class="creature-cell ${collected ? "collected" : "uncollected"}${special ? " creature-cell--special" : ""}" data-creature="${creature.id}">
        <div class="creature-icon">${art}</div>
        <div class="creature-name">${creature.name}</div>
        <div class="creature-rarity rarity-${creature.rarity}">${rarityLabel(creature.rarity)}</div>
      </button>
    `;
  }).join("");

  return `<div class="collection-grid">${grid}</div>`;
}

function renderBaitPicker(): string {
  return `
    <div class="bait-container">
      <h2>Select Tonight's Bait</h2>
      <p class="bait-intro">Set it before you go. Visitors arrive while you are away.</p>
      ${Object.entries(BAIT_OPTIONS)
        .map(([key, opt]) => {
          const attracts = baitAttractsLine(opt.type);
          return `
        <button type="button" class="bait-option" data-bait="${key}">
          <div class="bait-label">${opt.label}</div>
          <div class="bait-attracts">${attracts}</div>
          <div class="bait-multiplier">Rare weight x${opt.rareWeightMultiplier}</div>
        </button>
      `;
        })
        .join("")}
    </div>
  `;
}

function renderMigrationTracker(): string {
  return `
    <div class="migration-container">
      <h2>Migratory Creatures</h2>
      <p>One-of-ones that wander garden to garden. Tap a name for their path.</p>
      <div class="migratory-list">
        ${ROSTER.filter((r) => r.isOneOfOne)
          .map(
            (creature) => `
          <button type="button" class="migratory-item" data-creature="${creature.id}">
            <div class="migratory-art">${creatureSvg(creature, "md")}</div>
            <div class="migratory-text">
              <div class="migratory-name">${creature.name}</div>
              <div class="migratory-affinity">Loves ${creature.baitAffinity.join(", ")} bait</div>
            </div>
          </button>
        `
          )
          .join("")}
      </div>
    </div>
  `;
}

function switchView(container: HTMLElement, newView: ViewName) {
  const tabs = container.querySelectorAll<HTMLButtonElement>(".tab-btn");
  tabs.forEach((btn) => {
    const on = btn.getAttribute("data-view") === newView;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });

  container.querySelectorAll(".view-panel").forEach((panel) => {
    panel.classList.remove("active");
  });
  const panel = container.querySelector(`#${newView}-view`);
  if (panel) {
    panel.classList.add("active");
  }
}

async function selectBait(baitId: string, container: HTMLElement) {
  try {
    const res = await fetch("/api/bait", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baitId }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => undefined)) as { reason?: string } | undefined;
      console.error("[game] select bait failed:", res.status, body?.reason);
      showToast(
        body?.reason === "BAIT_LOCKED_UNTIL_NEXT_ROLL_WINDOW"
          ? "Bait already changed this window. Try again later tonight."
          : "Failed to set bait."
      );
      return;
    }

    const data: BaitSelectResponse = await res.json();
    container.querySelectorAll<HTMLButtonElement>(".bait-option").forEach((btn) => {
      btn.classList.toggle("selected", btn.getAttribute("data-bait") === baitId);
    });
    showToast(
      `Bait set for tonight! Streak: ${data.garden.streak} day${data.garden.streak !== 1 ? "s" : ""}.`
    );
  } catch (err) {
    console.error("[game] select bait error:", err);
    showToast("Failed to set bait.");
  }
}

async function viewMigrationJourney(creatureId: string) {
  try {
    const res = await fetch(`/api/migratory/${creatureId}`, { method: "GET" });
    if (!res.ok) {
      console.error("[game] /api/migratory failed:", res.status);
      showToast("Failed to load journey.");
      return;
    }

    const journey: MigratoryJourneyResponse = await res.json();
    showMigrationDetail(journey);
  } catch (err) {
    console.error("[game] view migration error:", err);
    showToast("Failed to load journey.");
  }
}

function showCreatureDetail(
  creatureId: string,
  collectedIds: Set<string>,
  visitCounts: Map<string, number>
) {
  const creature = ROSTER.find((r) => r.id === creatureId);
  if (!creature) return;

  const collected = collectedIds.has(creatureId);
  const visits = visitCounts.get(creatureId) ?? 0;
  const special = isSpecialRarity(creature.rarity);

  const modalHtml = `
    <div class="modal-overlay">
      <div class="modal-content ${special ? "modal-content--special" : ""}">
        <div class="modal-art">${creatureSvg(creature, "lg", { silhouette: !collected })}</div>
        <h2>${creature.name}</h2>
        <div class="modal-info">
          <p><strong>Rarity:</strong> <span class="rarity-${creature.rarity}">${rarityLabel(creature.rarity)}</span></p>
          <p><strong>Bait affinity:</strong> ${creature.baitAffinity.join(", ")}</p>
          <p><strong>Kind:</strong> ${creature.archetype}</p>
          <p><strong>Status:</strong> ${collected ? `Collected (${visits} visit${visits !== 1 ? "s" : ""})` : "Not yet seen"}</p>
        </div>
        <button type="button" class="modal-close-btn">Close</button>
      </div>
    </div>
  `;

  mountModal(modalHtml);
}

function showMigrationDetail(journey: MigratoryJourneyResponse) {
  const journeyHtml = journey.journey
    .map(
      (entry, i) => `
    <div class="journey-entry">
      <div class="journey-index">${i + 1}</div>
      <div class="journey-desc">${entry.description}</div>
      <div class="journey-time">${new Date(entry.ts).toLocaleString()}</div>
    </div>
  `
    )
    .join("");

  const statusLine = journey.current.isHeld
    ? `Currently with a gardener, arrived ${new Date(journey.current.arrivedAt).toLocaleString()}`
    : "Currently between gardens, waiting to move again";

  const modalHtml = `
    <div class="modal-overlay">
      <div class="modal-content modal-content--special">
        <div class="modal-art">${creatureSvg(journey.creature, "lg")}</div>
        <h2>${journey.creature.name}</h2>
        <p class="journey-status">${statusLine}</p>
        <div class="journey-log">
          ${journeyHtml || `<p class="journey-empty">No recorded stops yet.</p>`}
        </div>
        <button type="button" class="modal-close-btn">Close</button>
      </div>
    </div>
  `;

  mountModal(modalHtml);
}

function mountModal(html: string) {
  document.body.insertAdjacentHTML("beforeend", html);
  const overlay = document.body.lastElementChild;
  if (!overlay) return;

  overlay.addEventListener("click", closeModal);
  const content = overlay.querySelector(".modal-content");
  content?.addEventListener("click", (e) => e.stopPropagation());
  const closeBtn = overlay.querySelector(".modal-close-btn");
  closeBtn?.addEventListener("click", closeModal);
}

function closeModal() {
  document.querySelector(".modal-overlay")?.remove();
}

document.addEventListener("DOMContentLoaded", init);
