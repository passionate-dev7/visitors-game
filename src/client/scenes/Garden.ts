/**
 * VISITORS — Garden scene (Phaser 4 play surface).
 *
 * Full interactive garden ported from the former canvas-2d gardenPlay:
 * place bait piles, camera photos + combos, pet, fireflies for film,
 * double-tap scare pulse, scent trails, floating text, daily challenge.
 * DOM overlay (tools / bait / status) lives outside Phaser; this scene
 * owns the world sim and juice (particles, shake, flash).
 */

import * as Phaser from "phaser";
import { showToast } from "@devvit/web/client";
import type { BaitType, CollectionEntry, VisitEvent } from "../../shared/types";
import { BAIT_OPTIONS, ROSTER } from "../../shared/constants";
import { creatureById } from "../creatures";
import {
  playChime,
  playRustle,
  playSelect,
  playSuccess,
  playSparkle,
  unlockAudio,
} from "../audio";
import { photoStars, starGlyphs, markMission } from "../../shared/rewards";

export const GARDEN_W = 360;
export const GARDEN_H = 420;

export type GardenTool = "place" | "camera" | "pet";

export type GardenPlayOpts = {
  collection: CollectionEntry[];
  pending: VisitEvent[];
  streak: number;
  currentBaitId: BaitType;
  onBaitChanged?: (baitId: BaitType) => void;
};

/** DOM bridge wired by mountGardenPlay. */
export type GardenHud = {
  root: HTMLElement;
  photosEl: HTMLElement;
  scoreEl: HTMLElement;
  pilesEl: HTMLElement;
  crittersEl: HTMLElement;
  hintEl: HTMLElement;
  comboWrap: HTMLElement;
  comboEl: HTMLElement;
  challengeProgEl: HTMLElement;
  challengeBanner: HTMLElement;
  setToolActive: (tool: GardenTool) => void;
  setBaitSelected: (bait: BaitType) => void;
  /** Hide/show the "Got it" tip skip control. */
  setTipSkipVisible: (visible: boolean) => void;
  /** Pulse score HUD when album points increase. */
  pulseScore: () => void;
};

type Critter = {
  id: string;
  creatureId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  scale: number;
  /** 0→1 enter animation (scale-from-zero bounce). */
  enterT: number;
  spook: number;
  photoReady: number;
  justUnlocked: boolean;
  hungerBoost: number;
  hopPhase: number;
  hopVel: number;
};

type BaitPile = {
  id: string;
  baitId: BaitType;
  x: number;
  y: number;
  strength: number;
  /** 0→1 place animation (easeOutBack scale bounce). */
  bounceT: number;
};

type Firefly = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  pulse: number;
};

type FloatText = {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  color: string;
  scale: number;
};

type ScentDot = {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  baitId: BaitType;
};

type ScarePulse = {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
};

const BAIT_EMOJI: Record<BaitType, string> = {
  seed: "🌾",
  nectar: "🍯",
  moss: "🌿",
  meat: "🍖",
  fish: "🐟",
};

const MAX_FILM = 8;
const COMBO_WINDOW_MS = 4000;
const FIREFLY_SPAWN_S = 12;
const FLOAT_POOL = 16;
const TUTORIAL_TIPS = [
  "1. Drop bait",
  "2. Pet to calm",
  "3. Snap when glowing",
] as const;
const TIPS_SKIP_KEY = "visitors_tips_skipped";
const CHALLENGE_GOAL = 2;
const CHALLENGE_STORAGE_KEY = "visitors_daily_challenge";

