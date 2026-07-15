/**
 * VISITORS game view — playable garden first, field guide second.
 * Primary loop: place bait piles, photograph critters, pet them so they pose.
 * Overnight rolls still power retention; this is what you DO on open.
 */

import { showToast } from "@devvit/web/client";
import type {
  CollectionResponse,
  InitResponse,
  MigratoryJourneyResponse,
  VisitEvent,
  BaitType,
} from "../shared/types";
import { ROSTER, BAIT_OPTIONS, TOTAL_CREATURES } from "../shared/constants";
import {
  buildMigrationGossipText,
  buildStreakFlexText,
  creatureSvg,
  hasRevealPlayed,
  isSpecialRarity,
  loadJustUnlocked,
  loadSessionStreak,
  migrationCompass,
  migrationHeading,
  playVisitReveal,
  rarityLabel,
  shareToFeedOrClipboard,
  stashJustUnlocked,
  stashPendingReveal,
  stashSessionStreak,
  streakFlameSvg,
  takePendingReveal,
  unseenCreatureIds,
} from "./creatures";
import { playSelect, playSuccess, unlockAudio } from "./audio";
import { mountGardenPlay } from "./gardenPlay";

type ViewName = "play" | "collection" | "migration" | "visit";

let unmountPlay: (() => void) | null = null;
/** Kept so Play tab can remount Phaser after leaving Field guide / Migration. */
let lastPlayOpts: Parameters<typeof mountGardenPlay>[1] | null = null;

async function init() {
  const container = document.getElementById("game-container");
  if (!container) {
    console.error("[game] game-container not found");
    return;
  }

  try {
    const [collRes, initRes] = await Promise.all([
      fetch("/api/collection", { method: "GET" }),
      fetch("/api/init", { method: "GET" }),
    ]);

    // Offline / preview: still mount the playground so the game is playable
    // without Reddit (static host, local smoke). Live sub uses real Redis.
    let collData: CollectionResponse = {
      collection: [],
      distinctSpecies: 0,
      completionPercent: 0,
    };
    if (collRes.ok) {
      collData = await collRes.json();
    } else {
      console.error("[game] /api/collection returned", collRes.status, "(demo garden mode)");
    }

    let pending: VisitEvent[] = takePendingReveal();
    let streak = loadSessionStreak();
    let totalVisits = 0;
    let currentBaitId: BaitType = "seed";

    if (initRes.ok) {
      const initData: InitResponse = await initRes.json();
      streak = initData.garden.streak;
      totalVisits = initData.garden.totalVisits;
      currentBaitId = initData.garden.currentBaitId;
      stashSessionStreak(streak);
      if (initData.newVisits.length > 0) {
        stashPendingReveal(initData.newVisits);
        stashJustUnlocked(unseenCreatureIds(initData.newVisits));
        if (pending.length === 0) {
          pending = initData.newVisits;
        }
      }
    } else {
      console.error("[game] /api/init returned", initRes.status, "(demo garden mode)");
    }

    const justUnlocked = new Set(loadJustUnlocked());

    if (pending.length > 0 && !hasRevealPlayed()) {
      unlockAudio();
      await playVisitReveal(pending, { streak });
    }

    renderShell(container, collData, {
      streak,
      totalVisits,
      pending,
      justUnlocked,
      currentBaitId,
    });
  } catch (err) {
    console.error("[game] init error:", err);
    container.innerHTML = `<div class="error-banner">Error: ${err instanceof Error ? err.message : "unknown"}</div>`;
  }
}

type ShellMeta = {
  streak: number;
  totalVisits: number;
  pending: VisitEvent[];
  justUnlocked: Set<string>;
  currentBaitId: BaitType;
};

