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
  buildMigrationGossipText,
  buildRareFlexText,
  buildStreakFlexText,
  copyFlexText,
  creatureSvg,
  hasRevealPlayed,
  isSpecialRarity,
  loadJustUnlocked,
  loadSessionStreak,
  migrationCompass,
  migrationHeading,
  playVisitReveal,
  rarityLabel,
  renderEmptyGardenState,
  renderTonightPolaroidStrip,
  stashJustUnlocked,
  stashPendingReveal,
  stashSessionStreak,
  streakFlameSvg,
  takePendingReveal,
  unseenCreatureIds,
} from "./creatures";
import { playSelect, playSuccess, unlockAudio } from "./audio";

type ViewName = "collection" | "bait" | "migration";

type GardenUiMeta = {
  streak: number;
  totalVisits: number;
  hadNewThisSession: boolean;
};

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
    let streak = loadSessionStreak();
    let totalVisits = 0;

    if (initRes.ok) {
      const initData: InitResponse = await initRes.json();
      streak = initData.garden.streak;
      totalVisits = initData.garden.totalVisits;
      stashSessionStreak(streak);
      if (initData.newVisits.length > 0) {
        stashPendingReveal(initData.newVisits);
        stashJustUnlocked(unseenCreatureIds(initData.newVisits));
        if (pending.length === 0) {
          pending = initData.newVisits;
        }
      }
    } else {
      console.error("[game] /api/init returned", initRes.status);
    }

    const justUnlocked = new Set(loadJustUnlocked());
    const meta: GardenUiMeta = {
      streak,
      totalVisits,
      hadNewThisSession: justUnlocked.size > 0 || pending.length > 0,
    };
    renderGameUI(container, collData, justUnlocked, meta);

    if (pending.length > 0 && !hasRevealPlayed()) {
      await playVisitReveal(pending, { streak });
      // Re-render so NEW badges + polaroid strip appear after sequential reveal.
      renderGameUI(container, collData, new Set(loadJustUnlocked()), {
        ...meta,
        hadNewThisSession: true,
      });
    }
  } catch (err) {
    console.error("[game] init error:", err);
    container.innerHTML = `<div class="error-banner">Error: ${err instanceof Error ? err.message : "unknown"}</div>`;
  }
}