function tipsSkippedThisSession(): boolean {
  try {
    return sessionStorage.getItem(TIPS_SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

function markTipsSkipped(): void {
  try {
    sessionStorage.setItem(TIPS_SKIP_KEY, "1");
  } catch (err) {
    console.error("[garden] tips skip save failed", err);
  }
}

/** easeOutBack: 0→1 with bounce overshoot for critter enter scale. */
function enterScale(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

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

function saveChallengeProgress(rares: number): void {
  try {
    localStorage.setItem(
      CHALLENGE_STORAGE_KEY,
      JSON.stringify({ day: challengeDayKey(), rares: Math.min(CHALLENGE_GOAL, rares) })
    );
  } catch (err) {
    console.error("[garden] challenge save failed", err);
  }
}

function rarityColor(creatureId: string): number {
  const def = creatureById(creatureId);
  if (def?.rarity === "migratory") return 0xc9a227;
  if (def?.rarity === "rare") return 0x7a5cff;
  if (def?.rarity === "uncommon") return 0x3d8f6e;
  return 0xc4a574;
}

export class Garden extends Phaser.Scene {
  private opts!: GardenPlayOpts;
  private hud!: GardenHud;

  private tool: GardenTool = "place";
  private selectedBait: BaitType = "seed";
  private photosLeft = 5;
  private score = 0;
  private timeSec = 0;
  private flash = 0;
  private reticle = { x: GARDEN_W / 2, y: GARDEN_H / 2, on: false };

  private combo = 0;
  private lastGoodShotAt = 0;

  private fireflyTimer = FIREFLY_SPAWN_S * 0.4;
  private fireflies: Firefly[] = [];
  private lastEmptyTapAt = 0;
  private lastEmptyTapX = 0;
  private lastEmptyTapY = 0;
  private scarePulses: ScarePulse[] = [];

  private tipIndex = 0;
  private tipTimer = 0;
  private tipsDone = false;

  private rarePhotos = 0;
  private scentDots: ScentDot[] = [];
  private scentSpawnAcc = 0;

  private floats: FloatText[] = [];
  private piles: BaitPile[] = [];
  private critters: Critter[] = [];

  private bgG!: Phaser.GameObjects.Graphics;
  private worldG!: Phaser.GameObjects.Graphics;
  private scentG!: Phaser.GameObjects.Graphics;
  private fxG!: Phaser.GameObjects.Graphics;
  private reticleG!: Phaser.GameObjects.Graphics;
  private flashRect!: Phaser.GameObjects.Rectangle;
  private modeLabel!: Phaser.GameObjects.Text;
  private comboLabel!: Phaser.GameObjects.Text;
  private floatTexts: Phaser.GameObjects.Text[] = [];
  private pileLabels: Phaser.GameObjects.Text[] = [];
  /** Soft night-sky ambient firefly motes (background). */
  private ambientFf: Phaser.GameObjects.Particles.ParticleEmitter | null = null;

  private onToolEvent = (tool: GardenTool): void => this.setTool(tool);
  private onBaitEvent = (bait: BaitType): void => this.selectBait(bait);
  private onTipsSkipEvent = (): void => this.skipTips();

  constructor() {
    super("Garden");
  }

  create(): void {
    this.opts = this.registry.get("gardenOpts") as GardenPlayOpts;
    this.hud = this.registry.get("gardenHud") as GardenHud;
    if (!this.opts || !this.hud) {
      console.error("[Garden] missing registry gardenOpts/gardenHud");
      return;
    }

    unlockAudio();
    this.selectedBait = this.opts.currentBaitId || "seed";
    this.rarePhotos = loadChallengeProgress();
    this.tipsDone = tipsSkippedThisSession();
    this.floats = Array.from({ length: FLOAT_POOL }, () => ({
      active: false,
      x: 0,
      y: 0,
      vy: -28,
      life: 0,
      maxLife: 1.2,
      text: "",
      color: "#f5d76e",
      scale: 1,
    }));

    this.bakeParticleTextures();
    this.drawStaticBackground();
    this.spawnAmbientFireflies();

    this.scentG = this.add.graphics().setDepth(2);
    this.worldG = this.add.graphics().setDepth(3);
    this.fxG = this.add.graphics().setDepth(6);
    this.reticleG = this.add.graphics().setDepth(8);

    this.flashRect = this.add
      .rectangle(GARDEN_W / 2, GARDEN_H / 2, GARDEN_W, GARDEN_H, 0xffffff, 0)
      .setDepth(20);

    this.modeLabel = this.add
      .text(12, 12, "", {
        fontFamily: "Georgia, serif",
        fontSize: "11px",
        fontStyle: "600",
        color: "#f5efe0",
      })
      .setAlpha(0.8)
      .setDepth(12);

    this.comboLabel = this.add
      .text(GARDEN_W - 12, 12, "", {
        fontFamily: "Georgia, serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#ffd76a",
      })
      .setOrigin(1, 0)
      .setDepth(12)
      .setVisible(false);

    for (let i = 0; i < FLOAT_POOL; i++) {
      const t = this.add
        .text(0, 0, "", {
          fontFamily: "Georgia, serif",
          fontSize: "12px",
          fontStyle: "bold",
          color: "#f5d76e",
          stroke: "#14100c",
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(15)
        .setVisible(false);
      this.floatTexts.push(t);
    }

    // Free starter seed bag at center so the garden always has bait.
    this.piles = [
      {
        id: "p-start-seed",
        baitId: "seed",
        x: GARDEN_W * 0.5,
        y: GARDEN_H * 0.62,
        strength: 1,
        bounceT: 0,
      },
    ];
    this.critters = seedCritters(this.opts);

    this.updateChallengeBanner();
    this.syncHud();
    this.setTool("place");
    this.hud.setBaitSelected(this.selectedBait);
    if (this.tipsDone) {
      this.hud.setTipSkipVisible(false);
      this.setTool(this.tool);
    } else {
      this.hud.hintEl.textContent = TUTORIAL_TIPS[0];
      this.hud.setTipSkipVisible(true);
    }
    this.time.delayedCall(280, () => {
      this.spawnFloat(GARDEN_W * 0.5, GARDEN_H * 0.55, "Free seed bag", "#efe4c8", 0.95);
      this.burstParticles(GARDEN_W * 0.5, GARDEN_H * 0.62, 0xefe4c8, 8);
    });

    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (this.tool === "camera") {
        this.reticle = { x: p.x, y: p.y, on: true };
      }
    });

    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      unlockAudio();
      this.handleTap(p.x, p.y);
    });

    this.game.events.on("garden-tool", this.onToolEvent);
    this.game.events.on("garden-bait", this.onBaitEvent);
    this.game.events.on("garden-tips-skip", this.onTipsSkipEvent);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off("garden-tool", this.onToolEvent);
      this.game.events.off("garden-bait", this.onBaitEvent);
      this.game.events.off("garden-tips-skip", this.onTipsSkipEvent);
    });
  }

  override update(_time: number, delta: number): void {
    const dt = Math.min(0.05, delta / 1000);
    const now = performance.now();
    this.timeSec += dt;

    if (this.combo > 0 && this.lastGoodShotAt > 0 && now - this.lastGoodShotAt > COMBO_WINDOW_MS) {
      this.combo = 0;
      this.setComboHud();
    }

    if (!this.tipsDone) {
      this.tipTimer += dt;
      if (this.tipTimer >= 2.4) {
        this.tipTimer = 0;
        this.tipIndex += 1;
        if (this.tipIndex >= TUTORIAL_TIPS.length) {
          this.finishTips();
        } else {
          this.hud.hintEl.textContent = TUTORIAL_TIPS[this.tipIndex]!;
          this.hud.hintEl.classList.add("garden-hint--flash");
          window.setTimeout(() => this.hud.hintEl.classList.remove("garden-hint--flash"), 280);
        }
      }
    }

    this.fireflyTimer -= dt;
    if (this.fireflyTimer <= 0) {
      this.fireflyTimer = FIREFLY_SPAWN_S;
      if (this.fireflies.length < 2) this.spawnFirefly();
    }

    this.updateFireflies(dt);
    this.updatePileBounce(dt);
    this.updateScarePulses(dt);
    this.updateScent(dt);
    this.updateFloats(dt);
    this.updateCritters(dt);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.2);
    this.flashRect.setAlpha(this.flash);

    this.redrawWorld();
    this.redrawScent();
    this.redrawFx();
    this.syncPileLabels();
    this.redrawReticle();
    this.syncFloatTexts();
    this.modeLabel.setText(
      this.tool === "place"
        ? `PLACING ${this.selectedBait.toUpperCase()}`
        : this.tool === "camera"
          ? "CAMERA READY"
          : "PET MODE"
    );
    if (this.combo >= 2) {
      this.comboLabel.setVisible(true);
      this.comboLabel.setText(`COMBO x${this.combo}`);
    } else {
      this.comboLabel.setVisible(false);
    }
  }

  // ─── Tool / bait from DOM ───────────────────────────────────────────

  setTool(t: GardenTool): void {
    this.tool = t;
    this.hud.setToolActive(t);
    this.reticle.on = t === "camera";
    if (this.tipsDone) {
      this.hud.hintEl.textContent =
        t === "place"
          ? "Tap garden to drop bait (max 3). Double-tap empty ground to shoo."
          : t === "camera"
            ? "Aim the frame. Snap when the ring glows. Catch fireflies for film."
            : "Tap a nearby critter to pet. Happy ones pose for better shots.";
    }
  }

  /** Dismiss remaining tutorial tips for this browser session. */
  skipTips(): void {
    if (this.tipsDone) return;
    markTipsSkipped();
    this.finishTips();
    playSelect();
    this.spawnFloat(GARDEN_W * 0.5, GARDEN_H * 0.28, "Tips skipped", "#efe4c8", 0.9);
  }

  private finishTips(): void {
    this.tipsDone = true;
    this.tipIndex = TUTORIAL_TIPS.length;
    this.hud.setTipSkipVisible(false);
    this.setTool(this.tool);
  }

  selectBait(id: BaitType): void {
    if (!id) return;
    this.selectedBait = id;
    this.hud.setBaitSelected(id);
    void this.commitBait(id);
    this.opts.onBaitChanged?.(id);
    this.setTool("place");
    markMission("bait");
    this.spawnFloat(GARDEN_W * 0.5, GARDEN_H * 0.4, BAIT_OPTIONS[id]?.label.split(" (")[0] ?? id, "#efe4c8", 0.9);
    showToast(`${BAIT_OPTIONS[id]?.label ?? id} ready to place.`);
  }

  // ─── Input ──────────────────────────────────────────────────────────

  private handleTap(x: number, y: number): void {
    if (this.tool === "place") {
      const now = performance.now();
      const nearCritter = this.nearestCritter(x, y, 28);
      const doubleTap =
        !nearCritter &&
        now - this.lastEmptyTapAt < 380 &&
        Math.hypot(x - this.lastEmptyTapX, y - this.lastEmptyTapY) < 48;
      if (doubleTap) {
        this.scareAt(x, y);
        this.lastEmptyTapAt = 0;
      } else {
        this.placeBait(x, y);
        this.lastEmptyTapAt = now;
        this.lastEmptyTapX = x;
        this.lastEmptyTapY = y;
      }
    } else if (this.tool === "camera") {
      const ff = this.nearestFirefly(x, y, 28);
      if (ff) this.catchFirefly(ff);
      else this.snapPhoto(x, y);
    } else {
      const now = performance.now();
      const c = this.nearestCritter(x, y, 48);
      if (!c) {
        const doubleTap =
          now - this.lastEmptyTapAt < 380 &&
          Math.hypot(x - this.lastEmptyTapX, y - this.lastEmptyTapY) < 48;
        if (doubleTap) {
          this.scareAt(x, y);
          this.lastEmptyTapAt = 0;
        } else {
          this.lastEmptyTapAt = now;
          this.lastEmptyTapX = x;
          this.lastEmptyTapY = y;
          playSelect();
          this.spawnFloat(x, y, "Nobody here", "#c8b8a0", 0.85);
        }
      } else {
        this.petCritter(x, y);
      }
    }
  }

  private placeBait(x: number, y: number): void {
    const gy = Math.max(GARDEN_H * 0.38, Math.min(GARDEN_H * 0.9, y));
    const gx = Math.max(24, Math.min(GARDEN_W - 24, x));
    if (this.piles.length >= 3) this.piles.shift();
    this.piles.push({
      id: `p${Date.now()}`,
      baitId: this.selectedBait,
      x: gx,
      y: gy,
      strength: 1,
      bounceT: 0,
    });
    playRustle();
    playSuccess();
    this.hud.pilesEl.textContent = String(this.piles.length);
    this.spawnFloat(gx, gy - 18, "Bait set", "#efe4c8", 0.95);
    this.burstParticles(gx, gy, 0xefe4c8, 10);
    for (const c of this.critters) {
      const d = Math.hypot(c.x - gx, c.y - gy);
      if (d < 180) {
        c.targetX = gx + (Math.random() - 0.5) * 40;
        c.targetY = gy + (Math.random() - 0.5) * 30;
      }
    }
    void this.commitBait(this.selectedBait);
  }

  private scareAt(x: number, y: number): void {
    const gy = Math.max(GARDEN_H * 0.38, Math.min(GARDEN_H * 0.92, y));
    const gx = Math.max(20, Math.min(GARDEN_W - 20, x));
    this.scarePulses.push({ x: gx, y: gy, r: 8, maxR: 110, life: 0.55 });
    playRustle();
    this.spawnFloat(gx, gy - 14, "Shoo!", "#e8c48a", 1);
    this.cameras.main.shake(140, 0.008);
    this.burstParticles(gx, gy, 0xe8c48a, 16);
    for (const c of this.critters) {
      const d = Math.hypot(c.x - gx, c.y - gy);
      if (d < 130) {
        const ang = Math.atan2(c.y - gy, c.x - gx) + (Math.random() - 0.5) * 0.4;
        const force = 90 + (1 - d / 130) * 70;
        c.spook = 1;
        c.vx = Math.cos(ang) * force;
        c.vy = Math.sin(ang) * force;
        c.targetX = c.x + Math.cos(ang) * 80;
        c.targetY = Math.max(GARDEN_H * 0.4, Math.min(GARDEN_H - 30, c.y + Math.sin(ang) * 60));
        c.hungerBoost = 4.5;
      }
    }
  }

  private catchFirefly(ff: Firefly): void {
    const idx = this.fireflies.indexOf(ff);
    if (idx >= 0) this.fireflies.splice(idx, 1);
    const prev = this.photosLeft;
    this.photosLeft = Math.min(MAX_FILM, this.photosLeft + 1);
    this.hud.photosEl.textContent = String(this.photosLeft);
    playSparkle();
    playChime();
    this.flash = 0.25;
    this.burstParticles(ff.x, ff.y, 0xa8e6ff, 14);
    if (this.photosLeft > prev) {
      this.spawnFloat(ff.x, ff.y - 10, "+1 film", "#a8e6ff", 1.1);
      showToast(`Firefly jar! Film ${this.photosLeft}/${MAX_FILM}.`);
    } else {
      this.spawnFloat(ff.x, ff.y - 10, "Film full", "#a8e6ff", 0.95);
      showToast(`Jar is full of light. Film maxed at ${MAX_FILM}.`);
    }
  }

  private spawnFirefly(): void {
    this.fireflies.push({
      id: `ff${Date.now()}`,
      x: 40 + Math.random() * (GARDEN_W - 80),
      y: GARDEN_H * 0.28 + Math.random() * (GARDEN_H * 0.35),
      vx: (Math.random() - 0.5) * 28,
      vy: (Math.random() - 0.5) * 18,
      life: 9 + Math.random() * 4,
      maxLife: 12,
      pulse: Math.random() * Math.PI * 2,
    });
    this.spawnFloat(GARDEN_W * 0.5, GARDEN_H * 0.22, "Firefly!", "#c8f0ff", 0.9);
  }

  private isGoodShot(c: Critter): boolean {
    const speed = Math.hypot(c.vx, c.vy);
    return speed < 12 && c.photoReady > 0.4;
  }

  private snapPhoto(x: number, y: number): void {
    if (this.photosLeft <= 0) {
      showToast("Out of film. Catch a firefly or come back after dark.");
      playSelect();
      this.spawnFloat(x, y, "No film", "#e07070", 0.95);
      return;
    }
    const c = this.nearestCritter(x, y, 42);
    this.photoCameraJuice(Boolean(c));
    this.burstParticles(x, y, 0xffffff, 12);

    if (!c) {
      this.photosLeft -= 1;
      this.hud.photosEl.textContent = String(this.photosLeft);
      playSelect();
      this.combo = 0;
      this.setComboHud();
      this.spawnFloat(x, y - 8, "Miss", "#c8b8a0", 0.9);
      showToast("Empty frame. Wait for a pause…");
      return;
    }

    const speed = Math.hypot(c.vx, c.vy);
    const stillBonus = speed < 12 ? 1.4 : speed < 28 ? 1 : 0.55;
    const readyBonus = c.photoReady > 0.4 ? 1.3 : 1;
    const rare = creatureById(c.creatureId);
    const isRareTier = rare?.rarity === "rare" || rare?.rarity === "migratory";
    const rareMult = isRareTier ? 2.2 : rare?.rarity === "uncommon" ? 1.4 : 1;
    let pts = Math.round(40 * stillBonus * readyBonus * rareMult * (c.justUnlocked ? 1.5 : 1));

    const now = performance.now();
    const good = this.isGoodShot(c);
    if (good) {
      if (now - this.lastGoodShotAt <= COMBO_WINDOW_MS && this.lastGoodShotAt > 0) {
        this.combo = Math.min(9, this.combo + 1);
      } else {
        this.combo = 1;
      }
      this.lastGoodShotAt = now;
      if (this.combo >= 2) {
        const comboBonus = 40 * this.combo;
        pts += comboBonus;
        this.spawnFloat(c.x, c.y - 28, `+${comboBonus} COMBO`, "#ffd76a", 1.15 + this.combo * 0.05);
      }
    } else {
      this.combo = 0;
      this.lastGoodShotAt = 0;
    }
    this.setComboHud();

    this.score += pts;
    this.photosLeft -= 1;
    this.hud.photosEl.textContent = String(this.photosLeft);
    this.hud.scoreEl.textContent = String(this.score);
    this.hud.pulseScore();
    c.spook = 0.8;
    c.vx = (Math.random() - 0.5) * 80;
    c.vy = -40 - Math.random() * 30;
    c.photoReady = 0;
    playSparkle();
    playChime();
    this.heartBurst(c.x, c.y - 10, 0xf5d76e);

    // Reward layer: stars + mission marks + confetti on good/rare snaps
    {
      const stars = photoStars({
        rarity: rare?.rarity ?? "common",
        justUnlocked: c.justUnlocked,
      });
      markMission("photo");
      if (isRareTier) markMission("rares");
      this.spawnFloat(c.x, c.y - 40, starGlyphs(stars), "#ffd76a", 1.05);
      if (stars >= 2 || good) {
        this.burstParticles(c.x, c.y, 0xffd76a, 18 + stars * 6);
        this.burstParticles(c.x, c.y - 12, 0xefe4c8, 10);
      }
    }

    const name = rare?.name ?? "visitor";
    this.spawnFloat(
      c.x,
      c.y - 16,
      stillBonus > 1.2 ? `+${pts} still` : `+${pts}`,
      stillBonus > 1.2 ? "#f5d76e" : "#efe4c8",
      stillBonus > 1.2 ? 1.1 : 1
    );

    if (isRareTier && this.rarePhotos < CHALLENGE_GOAL) {
      this.rarePhotos += 1;
      saveChallengeProgress(this.rarePhotos);
      this.updateChallengeBanner();
      this.spawnFloat(c.x + 16, c.y - 40, `Rare ${this.rarePhotos}/${CHALLENGE_GOAL}`, "#c9a227", 1);
      if (this.rarePhotos >= CHALLENGE_GOAL) {
        this.spawnFloat(GARDEN_W * 0.5, GARDEN_H * 0.35, "Challenge complete!", "#f5d76e", 1.25);
        showToast("Tonight's challenge complete: 2 rares photographed.");
      }
    }

    showToast(
      stillBonus > 1.2
        ? `Perfect still of ${name}! +${pts}${this.combo >= 2 ? ` · x${this.combo}` : ""}`
        : `Got ${name}. +${pts}${stillBonus < 0.7 ? " (blurry)" : ""}`
    );
  }

  private petCritter(x: number, y: number): void {
    const c = this.nearestCritter(x, y, 48);
    if (!c) {
      playSelect();
      this.spawnFloat(x, y, "Nobody in reach", "#c8b8a0", 0.85);
      return;
    }
    c.photoReady = 1;
    c.spook = Math.max(0, c.spook - 0.5);
    c.vx *= 0.2;
    c.vy *= 0.2;
    playRustle();
    playSuccess();
    this.petHearts(c.x, c.y - 12, 0xa8d4a0);
    const name = creatureById(c.creatureId)?.name ?? "visitor";
    this.spawnFloat(c.x, c.y - 18, "Calm", "#a8d4a0", 1);
    showToast(`${name} settles. Ready for a photo.`);
  }

  private async commitBait(baitId: BaitType): Promise<void> {
    try {
      const res = await fetch("/api/bait", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baitId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => undefined)) as { reason?: string } | undefined;
        if (body?.reason === "BAIT_LOCKED_UNTIL_NEXT_ROLL_WINDOW") {
          return;
        }
        console.error("[garden] bait commit failed", res.status, body?.reason);
      }
    } catch (err) {
      console.error("[garden] bait commit error", err);
    }
  }

  // ─── Sim ────────────────────────────────────────────────────────────

  private updateFireflies(dt: number): void {
    const magnetOn = this.tool === "camera" && this.reticle.on;
    for (let i = this.fireflies.length - 1; i >= 0; i--) {
      const f = this.fireflies[i]!;
      f.life -= dt;
      f.pulse += dt * 4;
      // Mild camera reticle magnet: drift toward the frame, never snap.
      if (magnetOn) {
        const dx = this.reticle.x - f.x;
        const dy = this.reticle.y - f.y;
        const dist = Math.hypot(dx, dy) || 1;
        // Soft pull within ~160px; falls off with distance.
        const pull = Math.min(1, 160 / dist) * 22;
        f.vx += (dx / dist) * pull * dt;
        f.vy += (dy / dist) * pull * dt;
      }
      f.x += f.vx * dt + Math.sin(this.timeSec * 2.2 + f.pulse) * 8 * dt;
      f.y += f.vy * dt + Math.cos(this.timeSec * 1.7 + f.pulse) * 6 * dt;
      f.vx += (Math.random() - 0.5) * 20 * dt;
      f.vy += (Math.random() - 0.5) * 16 * dt;
      f.vx = Math.max(-40, Math.min(40, f.vx));
      f.vy = Math.max(-30, Math.min(30, f.vy));
      f.x = Math.max(16, Math.min(GARDEN_W - 16, f.x));
      f.y = Math.max(GARDEN_H * 0.2, Math.min(GARDEN_H * 0.75, f.y));
      if (f.life <= 0) this.fireflies.splice(i, 1);
    }
  }

  private updatePileBounce(dt: number): void {
    for (const p of this.piles) {
      if (p.bounceT < 1) p.bounceT = Math.min(1, p.bounceT + dt * 4.2);
    }
  }

  private updateScarePulses(dt: number): void {
    for (let i = this.scarePulses.length - 1; i >= 0; i--) {
      const p = this.scarePulses[i]!;
      p.life -= dt;
      p.r += (p.maxR - p.r) * Math.min(1, dt * 6);
      if (p.life <= 0) this.scarePulses.splice(i, 1);
    }
  }

  private updateScent(dt: number): void {
    this.scentSpawnAcc += dt;
    if (this.scentSpawnAcc >= 0.07) {
      this.scentSpawnAcc = 0;
      for (const pile of this.piles) {
        let best: Critter | null = null;
        let bestD = 200;
        for (const c of this.critters) {
          const def = creatureById(c.creatureId);
          const affinity = def?.baitAffinity.includes(pile.baitId) ? 1 : 0.55;
          const d = Math.hypot(c.x - pile.x, c.y - pile.y) / affinity;
          if (d < bestD && Math.hypot(c.x - pile.x, c.y - pile.y) > 20) {
            bestD = d;
            best = c;
          }
        }
        if (!best) continue;
        const t = 0.15 + Math.random() * 0.7;
        const sx = pile.x + (best.x - pile.x) * t + (Math.random() - 0.5) * 6;
        const sy = pile.y + (best.y - pile.y) * t + (Math.random() - 0.5) * 6;
        if (this.scentDots.length > 80) this.scentDots.shift();
        this.scentDots.push({
          x: sx,
          y: sy,
          age: 0,
          maxAge: 0.7 + Math.random() * 0.5,
          baitId: pile.baitId,
        });
      }
    }
    for (let i = this.scentDots.length - 1; i >= 0; i--) {
      const d = this.scentDots[i]!;
      d.age += dt;
      if (d.age >= d.maxAge) this.scentDots.splice(i, 1);
    }
  }

  private updateFloats(dt: number): void {
    for (const f of this.floats) {
      if (!f.active) continue;
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= 0.98;
      if (f.life <= 0) f.active = false;
    }
  }

  private updateCritters(dt: number): void {
    for (const c of this.critters) {
      if (c.enterT < 1) {
        c.enterT = Math.min(1, c.enterT + dt * 2.8);
      }
      c.spook = Math.max(0, c.spook - dt * 0.55);
      c.photoReady = Math.max(0, c.photoReady - dt * 0.15);
      c.hungerBoost = Math.max(0, c.hungerBoost - dt);

      const def = creatureById(c.creatureId);
      const arch = def?.archetype ?? "mammal";

      let bestPile: BaitPile | null = null;
      let bestScore = -Infinity;
      for (const p of this.piles) {
        const dist = Math.hypot(c.x - p.x, c.y - p.y);
        const affinity = def?.baitAffinity.includes(p.baitId) ? 2.2 : 1;
        const s = (affinity * p.strength * 200) / (40 + dist);
        if (s > bestScore) {
          bestScore = s;
          bestPile = p;
        }
      }
      if (bestPile && Math.random() < 0.02) {
        c.targetX = bestPile.x + (Math.random() - 0.5) * 36;
        c.targetY = bestPile.y + (Math.random() - 0.5) * 28;
      } else if (Math.random() < 0.008) {
        c.targetX = 40 + Math.random() * (GARDEN_W - 80);
        c.targetY = GARDEN_H * 0.4 + Math.random() * (GARDEN_H * 0.5);
      }

      if (c.spook > 0.2) {
        c.targetX = c.x + c.vx;
        c.targetY = c.y + c.vy;
      }

      const dx = c.targetX - c.x;
      const dy = c.targetY - c.y;
      const dist = Math.hypot(dx, dy) || 1;
      const baseSpeed = c.spook > 0.2 ? 110 : 28 + (def?.rarity === "rare" ? 8 : 0);
      c.vx = (dx / dist) * baseSpeed;
      c.vy = (dy / dist) * baseSpeed;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.x = Math.max(20, Math.min(GARDEN_W - 20, c.x));
      c.y = Math.max(GARDEN_H * 0.36, Math.min(GARDEN_H - 24, c.y));

      const moving = Math.hypot(c.vx, c.vy) > 8;
      if (arch === "mammal" || arch === "amphibian") {
        if (moving) {
          c.hopPhase += dt * (arch === "amphibian" ? 9 : 7);
          c.hopVel = Math.abs(Math.sin(c.hopPhase)) * (arch === "amphibian" ? 7 : 5);
        } else {
          c.hopPhase *= 0.9;
          c.hopVel *= 0.85;
        }
      } else if (arch === "moth" || arch === "bird" || arch === "insect") {
        c.hopPhase += dt * (arch === "bird" ? 5.5 : arch === "moth" ? 7 : 8);
        c.hopVel = arch === "bird" ? 5.5 : arch === "moth" ? 4.2 : 3.2;
      }

      const readyRate = 0.35 * (c.hungerBoost > 0 ? 2.2 : 1);
      if (
        bestPile &&
        Math.hypot(c.x - bestPile.x, c.y - bestPile.y) < 28 &&
        Math.hypot(c.vx, c.vy) < 18
      ) {
        c.photoReady = Math.min(1, c.photoReady + dt * readyRate);
      }
    }
    this.hud.crittersEl.textContent = String(this.critters.length);
  }

  private motionOffsetY(c: Critter): number {
    const def = creatureById(c.creatureId);
    const arch = def?.archetype ?? "mammal";
    if (arch === "mammal" || arch === "amphibian") return -c.hopVel;
    if (arch === "moth" || arch === "bird" || arch === "insect") {
      return Math.sin(c.hopPhase) * (c.hopVel || 4);
    }
    return Math.sin(this.timeSec * 3.5 + c.x) * 2;
  }

  // ─── Draw ───────────────────────────────────────────────────────────

  private bakeParticleTextures(): void {
    if (!this.textures.exists("garden-spark")) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(4, 4, 4);
      g.generateTexture("garden-spark", 8, 8);
      g.destroy();
    }
    if (!this.textures.exists("garden-heart")) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(3, 3, 2.5);
      g.fillCircle(7, 3, 2.5);
      g.fillTriangle(0.5, 4, 9.5, 4, 5, 10);
      g.generateTexture("garden-heart", 10, 11);
      g.destroy();
    }
  }

  private drawStaticBackground(): void {
    this.bgG = this.add.graphics().setDepth(0);
    const g = this.bgG;
    // Sky gradient via stacked rects
    for (let i = 0; i < 20; i++) {
      const t = i / 19;
      const r = Math.round(0x1a + (0x3d - 0x1a) * Math.min(1, t * 1.4));
      const gr = Math.round(0x24 + (0x4a - 0x24) * t);
      const b = Math.round(0x30 + (0x24 - 0x30) * t);
      const color = (r << 16) | (gr << 8) | b;
      g.fillStyle(color, 1);
      g.fillRect(0, (GARDEN_H / 20) * i, GARDEN_W, GARDEN_H / 20 + 1);
    }

    // Moon
    g.fillStyle(0xf5efe0, 0.35);
    g.fillCircle(GARDEN_W * 0.82, GARDEN_H * 0.12, 22);
    g.fillStyle(0xf5efe0, 0.12);
    g.fillCircle(GARDEN_W * 0.82, GARDEN_H * 0.12, 36);

    // Ground band
    g.fillStyle(0x4a5c38, 1);
    g.beginPath();
    g.moveTo(0, GARDEN_H * 0.42);
    g.lineTo(GARDEN_W * 0.3, GARDEN_H * 0.38);
    g.lineTo(GARDEN_W * 0.5, GARDEN_H * 0.44);
    g.lineTo(GARDEN_W * 0.75, GARDEN_H * 0.48);
    g.lineTo(GARDEN_W, GARDEN_H * 0.4);
    g.lineTo(GARDEN_W, GARDEN_H);
    g.lineTo(0, GARDEN_H);
    g.closePath();
    g.fillPath();

    // Path
    g.lineStyle(14, 0xc8b48c, 0.35);
    g.beginPath();
    g.moveTo(GARDEN_W * 0.5, GARDEN_H);
    g.lineTo(GARDEN_W * 0.45, GARDEN_H * 0.7);
    g.lineTo(GARDEN_W * 0.5, GARDEN_H * 0.55);
    g.strokePath();

    // Bushes / trees / rocks
    this.drawBush(g, 48, GARDEN_H * 0.72, 28);
    this.drawBush(g, GARDEN_W - 52, GARDEN_H * 0.68, 32);
    this.drawTree(g, 70, GARDEN_H * 0.5);
    this.drawTree(g, GARDEN_W - 80, GARDEN_H * 0.48);
    this.drawRock(g, GARDEN_W * 0.28, GARDEN_H * 0.78);
    this.drawRock(g, GARDEN_W * 0.72, GARDEN_H * 0.82);
  }

  private drawBush(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number): void {
    g.fillStyle(0x3a4f2e, 1);
    g.fillEllipse(x, y, r * 2, r * 1.3);
    g.fillStyle(0x4d6a3a, 1);
    g.fillEllipse(x - r * 0.3, y - r * 0.15, r * 1.1, r * 0.8);
  }

  private drawTree(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    g.fillStyle(0x5a4030, 1);
    g.fillRect(x - 4, y, 8, 36);
    g.fillStyle(0x2f4a28, 1);
    g.fillCircle(x, y, 22);
    g.fillStyle(0x3d6234, 1);
    g.fillCircle(x - 10, y + 4, 14);
    g.fillCircle(x + 10, y + 2, 13);
  }

  private drawRock(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    g.fillStyle(0x6a6a62, 1);
    g.fillEllipse(x, y, 36, 20);
    g.fillStyle(0x8a8a80, 1);
    g.fillEllipse(x - 4, y - 3, 16, 8);
  }

  private redrawWorld(): void {
    const g = this.worldG;
    g.clear();

    // Bait piles (scale bounce on place via easeOutBack)
    for (const p of this.piles) {
      const s = enterScale(p.bounceT);
      if (s < 0.02) continue;
      const r = 14 * s;
      g.fillStyle(0x000000, 0.2 * Math.min(1, s));
      g.fillEllipse(p.x, p.y + 6 * s, 32 * s, 12 * s);
      g.fillStyle(0xefe4c8, 1);
      g.fillCircle(p.x, p.y, r);
      g.lineStyle(1.5, 0x2b2233, 1);
      g.strokeCircle(p.x, p.y, r);
      g.lineStyle(1, 0xc8b464, 0.25 * Math.min(1, s));
      g.strokeCircle(p.x, p.y, (28 + Math.sin(this.timeSec * 2.5) * 3) * s);
    }

    // Critters depth-sorted
    const sorted = [...this.critters].sort((a, b) => a.y - b.y);
    for (const c of sorted) {
      this.drawCritter(g, c);
    }

    // Bait emoji labels (Text would be better but keep simple with circle marks)
    // Emoji via Text objects would thrash; use small colored pip + letter instead
  }

  private drawCritter(g: Phaser.GameObjects.Graphics, c: Critter): void {
    const def = creatureById(c.creatureId);
    const bob = this.motionOffsetY(c);
    const col = rarityColor(c.creatureId);
    const arch = def?.archetype ?? "mammal";
    const s = c.scale * enterScale(c.enterT);
    if (s < 0.02) return;

    // shadow
    const shadowScale = 1 - Math.min(0.35, Math.abs(bob) * 0.03);
    g.fillStyle(0x000000, 0.22);
    g.fillEllipse(c.x, c.y + 14, 24 * s * shadowScale, 8 * s * shadowScale);

    // body
    if (arch === "moth" || arch === "bird" || arch === "insect") {
      const wing = 1 + Math.sin(c.hopPhase * 2) * 0.18;
      g.fillStyle(col, 1);
      g.fillEllipse(c.x, c.y + bob, 22 * s * wing, 18 * s);
      g.lineStyle(1.6, 0x2b2233, 1);
      g.strokeEllipse(c.x, c.y + bob, 22 * s * wing, 18 * s);
    } else {
      g.fillStyle(col, 1);
      g.fillEllipse(c.x, c.y + bob, 22 * s, 18 * s);
      g.lineStyle(1.6, 0x2b2233, 1);
      g.strokeEllipse(c.x, c.y + bob, 22 * s, 18 * s);
    }

    // head
    g.fillStyle(col, 1);
    g.fillCircle(c.x + 8 * s, c.y - 4 * s + bob, 6 * s);
    g.lineStyle(1.6, 0x2b2233, 1);
    g.strokeCircle(c.x + 8 * s, c.y - 4 * s + bob, 6 * s);
    g.fillStyle(0x1a1010, 1);
    g.fillCircle(c.x + 10 * s, c.y - 5 * s + bob, 1.4 * s);

    if (c.photoReady > 0.35 && c.enterT > 0.7) {
      g.lineStyle(2, 0xf5d76e, 0.4 + c.photoReady * 0.5);
      g.strokeCircle(c.x, c.y + bob, 18 * s + c.photoReady * 4);
    }
    if (c.hungerBoost > 0 && c.enterT > 0.7) {
      g.lineStyle(1.2, 0xe8a064, 0.25 + 0.2 * Math.sin(this.timeSec * 8));
      g.strokeCircle(c.x, c.y + bob, 22 * s);
    }
    if (c.justUnlocked && c.enterT > 0.85) {
      // NEW badge as tiny bar
      g.fillStyle(0xe0703a, 1);
      g.fillRoundedRect(c.x - 12 * s, c.y - 24 * s + bob, 24 * s, 10 * s, 3);
    }
  }

  private redrawScent(): void {
    const g = this.scentG;
    g.clear();
    for (const d of this.scentDots) {
      const t = 1 - d.age / d.maxAge;
      const alpha = 0.15 + t * 0.45;
      const r = 1.2 + t * 1.6;
      g.fillStyle(0xdcc878, alpha);
      g.fillEllipse(d.x, d.y, r * 2, r * 1.1);
    }
    for (const pile of this.piles) {
      let best: Critter | null = null;
      let bestD = 160;
      for (const c of this.critters) {
        const dist = Math.hypot(c.x - pile.x, c.y - pile.y);
        if (dist < bestD && dist > 24) {
          bestD = dist;
          best = c;
        }
      }
      if (!best) continue;
      const def = creatureById(best.creatureId);
      const affinity = def?.baitAffinity.includes(pile.baitId);
      g.lineStyle(1.4, affinity ? 0xd2be64 : 0xb4aa8c, affinity ? 0.35 : 0.18);
      // dashed look via segments
      const steps = 10;
      const dashPhase = (this.timeSec * 28) % 9;
      for (let i = 0; i < steps; i++) {
        if ((i + Math.floor(dashPhase / 3)) % 2 === 0) continue;
        const t0 = i / steps;
        const t1 = (i + 0.45) / steps;
        const x0 = pile.x + (best.x - pile.x) * t0;
        const y0 = pile.y + (best.y - pile.y) * t0 - Math.sin(t0 * Math.PI) * 12;
        const x1 = pile.x + (best.x - pile.x) * t1;
        const y1 = pile.y + (best.y - pile.y) * t1 - Math.sin(t1 * Math.PI) * 12;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.strokePath();
      }
    }
  }

  private redrawFx(): void {
    const g = this.fxG;
    g.clear();

    // Scare pulses
    for (const p of this.scarePulses) {
      const a = Math.max(0, p.life / 0.55);
      g.lineStyle(2, 0xe8c48a, 0.55 * a);
      g.strokeCircle(p.x, p.y, p.r);
      g.lineStyle(1.5, 0xf5efe0, 0.25 * a);
      g.strokeCircle(p.x, p.y, p.r * 0.55);
    }

    // Fireflies
    for (const f of this.fireflies) {
      const glow = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(f.pulse * 3));
      const lifeFade = Math.min(1, f.life / 1.2);
      const a = glow * lifeFade;
      g.fillStyle(0xc8ffb4, 0.35 * a);
      g.fillCircle(f.x, f.y, 14);
      g.fillStyle(0xa0e678, 0.25 * a);
      g.fillCircle(f.x, f.y, 8);
      g.fillStyle(0xe6ffc8, 0.85 * a);
      g.fillCircle(f.x, f.y, 2.4);
    }

  }

  private syncPileLabels(): void {
    while (this.pileLabels.length < this.piles.length) {
      const t = this.add
        .text(0, 0, "", {
          fontFamily: "serif",
          fontSize: "16px",
        })
        .setOrigin(0.5)
        .setDepth(4);
      this.pileLabels.push(t);
    }
    for (let i = 0; i < this.pileLabels.length; i++) {
      const label = this.pileLabels[i]!;
      const pile = this.piles[i];
      if (!pile) {
        label.setVisible(false);
        continue;
      }
      label.setVisible(true);
      label.setText(BAIT_EMOJI[pile.baitId]);
      label.setPosition(pile.x, pile.y + 1);
      const s = enterScale(pile.bounceT);
      label.setScale(s);
      label.setAlpha(Math.min(1, s));
    }
  }

  private redrawReticle(): void {
    const g = this.reticleG;
    g.clear();
    if (!(this.tool === "camera" && this.reticle.on)) return;
    const { x, y } = this.reticle;
    const s = 36;
    g.lineStyle(2, 0xf5efe0, 0.85);
    g.strokeRect(x - s, y - s * 0.75, s * 2, s * 1.5);
    g.beginPath();
    g.moveTo(x - 8, y);
    g.lineTo(x + 8, y);
    g.moveTo(x, y - 8);
    g.lineTo(x, y + 8);
    g.strokePath();
    const nearFf = this.nearestFirefly(x, y, 30);
    if (nearFf) {
      g.lineStyle(2, 0xa0e6ff, 0.9);
      g.strokeCircle(nearFf.x, nearFf.y, 14);
    }
  }

  // ─── Juice ──────────────────────────────────────────────────────────

  /** Mild zoom punch + white flash on shutter. Stronger hit when a critter is framed. */
  private photoCameraJuice(hit: boolean): void {
    this.flash = hit ? 0.82 : 0.55;
    this.cameras.main.shake(hit ? 110 : 80, hit ? 0.007 : 0.004);
    const cam = this.cameras.main;
    const peak = hit ? 1.1 : 1.05;
    this.tweens.killTweensOf(cam);
    cam.setZoom(1);
    this.tweens.add({
      targets: cam,
      zoom: peak,
      duration: 70,
      yoyo: true,
      ease: "Cubic.easeOut",
      onComplete: () => {
        cam.setZoom(1);
      },
    });
  }

  private burstParticles(x: number, y: number, tint: number, qty: number): void {
    const burst = this.add.particles(x, y, "garden-spark", {
      speed: { min: 40, max: 140 },
      lifespan: 450,
      quantity: qty,
      scale: { start: 1.1, end: 0 },
      tint: [tint, 0xffffff],
      emitting: false,
    });
    burst.setDepth(18);
    burst.explode(qty);
    this.time.delayedCall(600, () => burst.destroy());
  }

  private heartBurst(x: number, y: number, tint: number): void {
    const hearts = this.add.particles(x, y, "garden-heart", {
      speed: { min: 20, max: 70 },
      angle: { min: 220, max: 320 },
      lifespan: 700,
      quantity: 6,
      scale: { start: 1.2, end: 0.2 },
      gravityY: -40,
      tint: [tint, 0xffb0c8],
      emitting: false,
    });
    hearts.setDepth(18);
    hearts.explode(6);
    this.time.delayedCall(900, () => hearts.destroy());
  }

  /** 2–3 hearts rise in a staggered stack on pet (cleaner than a particle fan). */
  private petHearts(x: number, y: number, tint: number): void {
    const count = 2 + Math.floor(Math.random() * 2); // 2 or 3
    for (let i = 0; i < count; i++) {
      const delay = i * 95;
      const ox = (i - (count - 1) / 2) * 11;
      this.time.delayedCall(delay, () => {
        if (!this.sys.isActive()) return;
        const heart = this.add.image(x + ox, y + 2, "garden-heart");
        heart.setTint(i % 2 === 0 ? tint : 0xffb0c8);
        heart.setDepth(18);
        heart.setScale(0.85 + i * 0.12);
        heart.setAlpha(0.98);
        this.tweens.add({
          targets: heart,
          y: y - 34 - i * 10,
          x: x + ox + (Math.random() - 0.5) * 6,
          alpha: 0,
          scale: 0.35,
          duration: 680 + i * 70,
          ease: "Cubic.easeOut",
          onComplete: () => {
            heart.destroy();
          },
        });
      });
    }
  }

  /** Soft ambient firefly motes drifting in the night sky (behind world). */
  private spawnAmbientFireflies(): void {
    if (!this.textures.exists("garden-spark")) return;
    this.ambientFf = this.add.particles(0, 0, "garden-spark", {
      x: { min: 8, max: GARDEN_W - 8 },
      y: { min: 6, max: GARDEN_H * 0.36 },
      speedX: { min: -10, max: 10 },
      speedY: { min: -6, max: 6 },
      lifespan: { min: 2800, max: 5200 },
      quantity: 1,
      frequency: 380,
      maxParticles: 18,
      scale: { start: 0.45, end: 0 },
      alpha: { start: 0.4, end: 0 },
      tint: [0xc8ffb4, 0xa0e6ff, 0xe6ffc8, 0xb4d4ff],
      blendMode: "ADD",
    });
    this.ambientFf.setDepth(1);
  }

  private spawnFloat(x: number, y: number, text: string, color = "#f5d76e", scale = 1): void {
    let slot = this.floats.find((f) => !f.active);
    if (!slot) {
      slot = this.floats.reduce((a, b) => (a.life < b.life ? a : b));
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vy = -32 - Math.random() * 12;
    slot.life = 1.15 + scale * 0.15;
    slot.maxLife = slot.life;
    slot.text = text;
    slot.color = color;
    slot.scale = scale;
  }

  private syncFloatTexts(): void {
    for (let i = 0; i < FLOAT_POOL; i++) {
      const f = this.floats[i]!;
      const t = this.floatTexts[i]!;
      if (!f.active) {
        t.setVisible(false);
        continue;
      }
      const alpha = Math.min(1, (f.life / f.maxLife) * 1.4);
      t.setVisible(true);
      t.setText(f.text);
      t.setPosition(f.x, f.y);
      t.setColor(f.color);
      t.setFontSize(`${Math.round(12 * f.scale)}px`);
      t.setAlpha(alpha);
    }
  }

  // ─── HUD helpers ────────────────────────────────────────────────────

  private syncHud(): void {
    this.hud.photosEl.textContent = String(this.photosLeft);
    this.hud.scoreEl.textContent = String(this.score);
    this.hud.pilesEl.textContent = String(this.piles.length);
    this.hud.crittersEl.textContent = String(this.critters.length);
    this.setComboHud();
  }

  private setComboHud(): void {
    if (this.combo >= 2) {
      this.hud.comboWrap.hidden = false;
      this.hud.comboEl.textContent = `x${this.combo}`;
    } else {
      this.hud.comboWrap.hidden = true;
    }
  }

  private updateChallengeBanner(): void {
    this.hud.challengeProgEl.textContent = `${this.rarePhotos}/${CHALLENGE_GOAL}`;
    this.hud.challengeBanner.classList.toggle(
      "garden-challenge--done",
      this.rarePhotos >= CHALLENGE_GOAL
    );
  }

  private nearestCritter(x: number, y: number, maxDist: number): Critter | null {
    let best: Critter | null = null;
    let bestD = maxDist;
    for (const c of this.critters) {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  private nearestFirefly(x: number, y: number, maxDist: number): Firefly | null {
    let best: Firefly | null = null;
    let bestD = maxDist;
    for (const f of this.fireflies) {
      const d = Math.hypot(f.x - x, f.y - y);
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }
}

function seedCritters(opts: GardenPlayOpts): Critter[] {
  const ids = new Set<string>();
  for (const v of opts.pending) ids.add(v.creatureId);
  for (const e of opts.collection.slice(0, 8)) ids.add(e.creatureId);
  if (ids.size < 3) {
    for (const c of ROSTER) {
      if (c.rarity === "common" && !c.isOneOfOne) {
        ids.add(c.id);
        if (ids.size >= 4) break;
      }
    }
  }
  const hasRare = [...ids].some((id) => {
    const r = creatureById(id)?.rarity;
    return r === "rare" || r === "migratory";
  });
  if (!hasRare) {
    const rare = ROSTER.find((c) => c.rarity === "rare" || c.rarity === "migratory");
    if (rare) ids.add(rare.id);
  }
  const pendingSet = new Set(opts.pending.map((p) => p.creatureId));
  const list = [...ids];
  return list.map((creatureId, i) => {
    const def = creatureById(creatureId);
    return {
      id: `c${i}`,
      creatureId,
      x: 40 + ((i * 67) % (GARDEN_W - 80)),
      y: GARDEN_H * 0.5 + ((i * 37) % (GARDEN_H * 0.35)),
      vx: 0,
      vy: 0,
      targetX: 40 + Math.random() * (GARDEN_W - 80),
      targetY: GARDEN_H * 0.45 + Math.random() * (GARDEN_H * 0.4),
      scale: def?.rarity === "migratory" ? 1.25 : def?.rarity === "rare" ? 1.1 : 1,
      // Stagger enter bounce so they don't all pop at once.
      enterT: -0.08 * i,
      spook: 0,
      photoReady: 0,
      justUnlocked: pendingSet.has(creatureId),
      hungerBoost: 0,
      hopPhase: Math.random() * Math.PI * 2,
      hopVel: 0,
    };
  });
}