function renderShell(container: HTMLElement, collData: CollectionResponse, meta: ShellMeta) {
  if (unmountPlay) {
    unmountPlay();
    unmountPlay = null;
  }

  const streak = meta.streak;
  const streakHot = streak >= 3;
  const pct = collData.completionPercent;

  // Play-first: hide Field guide until something is logged (collection, visits, or pending reveal).
  const showFieldGuide =
    collData.collection.length > 0 || meta.totalVisits > 0 || meta.pending.length > 0 || meta.justUnlocked.size > 0;

  const shareBtnHtml =
    streak > 0
      ? `<button type="button" class="streak-share-btn game-streak-share" data-streak="${streak}">Share streak</button>`
      : collData.collection.length > 0
        ? `<button type="button" class="streak-share-btn game-streak-share" data-streak="0">Share garden</button>`
        : "";

  container.innerHTML = `
    <div class="game-ui game-ui--play">
      <header class="play-header">
        <div class="play-header-left">
          <img class="game-logo" src="assets/logo.png" width="36" height="36" alt="" />
          <div>
            <h1>Your Garden</h1>
            <div class="completion">${pct}% field guide · ${meta.totalVisits} visits</div>
          </div>
        </div>
        <div class="play-header-right">
          ${
            streak > 0
              ? `<div class="game-streak${streakHot ? " game-streak--hot" : ""}">${streakFlameSvg(streak)} ${streakHot ? `Nights: ${streak}` : `${streak}d`}</div>`
              : ""
          }
          ${shareBtnHtml}
        </div>
      </header>
      <div class="play-challenge-banner" role="status">Tonight's challenge: photograph 2 rares</div>

      <div class="game-tabs" role="tablist">
        <button type="button" class="tab-btn active" data-view="play" role="tab" aria-selected="true">Play</button>
        ${
          showFieldGuide
            ? `<button type="button" class="tab-btn" data-view="collection" role="tab" aria-selected="false">Field guide</button>`
            : ""
        }
        <button type="button" class="tab-btn" data-view="migration" role="tab" aria-selected="false">Migration</button>
        <button type="button" class="tab-btn" data-view="visit" role="tab" aria-selected="false">Visit</button>
      </div>

      <div class="view-container">
        <div id="play-view" class="view-panel active" role="tabpanel"></div>
        ${
          showFieldGuide
            ? `<div id="collection-view" class="view-panel" role="tabpanel">
          ${renderCollectionView(collData, meta.justUnlocked)}
        </div>`
            : ""
        }
        <div id="migration-view" class="view-panel" role="tabpanel">
          ${renderMigrationTracker()}
        </div>
        <div id="visit-view" class="view-panel" role="tabpanel">
          ${renderVisitFriendPanel()}
        </div>
      </div>

      <div class="play-footer">
        <button type="button" class="overnight-btn" data-action="simulate-overnight" hidden>Skip to morning</button>
      </div>
    </div>
  `;

  const playHost = container.querySelector<HTMLElement>("#play-view")!;
  lastPlayOpts = {
    collection: collData.collection,
    pending: meta.pending,
    streak,
    currentBaitId: meta.currentBaitId,
    onBaitChanged: (baitId) => {
      if (lastPlayOpts) lastPlayOpts.currentBaitId = baitId;
    },
  };
  unmountPlay = mountGardenPlay(playHost, lastPlayOpts);

  container.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const view = btn.getAttribute("data-view") as ViewName | null;
      if (!view) return;
      unlockAudio();
      playSelect();
      switchView(container, view);
    });
  });

  container.querySelectorAll<HTMLElement>(".creature-cell").forEach((cell) => {
    cell.addEventListener("click", () => {
      const creatureId = cell.getAttribute("data-creature");
      if (!creatureId) return;
      unlockAudio();
      playSelect();
      const collected = new Set(collData.collection.map((e) => e.creatureId));
      const counts = new Map(collData.collection.map((e) => [e.creatureId, e.visitCount]));
      showCreatureDetail(creatureId, collected, counts, streak);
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
      void shareToFeedOrClipboard(buildMigrationGossipText(name, id)).then((result) => {
        if (result === "posted") {
          showToast("Theory posted to comments.");
          btn.textContent = "Posted!";
        } else if (result === "copied") {
          showToast("Theory seed copied for the comments.");
          btn.textContent = "Copied!";
        } else {
          showToast("Could not share.");
        }
      });
    });
  });

  const overnightBtn = container.querySelector<HTMLButtonElement>(".overnight-btn");
  if (overnightBtn) {
    // Production: hidden. Dev/demo only via ?demo=1 (critics flagged unshippable cheat).
    try {
      if (new URLSearchParams(window.location.search).get("demo") === "1") {
        overnightBtn.hidden = false;
      }
    } catch {
      /* ignore */
    }
    overnightBtn.addEventListener("click", () => {
      unlockAudio();
      playSelect();
      void simulateOvernight(overnightBtn);
    });
  }

  const share = container.querySelector<HTMLButtonElement>(".streak-share-btn");
  share?.addEventListener("click", () => {
    unlockAudio();
    playSelect();
    const n = Number(share.getAttribute("data-streak") ?? streak);
    const text =
      n > 0
        ? buildStreakFlexText(n)
        : `VISITORS: ${collData.distinctSpecies}/${TOTAL_CREATURES} species in my garden. What's in yours?`;
    void shareToFeedOrClipboard(text).then((result) => {
      if (result === "posted") {
        showToast("Shared to comments.");
        share.textContent = "Posted!";
      } else if (result === "copied") {
        showToast("Copied. Paste it in a comment.");
        share.textContent = "Copied!";
      } else {
        showToast("Could not share.");
      }
    });
  });
}