function renderGameUI(
  container: HTMLElement,
  collData: CollectionResponse,
  justUnlocked: Set<string>,
  meta: GardenUiMeta
) {
  const collectedIds = new Set(collData.collection.map((e) => e.creatureId));
  const visitCounts = new Map(collData.collection.map((e) => [e.creatureId, e.visitCount]));
  const streak = meta.streak;
  const streakHot = streak >= 3;

  const streakHeader =
    streak > 0
      ? `<div class="game-streak${streakHot ? " game-streak--hot" : ""}" data-streak="${streak}">
          ${streakFlameSvg(streak)}
          <span>${streakHot ? `Nights of bait: ${streak}` : `${streak}-day streak`}</span>
          ${streakHot ? `<button type="button" class="streak-share-btn game-streak-share">Share</button>` : ""}
        </div>`
      : "";

  container.innerHTML = `
    <div class="game-ui">
      <div class="game-header">
        <img
          class="game-header-art"
          src="assets/art/creatures-sheet.png"
          alt=""
          width="720"
          height="92"
          decoding="async"
        />
        <div class="game-header-veil" aria-hidden="true"></div>
        <div class="game-header-content">
          <img class="game-logo" src="assets/logo.png" width="44" height="44" alt="" />
          <h1>Your Garden</h1>
          <div class="completion">${collData.completionPercent}% of the field guide filled</div>
          ${streakHeader}
        </div>
      </div>

      <div class="game-tabs" role="tablist">
        <button type="button" class="tab-btn active" data-view="collection" role="tab" aria-selected="true">Collection</button>
        <button type="button" class="tab-btn" data-view="bait" role="tab" aria-selected="false">Tonight's Bait</button>
        <button type="button" class="tab-btn" data-view="migration" role="tab" aria-selected="false">Migration</button>
      </div>

      <div class="view-container">
        <div id="collection-view" class="view-panel active" role="tabpanel">
          ${renderCollectionView(collectedIds, justUnlocked, meta)}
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
        unlockAudio();
        playSelect();
        switchView(container, view);
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>(".bait-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      const baitId = btn.getAttribute("data-bait");
      if (baitId) {
        btn.classList.remove("bait-option--pop");
        // Force reflow so the pop animation restarts on every tap.
        void btn.offsetWidth;
        btn.classList.add("bait-option--pop");
        unlockAudio();
        playSelect();
        void selectBait(baitId, container);
      }
    });
  });

  container.querySelectorAll<HTMLElement>(".creature-cell").forEach((cell) => {
    cell.addEventListener("click", () => {
      const creatureId = cell.getAttribute("data-creature");
      if (creatureId) {
        unlockAudio();
        playSelect();
        showCreatureDetail(creatureId, collectedIds, visitCounts, streak);
      }
    });
  });

  container.querySelectorAll<HTMLElement>(".migratory-item").forEach((item) => {
    item.addEventListener("click", () => {
      const creatureId = item.getAttribute("data-creature");
      if (creatureId) {
        unlockAudio();
        playSelect();
        void viewMigrationJourney(creatureId);
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>(".gossip-copy-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      unlockAudio();
      playSelect();
      const id = btn.getAttribute("data-creature") ?? "";
      const name = btn.getAttribute("data-name") ?? "visitor";
      void copyFlexText(buildMigrationGossipText(name, id)).then((ok) => {
        showToast(ok ? "Theory seed copied for the comments." : "Could not copy.");
        if (ok) btn.textContent = "Copied!";
      });
    });
  });

  container.querySelectorAll<HTMLButtonElement>(".streak-share-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      unlockAudio();
      playSelect();
      const n = Number(btn.getAttribute("data-streak") ?? streak);
      void copyFlexText(buildStreakFlexText(n > 0 ? n : streak)).then((ok) => {
        showToast(ok ? "Streak flex copied. Drop it in the comments." : "Could not copy streak.");
        if (ok) btn.textContent = "Copied!";
      });
    });
  });
}

function renderCollectionView(
  collectedIds: Set<string>,
  justUnlocked: Set<string>,
  meta: GardenUiMeta
): string {
  const unlocked = [...justUnlocked];
  const strip =
    unlocked.length > 0
      ? renderTonightPolaroidStrip(unlocked, meta.streak)
      : "";

  // Too soon: nothing collected and no session unlocks.
  const empty =
    collectedIds.size === 0 && unlocked.length === 0 && meta.totalVisits === 0
      ? renderEmptyGardenState()
      : "";

  return `
    ${strip}
    ${empty}
    ${renderCollectionGrid(collectedIds, justUnlocked)}
  `;
}

function renderCollectionGrid(collectedIds: Set<string>, justUnlocked: Set<string>): string {
  const grid = ROSTER.map((creature) => {
    const collected = collectedIds.has(creature.id);
    const special = collected && isSpecialRarity(creature.rarity);
    const isNew = collected && justUnlocked.has(creature.id);
    const art = collected
      ? creatureSvg(creature, "sm", { className: special ? "art-special" : "" })
      : creatureSvg(creature, "sm", { silhouette: true });

    return `
      <button type="button" class="creature-cell ${collected ? "collected" : "uncollected"}${special ? " creature-cell--special" : ""}${isNew ? " creature-cell--new" : ""}" data-creature="${creature.id}">
        ${isNew ? `<span class="creature-new-badge">NEW</span>` : ""}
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
  const migrants = ROSTER.filter((r) => r.isOneOfOne);
  const gossipBlocks = migrants
    .map((creature) => {
      const dir = migrationCompass(creature.id);
      const gossip = `The ${creature.name} was seen heading ${dir} — leave a theory in the comments.`;
      return `
        <div class="gossip-banner gossip-banner--migration" role="status">
          <p class="gossip-line">${escapeGame(gossip)}</p>
          <button type="button" class="gossip-copy-btn" data-creature="${escapeGameAttr(creature.id)}" data-name="${escapeGameAttr(creature.name)}">Copy theory seed</button>
        </div>
      `;
    })
    .join("");

  return `
    <div class="migration-container">
      <h2>Migratory Creatures</h2>
      <p>One-of-ones that wander garden to garden. Follow the path, then leave a comment if you spot them.</p>
      ${gossipBlocks}
      <div class="migration-map" aria-hidden="true">
        <svg class="migration-map-svg" viewBox="0 0 320 72" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="migpath" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#8a7a4a"/>
              <stop offset="100%" stop-color="#c9a227"/>
            </linearGradient>
          </defs>
          <path d="M12 48 Q48 18 96 40 T180 28 T260 44 T308 22" fill="none" stroke="url(#migpath)" stroke-width="2.2" stroke-dasharray="4 3" stroke-linecap="round"/>
          <circle cx="12" cy="48" r="5" fill="#efe4c8" stroke="#2b2233" stroke-width="1.2"/>
          <circle cx="96" cy="40" r="5" fill="#efe4c8" stroke="#2b2233" stroke-width="1.2"/>
          <circle cx="180" cy="28" r="5" fill="#efe4c8" stroke="#2b2233" stroke-width="1.2"/>
          <circle cx="260" cy="44" r="5" fill="#efe4c8" stroke="#2b2233" stroke-width="1.2"/>
          <circle cx="308" cy="22" r="6" fill="#f5d76e" stroke="#2b2233" stroke-width="1.4"/>
          <path d="M300 16 L312 22 L300 28" fill="none" stroke="#2b2233" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <div class="migration-map-caption">Gardens along the route &middot; heading east</div>
      </div>
      <div class="migratory-list">
        ${migrants
          .map((creature) => {
            const heading = migrationHeading(creature.id);
            return `
          <button type="button" class="migratory-item" data-creature="${creature.id}">
            <div class="migratory-art">${creatureSvg(creature, "md")}</div>
            <div class="migratory-text">
              <div class="migratory-name">${creature.name}</div>
              <div class="migratory-heading">${creature.name} is ${heading}</div>
              <div class="migratory-affinity">Loves ${creature.baitAffinity.join(", ")} bait</div>
            </div>
          </button>
        `;
          })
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
    stashSessionStreak(data.garden.streak);
    container.querySelectorAll<HTMLButtonElement>(".bait-option").forEach((btn) => {
      const on = btn.getAttribute("data-bait") === baitId;
      btn.classList.toggle("selected", on);
      btn.classList.toggle("bait-option--locked-in", on);
    });
    playSuccess();
    const s = data.garden.streak;
    showToast(
      s >= 3
        ? `Bait set. Nights of bait: ${s}. The garden is listening.`
        : `Bait set for tonight! Streak: ${s} day${s !== 1 ? "s" : ""}.`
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
  visitCounts: Map<string, number>,
  streak: number
) {
  const creature = ROSTER.find((r) => r.id === creatureId);
  if (!creature) return;

  const collected = collectedIds.has(creatureId);
  const visits = visitCounts.get(creatureId) ?? 0;
  const special = isSpecialRarity(creature.rarity) || creature.isOneOfOne;
  const nights = streak > 0 ? streak : 1;

  const flexBlock =
    collected && special
      ? `<div class="detail-polaroid">
          <div class="polaroid-frame polaroid-frame--modal">
            <div class="polaroid-photo">${creatureSvg(creature, "lg")}</div>
            <div class="polaroid-meta">
              <div class="reveal-name">${escapeGame(creature.name)}</div>
              <div class="reveal-rarity rarity-${creature.rarity}">${rarityLabel(creature.rarity)}</div>
              <div class="polaroid-caught">Caught in my garden · streak ${nights}</div>
            </div>
          </div>
          <button type="button" class="flex-copy-btn" data-flex="${escapeGameAttr(buildRareFlexText(creature.name, nights))}">COPY FLEX</button>
        </div>`
      : "";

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
        ${flexBlock}
        <button type="button" class="modal-close-btn">Close</button>
      </div>
    </div>
  `;

  mountModal(modalHtml);
}

