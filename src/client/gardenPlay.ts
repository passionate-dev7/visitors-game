/**
 * VISITORS garden playground — Phaser mount + DOM tool overlay.
 *
 * Splash stays pure DOM. The play surface is a real Phaser 4 game
 * (Boot → Garden) parented into #garden-phaser. Tools/bait/status stay
 * as a DOM overlay so taps stay accessible on Reddit mobile webviews.
 */

import * as Phaser from "phaser";
import { AUTO, Game, Scale } from "phaser";
import type { BaitType } from "../shared/types";
import { BAIT_OPTIONS } from "../shared/constants";
import { creatureById, creatureSvg, rarityLabel } from "./creatures";
import { playSelect, unlockAudio } from "./audio";
import { Boot } from "./scenes/Boot";
import {
  Garden,
  GARDEN_H,
  GARDEN_W,
  type GardenHud,
  type GardenPlayOpts,
  type GardenTool,
} from "./scenes/Garden";

export type { GardenPlayOpts };

const BAIT_EMOJI: Record<BaitType, string> = {
  seed: "🌾",
  nectar: "🍯",
  moss: "🌿",
  meat: "🍖",
  fish: "🐟",
};

const CHALLENGE_GOAL = 2;
const CHALLENGE_STORAGE_KEY = "visitors_daily_challenge";

function challengeDayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function loadChallengeProgress(): number {
  try {
    const raw = localStorage.getItem(CHALLENGE_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { day?: string; rares?: number };
    if (parsed.day !== challengeDayKey()) return 0;
    return Math.max(0, Math.min(CHALLENGE_GOAL, Number(parsed.rares) || 0));
  } catch {
    return 0;
  }
}

/**
 * Mount the Phaser garden + DOM HUD into `host`.
 * Returns an unmount that destroys the Phaser game and removes the HUD.
 */
export function mountGardenPlay(host: HTMLElement, opts: GardenPlayOpts): () => void {
  unlockAudio();

  let selectedBait: BaitType = opts.currentBaitId || "seed";
  const rarePhotos = loadChallengeProgress();
  const challengeDone = rarePhotos >= CHALLENGE_GOAL;

  const hud = document.createElement("div");
  hud.className = "garden-play";
  hud.innerHTML = `
    <div class="garden-challenge${challengeDone ? " garden-challenge--done" : ""}" data-challenge role="status">
      <span class="garden-challenge-label">Tonight's challenge:</span>
      <span class="garden-challenge-text">photograph ${CHALLENGE_GOAL} rares</span>
      <span class="garden-challenge-progress" data-challenge-prog>${rarePhotos}/${CHALLENGE_GOAL}</span>
    </div>
    <div class="garden-toolbar" role="toolbar" aria-label="Garden tools">
      <button type="button" class="gtool active" data-tool="place" title="Place bait">Place bait</button>
      <button type="button" class="gtool" data-tool="camera" title="Photograph">Camera</button>
      <button type="button" class="gtool" data-tool="pet" title="Pet / feed">Pet</button>
    </div>
    <div class="garden-bait-row" role="group" aria-label="Bait type">
      ${Object.entries(BAIT_OPTIONS)
        .map(
          ([k, opt]) => `
        <button type="button" class="gbait${k === selectedBait ? " selected" : ""}" data-bait="${k}" title="${opt.label}">
          <span class="gbait-icon">${BAIT_EMOJI[k as BaitType]}</span>
          <span class="gbait-name">${opt.label.split(" (")[0]}</span>
        </button>`
        )
        .join("")}
    </div>
    <div class="garden-stage-wrap">
      <div id="garden-phaser" class="garden-phaser" aria-label="Your garden playground"></div>
      <div class="garden-hint-row" data-hint-row>
        <div class="garden-hint" data-tip>1. Drop bait</div>
        <button type="button" class="garden-tip-skip" data-tip-skip>Got it</button>
      </div>
    </div>
    <div class="garden-status">
      <span class="gstat photos">📷 <b data-photos>5</b></span>
      <span class="gstat score" data-score-wrap>★ <b data-score>0</b></span>
      <span class="gstat combo" data-combo-wrap hidden>COMBO <b data-combo>x1</b></span>
      <span class="gstat piles">Piles <b data-piles>1</b>/3</span>
      <span class="gstat critters">Out <b data-critters>0</b></span>
    </div>
  `;
  host.appendChild(hud);

  const phaserParent = hud.querySelector<HTMLElement>("#garden-phaser")!;
  const photosEl = hud.querySelector<HTMLElement>("[data-photos]")!;
  const scoreEl = hud.querySelector<HTMLElement>("[data-score]")!;
  const scoreWrap = hud.querySelector<HTMLElement>("[data-score-wrap]")!;
  const pilesEl = hud.querySelector<HTMLElement>("[data-piles]")!;
  const crittersEl = hud.querySelector<HTMLElement>("[data-critters]")!;
  const hintEl = hud.querySelector<HTMLElement>("[data-tip]")!;
  const tipSkipBtn = hud.querySelector<HTMLButtonElement>("[data-tip-skip]")!;
  const hintRow = hud.querySelector<HTMLElement>("[data-hint-row]")!;
  const comboWrap = hud.querySelector<HTMLElement>("[data-combo-wrap]")!;
  const comboEl = hud.querySelector<HTMLElement>("[data-combo]")!;
  const challengeProgEl = hud.querySelector<HTMLElement>("[data-challenge-prog]")!;
  const challengeBanner = hud.querySelector<HTMLElement>("[data-challenge]")!;

  let scorePulseTimer = 0;

  const gardenHud: GardenHud = {
    root: hud,
    photosEl,
    scoreEl,
    pilesEl,
    crittersEl,
    hintEl,
    comboWrap,
    comboEl,
    challengeProgEl,
    challengeBanner,
    setToolActive(tool: GardenTool) {
      hud.querySelectorAll(".gtool").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-tool") === tool);
      });
    },
    setBaitSelected(bait: BaitType) {
      selectedBait = bait;
      hud.querySelectorAll(".gbait").forEach((b) => {
        b.classList.toggle("selected", b.getAttribute("data-bait") === bait);
      });
    },
    setTipSkipVisible(visible: boolean) {
      tipSkipBtn.hidden = !visible;
      hintRow.classList.toggle("garden-hint-row--done", !visible);
    },
    pulseScore() {
      scoreWrap.classList.remove("garden-score--pulse");
      // Force reflow so re-adding restarts the animation.
      void scoreWrap.offsetWidth;
      scoreWrap.classList.add("garden-score--pulse");
      window.clearTimeout(scorePulseTimer);
      scorePulseTimer = window.setTimeout(() => {
        scoreWrap.classList.remove("garden-score--pulse");
      }, 480);
    },
  };

  const config: Phaser.Types.Core.GameConfig = {
    type: AUTO,
    parent: phaserParent,
    width: GARDEN_W,
    height: GARDEN_H,
    backgroundColor: "#1a2430",
    scale: {
      mode: Scale.FIT,
      autoCenter: Scale.CENTER_BOTH,
      parent: phaserParent,
      width: GARDEN_W,
      height: GARDEN_H,
      expandParent: false,
    },
    fps: { target: 60, min: 30 },
    scene: [Boot, Garden],
    banner: false,
    callbacks: {
      // Registry must be ready before Boot → Garden create runs.
      preBoot: (g) => {
        g.registry.set("gardenOpts", opts);
        g.registry.set("gardenHud", gardenHud);
      },
    },
  };

  const game = new Game(config);

  const refreshScale = (): void => {
    try {
      if (!game || !game.isRunning) return;
      game.scale.refresh();
    } catch (err) {
      console.error("[garden] scale refresh failed", err);
    }
  };

  // Keep FIT scale locked to the stage box when the play panel resizes
  // (tab switches, mobile keyboard, Reddit webview chrome).
  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      refreshScale();
    });
    resizeObserver.observe(phaserParent);
  }
  const onWinResize = (): void => refreshScale();
  window.addEventListener("resize", onWinResize);
  // One frame later: parent may still be settling flex layout.
  requestAnimationFrame(() => refreshScale());

  hud.querySelectorAll<HTMLButtonElement>(".gtool").forEach((btn) => {
    btn.addEventListener("click", () => {
      unlockAudio();
      playSelect();
      const tool = (btn.getAttribute("data-tool") as GardenTool) || "place";
      game.events.emit("garden-tool", tool);
    });
  });

  hud.querySelectorAll<HTMLButtonElement>(".gbait").forEach((btn) => {
    btn.addEventListener("click", () => {
      unlockAudio();
      playSelect();
      const id = btn.getAttribute("data-bait") as BaitType;
      if (!id) return;
      game.events.emit("garden-bait", id);
    });
  });

  tipSkipBtn.addEventListener("click", () => {
    unlockAudio();
    playSelect();
    game.events.emit("garden-tips-skip");
  });

  return () => {
    window.clearTimeout(scorePulseTimer);
    window.removeEventListener("resize", onWinResize);
    try {
      resizeObserver?.disconnect();
    } catch (err) {
      console.error("[garden] resize observer disconnect failed", err);
    }
    resizeObserver = null;
    try {
      game.destroy(true);
    } catch (err) {
      console.error("[garden] phaser destroy failed", err);
    }
    hud.remove();
  };
}

/** Tiny label for guide cells. */
export function critterLabel(creatureId: string): string {
  const c = creatureById(creatureId);
  return c ? `${c.name} · ${rarityLabel(c.rarity)}` : creatureId;
}

export { creatureSvg };