function switchView(container: HTMLElement, newView: ViewName) {
  container.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((btn) => {
    const on = btn.getAttribute("data-view") === newView;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  container.querySelectorAll(".view-panel").forEach((panel) => panel.classList.remove("active"));
  container.querySelector(`#${newView}-view`)?.classList.add("active");

  // Tear down Phaser when leaving Play (saves WebGL + RAF); remount on return.
  const playHost = container.querySelector<HTMLElement>("#play-view");
  if (newView === "play") {
    if (!unmountPlay && playHost && lastPlayOpts) {
      unmountPlay = mountGardenPlay(playHost, lastPlayOpts);
    }
  } else if (unmountPlay) {
    unmountPlay();
    unmountPlay = null;
  }

  if (newView === "visit") {
    wireVisitFriendForm(container);
  }
}

function renderVisitFriendPanel(): string {
  return `
    <div class="visit-panel">
      <h2>Visit a garden</h2>
      <p class="guide-intro">Peek at a friend's public garden: bait, streak, and what they have collected.</p>
      <form class="visit-form" data-visit-form>
        <label class="visit-label" for="visit-u">u/</label>
        <input id="visit-u" name="friend" class="visit-input" maxlength="32" placeholder="friend_username" autocomplete="off" />
        <button type="submit" class="visit-go">VISIT</button>
      </form>
      <div class="visit-result" data-visit-result hidden></div>
    </div>
  `;
}

function wireVisitFriendForm(container: HTMLElement): void {
  const form = container.querySelector<HTMLFormElement>("[data-visit-form]");
  const out = container.querySelector<HTMLElement>("[data-visit-result]");
  if (!form || !out || form.dataset.wired === "1") return;
  form.dataset.wired = "1";
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = form.querySelector<HTMLInputElement>("input[name=friend]");
    const raw = (input?.value ?? "").trim().replace(/^u\//i, "");
    if (!raw || !/^[A-Za-z0-9_-]{2,32}$/.test(raw)) {
      showToast("Enter a Reddit username");
      return;
    }
    void loadFriendGarden(raw, out);
  });
}

async function loadFriendGarden(username: string, out: HTMLElement): Promise<void> {
  out.hidden = false;
  out.innerHTML = `<p class="visit-loading">Looking up u/${escapeHtml(username)}…</p>`;
  try {
    const res = await fetch(`/api/garden/${encodeURIComponent(username)}`);
    if (!res.ok) {
      out.innerHTML = `<p class="visit-error">No garden for u/${escapeHtml(username)} yet.</p>`;
      return;
    }
    const data = (await res.json()) as import("../shared/types").PublicGardenResponse;
    const names = data.topCreatures
      .map((id) => ROSTER.find((r) => r.id === id)?.name ?? id)
      .slice(0, 6);
    const mig = data.holdingMigratoryId
      ? ROSTER.find((r) => r.id === data.holdingMigratoryId)?.name
      : null;
    out.innerHTML = `
      <div class="visit-card">
        <h3>u/${escapeHtml(data.username)}</h3>
        <p><strong>${data.streak}</strong> night streak · bait: <strong>${escapeHtml(data.currentBaitId)}</strong></p>
        <p><strong>${data.distinctSpecies}</strong> species · <strong>${data.totalVisits}</strong> visits</p>
        ${mig ? `<p class="visit-mig">Holding migratory: <strong>${escapeHtml(mig)}</strong></p>` : ""}
        <p class="visit-top">Top sightings: ${names.length ? names.map(escapeHtml).join(", ") : "none yet"}</p>
      </div>
    `;
  } catch (err) {
    console.error("[game] visit garden failed:", err);
    out.innerHTML = `<p class="visit-error">Could not load that garden.</p>`;
  }
}

function renderCollectionView(collData: CollectionResponse, justUnlocked: Set<string>): string {
  const collectedIds = new Set(collData.collection.map((e) => e.creatureId));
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
      </button>`;
  }).join("");

  return `
    <p class="guide-intro">${collData.distinctSpecies}/${TOTAL_CREATURES} species logged. Photograph them in Play to feel the hunt.</p>
    <div class="collection-grid">${grid}</div>
  `;
}

function renderMigrationTracker(): string {
  const migrants = ROSTER.filter((r) => r.isOneOfOne);
  const gossipBlocks = migrants
    .map((creature) => {
      const dir = migrationCompass(creature.id);
      return `
        <div class="gossip-banner gossip-banner--migration" role="status">
          <p class="gossip-line">The ${creature.name} was seen heading ${dir}.</p>
          <button type="button" class="gossip-copy-btn" data-creature="${escapeAttr(creature.id)}" data-name="${escapeAttr(creature.name)}">Copy theory seed</button>
        </div>`;
    })
    .join("");

  return `
    <div class="migration-container">
      <h2>Migratory creatures</h2>
      <p>One-of-ones that wander garden to garden. Spot them in Play, then argue in the comments.</p>
      ${gossipBlocks}
      <div class="migratory-list">
        ${migrants
          .map(
            (creature) => `
          <button type="button" class="migratory-item" data-creature="${creature.id}">
            <div class="migratory-art">${creatureSvg(creature, "md")}</div>
            <div class="migratory-text">
              <div class="migratory-name">${creature.name}</div>
              <div class="migratory-heading">${creature.name} is ${migrationHeading(creature.id)}</div>
              <div class="migratory-affinity">Loves ${creature.baitAffinity.join(", ")}</div>
            </div>
          </button>`
          )
          .join("")}
      </div>
    </div>
  `;
}

async function simulateOvernight(btn: HTMLButtonElement) {
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Advancing night…";
  try {
    const res = await fetch("/api/simulate-overnight", { method: "POST" });
    if (!res.ok) {
      console.error("[game] simulate-overnight failed:", res.status);
      showToast("Could not skip to morning.");
      btn.disabled = false;
      btn.textContent = prev;
      return;
    }
    playSuccess();
    showToast("Morning is near. Close and re-open to meet new visitors.");
    btn.textContent = "Night advanced. Re-open post.";
  } catch (err) {
    console.error("[game] simulate-overnight error:", err);
    showToast("Could not skip to morning.");
    btn.disabled = false;
    btn.textContent = prev;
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
    showMigrationDetail(await res.json());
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

  const overlay = document.createElement("div");
  overlay.className = "detail-overlay";
  overlay.innerHTML = `
    <div class="detail-card">
      <div class="detail-art">${creatureSvg(creature, "lg", { silhouette: !collected })}</div>
      <h2>${creature.name}</h2>
      <div class="detail-rarity rarity-${creature.rarity}">${rarityLabel(creature.rarity)}</div>
      <p>Bait affinity: ${creature.baitAffinity.join(", ")}</p>
      <p>Kind: ${creature.archetype}</p>
      <p>${collected ? `Seen ${visits} time${visits === 1 ? "" : "s"}. Streak nights: ${streak || 1}.` : "Not yet seen. Place matching bait and wait overnight, then photograph them in Play."}</p>
      <button type="button" class="detail-close">Close</button>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.querySelector(".detail-close")?.addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

function showMigrationDetail(journey: MigratoryJourneyResponse) {
  const overlay = document.createElement("div");
  overlay.className = "detail-overlay";
  const holder = journey.current.holderUsername?.trim();
  const holderHero =
    journey.current.isHeld && holder
      ? `<p class="holder-hero" role="status"><strong>u/${escapeHtml(holder)}</strong> has them right now.</p>`
      : journey.current.isHeld
        ? `<p class="holder-hero" role="status">Currently held in a garden.</p>`
        : `<p class="holder-hero" role="status">Wandering free.</p>`;
  const steps = journey.journey
    .map((j) => `<li>${escapeHtml(j.description)} · ${new Date(j.ts).toLocaleDateString()}</li>`)
    .join("");
  overlay.innerHTML = `
    <div class="detail-card">
      <div class="detail-art">${creatureSvg(journey.creature, "lg")}</div>
      <h2>${escapeHtml(journey.creature.name)}</h2>
      ${holderHero}
      <ul class="journey-list">${steps || "<li>No stops logged yet.</li>"}</ul>
      <button type="button" class="detail-close">Close</button>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.querySelector(".detail-close")?.addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

void BAIT_OPTIONS;
void init();