function showMigrationDetail(journey: MigratoryJourneyResponse) {
  const heading = migrationHeading(journey.creature.id);
  const stops = journey.journey;
  const pathDots = stops
    .map((_, i) => {
      const x = stops.length <= 1 ? 160 : 24 + (i / Math.max(stops.length - 1, 1)) * 272;
      return `<circle cx="${x}" cy="28" r="6" fill="#efe4c8" stroke="#2b2233" stroke-width="1.3"/>
        <text x="${x}" y="32" text-anchor="middle" font-size="8" font-family="Georgia, serif" fill="#2b2233">${i + 1}</text>`;
    })
    .join("");
  const pathLine =
    stops.length > 1
      ? `<path d="M24 28 ${stops
          .map((_, i) => {
            const x = 24 + (i / Math.max(stops.length - 1, 1)) * 272;
            return `L${x} 28`;
          })
          .join(" ")}" fill="none" stroke="#c9a227" stroke-width="2" stroke-dasharray="5 4"/>`
      : `<path d="M24 28 Q160 8 296 28" fill="none" stroke="#c9a227" stroke-width="2" stroke-dasharray="5 4"/>`;

  const journeyHtml = stops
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

  const gossip = buildMigrationGossipText(journey.creature.name, journey.creature.id);

  const modalHtml = `
    <div class="modal-overlay">
      <div class="modal-content modal-content--special">
        <div class="modal-art">${creatureSvg(journey.creature, "lg")}</div>
        <h2>${journey.creature.name}</h2>
        <p class="journey-status">${statusLine}</p>
        <p class="journey-heading">${journey.creature.name} is ${heading}</p>
        <div class="gossip-banner gossip-banner--modal" role="status">
          <p class="gossip-line">${escapeGame(gossip)}</p>
          <button type="button" class="gossip-copy-btn" data-creature="${escapeGameAttr(journey.creature.id)}" data-name="${escapeGameAttr(journey.creature.name)}">Copy theory seed</button>
        </div>
        <div class="journey-path-map" aria-hidden="true">
          <svg viewBox="0 0 320 48" xmlns="http://www.w3.org/2000/svg" class="journey-path-svg">
            ${pathLine}
            ${pathDots || `<circle cx="160" cy="28" r="7" fill="#f5d76e" stroke="#2b2233" stroke-width="1.4"/>`}
          </svg>
        </div>
        <div class="journey-log">
          ${journeyHtml || `<p class="journey-empty">No recorded stops yet. Watch the hollows.</p>`}
        </div>
        <p class="journey-comment-invite">Spot them? Leave a comment on the post.</p>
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

  overlay.querySelectorAll<HTMLButtonElement>(".gossip-copy-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      unlockAudio();
      const id = btn.getAttribute("data-creature") ?? "";
      const name = btn.getAttribute("data-name") ?? "visitor";
      void copyFlexText(buildMigrationGossipText(name, id)).then((ok) => {
        showToast(ok ? "Theory seed copied for the comments." : "Could not copy.");
        if (ok) btn.textContent = "Copied!";
      });
    });
  });

  overlay.querySelectorAll<HTMLButtonElement>(".flex-copy-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      unlockAudio();
      const text = btn.getAttribute("data-flex") ?? "";
      void copyFlexText(text).then((ok) => {
        showToast(ok ? "Flex copied. Paste into a comment." : "Could not copy.");
        if (ok) btn.textContent = "COPIED!";
      });
    });
  });
}

function closeModal() {
  document.querySelector(".modal-overlay")?.remove();
}

function escapeGame(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeGameAttr(s: string): string {
  return escapeGame(s).replace(/'/g, "&#39;");
}

document.addEventListener("DOMContentLoaded", init);
