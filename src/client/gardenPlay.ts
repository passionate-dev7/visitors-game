/**
 * VISITORS garden playground — real agency, not a bait menu.
 *
 * You tend a live 2D garden: drop bait piles on the ground, watch critters
 * wander toward them, frame shots with a polaroid camera, pet nearby visitors.
 * Combos, scent trails, fireflies, and scare pulses make the first 10s feel
 * like a real game. Server still owns overnight rolls; this is what you DO
 * when you open the post.
 */

import type { BaitType, CollectionEntry, VisitEvent } from "../shared/types";
import { BAIT_OPTIONS, ROSTER } from "../shared/constants";
import { creatureById, creatureSvg, rarityLabel } from "./creatures";
import { playChime, playRustle, playSelect, playSuccess, playSparkle, unlockAudio } from "./audio";
import { showToast } from "@devvit/web/client";

export type GardenPlayOpts = {
  collection: CollectionEntry[];
  pending: VisitEvent[];
  streak: number;
  currentBaitId: BaitType;
  onBaitChanged?: (baitId: BaitType) => void;
};

type Tool = "place" | "camera" | "pet";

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
  spook: number;
  photoReady: number;
  justUnlocked: boolean;
  /** After scare pulse, photoReady builds faster for a short window. */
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

const W = 360;
const H = 420;
const MAX_FILM = 8;
const COMBO_WINDOW_MS = 4000;
const FIREFLY_SPAWN_S = 12;
const FLOAT_POOL = 16;
const TUTORIAL_TIPS = [
  "1. Drop bait",
  "2. Pet to calm",
  "3. Snap when glowing",
] as const;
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

export function mountGardenPlay(host: HTMLElement, opts: GardenPlayOpts): () => void {
  unlockAudio();

  let tool: Tool = "place";
  let selectedBait: BaitType = opts.currentBaitId || "seed";
  let photosLeft = 5;
  let score = 0;
  let running = true;
  let lastTs = performance.now();
  let flash = 0;
  let reticle = { x: W / 2, y: H / 2, on: false };
  let time = 0;

  // Combo photo system
  let combo = 0;
  let lastGoodShotAt = 0;

  // Firefly jar
  let fireflyTimer = FIREFLY_SPAWN_S * 0.4;
  const fireflies: Firefly[] = [];

  // Scare pulse + double-tap
  let lastEmptyTapAt = 0;
  let lastEmptyTapX = 0;
  let lastEmptyTapY = 0;
  const scarePulses: ScarePulse[] = [];

  // Tutorial tips (cycle once)
  let tipIndex = 0;
  let tipTimer = 0;
  let tipsDone = false;

  // Daily challenge
  let rarePhotos = loadChallengeProgress();

  // Scent trail dots
  const scentDots: ScentDot[] = [];
  let scentSpawnAcc = 0;

  // Floating text object pool
  const floats: FloatText[] = Array.from({ length: FLOAT_POOL }, () => ({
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

  const piles: BaitPile[] = [
    { id: "p0", baitId: selectedBait, x: W * 0.5, y: H * 0.62, strength: 1 },
  ];

  const critters = seedCritters(opts);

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
      <canvas class="garden-canvas" width="${W}" height="${H}" aria-label="Your garden playground"></canvas>
      <div class="garden-hint" data-tip>${TUTORIAL_TIPS[0]}</div>
    </div>
    <div class="garden-status">
      <span class="gstat photos">📷 <b data-photos>5</b></span>
      <span class="gstat score">★ <b data-score>0</b></span>
      <span class="gstat combo" data-combo-wrap hidden>COMBO <b data-combo>x1</b></span>
      <span class="gstat piles">Piles <b data-piles>1</b>/3</span>
      <span class="gstat critters">Out <b data-critters>${critters.length}</b></span>
    </div>
  `;
  host.appendChild(hud);

  const canvas = hud.querySelector<HTMLCanvasElement>(".garden-canvas")!;
  const ctx = canvas.getContext("2d")!;
  const photosEl = hud.querySelector<HTMLElement>("[data-photos]")!;
  const scoreEl = hud.querySelector<HTMLElement>("[data-score]")!;
  const pilesEl = hud.querySelector<HTMLElement>("[data-piles]")!;
  const crittersEl = hud.querySelector<HTMLElement>("[data-critters]")!;
  const hintEl = hud.querySelector<HTMLElement>("[data-tip]")!;
  const comboWrap = hud.querySelector<HTMLElement>("[data-combo-wrap]")!;
  const comboEl = hud.querySelector<HTMLElement>("[data-combo]")!;
  const challengeProgEl = hud.querySelector<HTMLElement>("[data-challenge-prog]")!;
  const challengeBanner = hud.querySelector<HTMLElement>("[data-challenge]")!;

  // DPR scaling for crisp canvas
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = "100%";
  canvas.style.maxWidth = `${W}px`;
  canvas.style.height = "auto";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  function spawnFloat(x: number, y: number, text: string, color = "#f5d76e", scale = 1): void {
    let slot = floats.find((f) => !f.active);
    if (!slot) {
      // Steal oldest
      slot = floats.reduce((a, b) => (a.life < b.life ? a : b));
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

  function updateChallengeBanner(): void {
    challengeProgEl.textContent = `${rarePhotos}/${CHALLENGE_GOAL}`;
    challengeBanner.classList.toggle("garden-challenge--done", rarePhotos >= CHALLENGE_GOAL);
  }

  function setComboHud(): void {
    if (combo >= 2) {
      comboWrap.hidden = false;
      comboEl.textContent = `x${combo}`;
    } else {
      comboWrap.hidden = true;
    }
  }

  function setTool(t: Tool) {
    tool = t;
    hud.querySelectorAll(".gtool").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-tool") === t);
    });
    if (tipsDone) {
      hintEl.textContent =
        t === "place"
          ? "Tap garden to drop bait (max 3). Double-tap empty ground to shoo."
          : t === "camera"
            ? "Aim the frame. Snap when the ring glows. Catch fireflies for film."
            : "Tap a nearby critter to pet. Happy ones pose for better shots.";
    }
  }

  hud.querySelectorAll<HTMLButtonElement>(".gtool").forEach((btn) => {
    btn.addEventListener("click", () => {
      unlockAudio();
      playSelect();
      setTool((btn.getAttribute("data-tool") as Tool) || "place");
    });
  });

  hud.querySelectorAll<HTMLButtonElement>(".gbait").forEach((btn) => {
    btn.addEventListener("click", () => {
      unlockAudio();
      playSelect();
      const id = btn.getAttribute("data-bait") as BaitType;
      if (!id) return;
      selectedBait = id;
      hud.querySelectorAll(".gbait").forEach((b) => {
        b.classList.toggle("selected", b.getAttribute("data-bait") === id);
      });
      void commitBait(id);
      opts.onBaitChanged?.(id);
      setTool("place");
      spawnFloat(W * 0.5, H * 0.4, BAIT_OPTIONS[id]?.label.split(" (")[0] ?? id, "#efe4c8", 0.9);
      showToast(`${BAIT_OPTIONS[id]?.label ?? id} ready to place.`);
    });
  });

  function canvasPoint(ev: PointerEvent): { x: number; y: number } {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - r.left) / r.width) * W,
      y: ((ev.clientY - r.top) / r.height) * H,
    };
  }

  function nearestCritter(x: number, y: number, maxDist: number): Critter | null {
    let best: Critter | null = null;
    let bestD = maxDist;
    for (const c of critters) {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  function nearestFirefly(x: number, y: number, maxDist: number): Firefly | null {
    let best: Firefly | null = null;
    let bestD = maxDist;
    for (const f of fireflies) {
      const d = Math.hypot(f.x - x, f.y - y);
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }

  canvas.addEventListener("pointermove", (ev) => {
    const p = canvasPoint(ev);
    reticle = { x: p.x, y: p.y, on: tool === "camera" };
  });

  canvas.addEventListener("pointerdown", (ev) => {
    unlockAudio();
    const p = canvasPoint(ev);
    if (tool === "place") {
      // Double-tap empty ground → scare pulse (if not near a pile placement intent)
      const now = performance.now();
      const nearCritter = nearestCritter(p.x, p.y, 28);
      const doubleTap =
        !nearCritter &&
        now - lastEmptyTapAt < 380 &&
        Math.hypot(p.x - lastEmptyTapX, p.y - lastEmptyTapY) < 48;
      if (doubleTap) {
        scareAt(p.x, p.y);
        lastEmptyTapAt = 0;
      } else {
        placeBait(p.x, p.y);
        lastEmptyTapAt = now;
        lastEmptyTapX = p.x;
        lastEmptyTapY = p.y;
      }
    } else if (tool === "camera") {
      // Prefer firefly catch when aiming near one
      const ff = nearestFirefly(p.x, p.y, 28);
      if (ff) {
        catchFirefly(ff);
      } else {
        snapPhoto(p.x, p.y);
      }
    } else {
      // Pet: double-tap empty ground also scares; single tap pets
      const now = performance.now();
      const c = nearestCritter(p.x, p.y, 48);
      if (!c) {
        const doubleTap =
          now - lastEmptyTapAt < 380 &&
          Math.hypot(p.x - lastEmptyTapX, p.y - lastEmptyTapY) < 48;
        if (doubleTap) {
          scareAt(p.x, p.y);
          lastEmptyTapAt = 0;
        } else {
          lastEmptyTapAt = now;
          lastEmptyTapX = p.x;
          lastEmptyTapY = p.y;
          playSelect();
          spawnFloat(p.x, p.y, "Nobody here", "#c8b8a0", 0.85);
        }
      } else {
        petCritter(p.x, p.y);
      }
    }
  });

  function placeBait(x: number, y: number) {
    const gy = Math.max(H * 0.38, Math.min(H * 0.9, y));
    const gx = Math.max(24, Math.min(W - 24, x));
    if (piles.length >= 3) {
      piles.shift();
    }
    piles.push({
      id: `p${Date.now()}`,
      baitId: selectedBait,
      x: gx,
      y: gy,
      strength: 1,
    });
    playRustle();
    playSuccess();
    pilesEl.textContent = String(piles.length);
    spawnFloat(gx, gy - 18, "Bait set", "#efe4c8", 0.95);
    for (const c of critters) {
      const d = Math.hypot(c.x - gx, c.y - gy);
      if (d < 180) {
        c.targetX = gx + (Math.random() - 0.5) * 40;
        c.targetY = gy + (Math.random() - 0.5) * 30;
      }
    }
    void commitBait(selectedBait);
  }

  function scareAt(x: number, y: number) {
    const gy = Math.max(H * 0.38, Math.min(H * 0.92, y));
    const gx = Math.max(20, Math.min(W - 20, x));
    scarePulses.push({ x: gx, y: gy, r: 8, maxR: 110, life: 0.55 });
    playRustle();
    spawnFloat(gx, gy - 14, "Shoo!", "#e8c48a", 1);
    for (const c of critters) {
      const d = Math.hypot(c.x - gx, c.y - gy);
      if (d < 130) {
        const ang = Math.atan2(c.y - gy, c.x - gx) + (Math.random() - 0.5) * 0.4;
        const force = 90 + (1 - d / 130) * 70;
        c.spook = 1;
        c.vx = Math.cos(ang) * force;
        c.vy = Math.sin(ang) * force;
        c.targetX = c.x + Math.cos(ang) * 80;
        c.targetY = Math.max(H * 0.4, Math.min(H - 30, c.y + Math.sin(ang) * 60));
        // Return hungrier: photoReady builds faster after
        c.hungerBoost = 4.5;
      }
    }
  }

  function catchFirefly(ff: Firefly) {
    const idx = fireflies.indexOf(ff);
    if (idx >= 0) fireflies.splice(idx, 1);
    const prev = photosLeft;
    photosLeft = Math.min(MAX_FILM, photosLeft + 1);
    photosEl.textContent = String(photosLeft);
    playSparkle();
    playChime();
    flash = 0.25;
    if (photosLeft > prev) {
      spawnFloat(ff.x, ff.y - 10, "+1 film", "#a8e6ff", 1.1);
      showToast(`Firefly jar! Film ${photosLeft}/${MAX_FILM}.`);
    } else {
      spawnFloat(ff.x, ff.y - 10, "Film full", "#a8e6ff", 0.95);
      showToast(`Jar is full of light. Film maxed at ${MAX_FILM}.`);
    }
  }

  function spawnFirefly(): void {
    fireflies.push({
      id: `ff${Date.now()}`,
      x: 40 + Math.random() * (W - 80),
      y: H * 0.28 + Math.random() * (H * 0.35),
      vx: (Math.random() - 0.5) * 28,
      vy: (Math.random() - 0.5) * 18,
      life: 9 + Math.random() * 4,
      maxLife: 12,
      pulse: Math.random() * Math.PI * 2,
    });
    spawnFloat(W * 0.5, H * 0.22, "Firefly!", "#c8f0ff", 0.9);
  }

  function isGoodShot(c: Critter): boolean {
    const speed = Math.hypot(c.vx, c.vy);
    return speed < 12 && c.photoReady > 0.4;
  }

  function snapPhoto(x: number, y: number) {
    if (photosLeft <= 0) {
      showToast("Out of film. Catch a firefly or come back after dark.");
      playSelect();
      spawnFloat(x, y, "No film", "#e07070", 0.95);
      return;
    }
    const c = nearestCritter(x, y, 42);
    flash = 0.55;
    if (!c) {
      photosLeft -= 1;
      photosEl.textContent = String(photosLeft);
      playSelect();
      // Miss resets combo
      combo = 0;
      setComboHud();
      spawnFloat(x, y - 8, "Miss", "#c8b8a0", 0.9);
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

    // Combo: consecutive good shots within 4s
    const now = performance.now();
    const good = isGoodShot(c);
    if (good) {
      if (now - lastGoodShotAt <= COMBO_WINDOW_MS && lastGoodShotAt > 0) {
        combo = Math.min(9, combo + 1);
      } else {
        combo = 1;
      }
      lastGoodShotAt = now;
      if (combo >= 2) {
        const comboBonus = 40 * combo;
        pts += comboBonus;
        spawnFloat(c.x, c.y - 28, `+${comboBonus} COMBO`, "#ffd76a", 1.15 + combo * 0.05);
      }
    } else {
      combo = 0;
      lastGoodShotAt = 0;
    }
    setComboHud();

    score += pts;
    photosLeft -= 1;
    photosEl.textContent = String(photosLeft);
    scoreEl.textContent = String(score);
    c.spook = 0.8;
    c.vx = (Math.random() - 0.5) * 80;
    c.vy = -40 - Math.random() * 30;
    c.photoReady = 0;
    playSparkle();
    playChime();

    const name = rare?.name ?? "visitor";
    spawnFloat(
      c.x,
      c.y - 16,
      stillBonus > 1.2 ? `+${pts} still` : `+${pts}`,
      stillBonus > 1.2 ? "#f5d76e" : "#efe4c8",
      stillBonus > 1.2 ? 1.1 : 1
    );

    if (isRareTier && rarePhotos < CHALLENGE_GOAL) {
      rarePhotos += 1;
      saveChallengeProgress(rarePhotos);
      updateChallengeBanner();
      spawnFloat(c.x + 16, c.y - 40, `Rare ${rarePhotos}/${CHALLENGE_GOAL}`, "#c9a227", 1);
      if (rarePhotos >= CHALLENGE_GOAL) {
        spawnFloat(W * 0.5, H * 0.35, "Challenge complete!", "#f5d76e", 1.25);
        showToast("Tonight's challenge complete: 2 rares photographed.");
      }
    }

    showToast(
      stillBonus > 1.2
        ? `Perfect still of ${name}! +${pts}${combo >= 2 ? ` · x${combo}` : ""}`
        : `Got ${name}. +${pts}${stillBonus < 0.7 ? " (blurry)" : ""}`
    );
  }

  function petCritter(x: number, y: number) {
    const c = nearestCritter(x, y, 48);
    if (!c) {
      playSelect();
      spawnFloat(x, y, "Nobody in reach", "#c8b8a0", 0.85);
      return;
    }
    c.photoReady = 1;
    c.spook = Math.max(0, c.spook - 0.5);
    c.vx *= 0.2;
    c.vy *= 0.2;
    playRustle();
    playSuccess();
    const name = creatureById(c.creatureId)?.name ?? "visitor";
    spawnFloat(c.x, c.y - 18, "Calm", "#a8d4a0", 1);
    showToast(`${name} settles. Ready for a photo.`);
  }

  async function commitBait(baitId: BaitType) {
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

  function tick(now: number) {
    if (!running) return;
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    time += dt;

    // Combo timeout
    if (combo > 0 && lastGoodShotAt > 0 && now - lastGoodShotAt > COMBO_WINDOW_MS) {
      combo = 0;
      setComboHud();
    }

    // Tutorial tips cycle once
    if (!tipsDone) {
      tipTimer += dt;
      if (tipTimer >= 2.4) {
        tipTimer = 0;
        tipIndex += 1;
        if (tipIndex >= TUTORIAL_TIPS.length) {
          tipsDone = true;
          setTool(tool);
        } else {
          hintEl.textContent = TUTORIAL_TIPS[tipIndex]!;
          hintEl.classList.add("garden-hint--flash");
          window.setTimeout(() => hintEl.classList.remove("garden-hint--flash"), 280);
        }
      }
    }

    // Firefly spawn
    fireflyTimer -= dt;
    if (fireflyTimer <= 0) {
      fireflyTimer = FIREFLY_SPAWN_S;
      if (fireflies.length < 2) spawnFirefly();
    }

    updateFireflies(dt);
    updateScarePulses(dt);
    updateScent(dt);
    updateFloats(dt);
    updateCritters(dt);
    if (flash > 0) flash = Math.max(0, flash - dt * 2.2);
    draw();
    requestAnimationFrame(tick);
  }

  function updateFireflies(dt: number) {
    for (let i = fireflies.length - 1; i >= 0; i--) {
      const f = fireflies[i]!;
      f.life -= dt;
      f.pulse += dt * 4;
      f.x += f.vx * dt + Math.sin(time * 2.2 + f.pulse) * 8 * dt;
      f.y += f.vy * dt + Math.cos(time * 1.7 + f.pulse) * 6 * dt;
      f.vx += (Math.random() - 0.5) * 20 * dt;
      f.vy += (Math.random() - 0.5) * 16 * dt;
      f.vx = Math.max(-40, Math.min(40, f.vx));
      f.vy = Math.max(-30, Math.min(30, f.vy));
      f.x = Math.max(16, Math.min(W - 16, f.x));
      f.y = Math.max(H * 0.2, Math.min(H * 0.75, f.y));
      if (f.life <= 0) fireflies.splice(i, 1);
    }
  }

  function updateScarePulses(dt: number) {
    for (let i = scarePulses.length - 1; i >= 0; i--) {
      const p = scarePulses[i]!;
      p.life -= dt;
      p.r += (p.maxR - p.r) * Math.min(1, dt * 6);
      if (p.life <= 0) scarePulses.splice(i, 1);
    }
  }

  function updateScent(dt: number) {
    scentSpawnAcc += dt;
    if (scentSpawnAcc >= 0.07) {
      scentSpawnAcc = 0;
      for (const pile of piles) {
        // Find nearest attracted critter (affinity preferred)
        let best: Critter | null = null;
        let bestD = 200;
        for (const c of critters) {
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
        if (scentDots.length > 80) scentDots.shift();
        scentDots.push({
          x: sx,
          y: sy,
          age: 0,
          maxAge: 0.7 + Math.random() * 0.5,
          baitId: pile.baitId,
        });
      }
    }
    for (let i = scentDots.length - 1; i >= 0; i--) {
      const d = scentDots[i]!;
      d.age += dt;
      if (d.age >= d.maxAge) scentDots.splice(i, 1);
    }
  }

  function updateFloats(dt: number) {
    for (const f of floats) {
      if (!f.active) continue;
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= 0.98;
      if (f.life <= 0) f.active = false;
    }
  }

  function updateCritters(dt: number) {
    for (const c of critters) {
      c.spook = Math.max(0, c.spook - dt * 0.55);
      c.photoReady = Math.max(0, c.photoReady - dt * 0.15);
      c.hungerBoost = Math.max(0, c.hungerBoost - dt);

      const def = creatureById(c.creatureId);
      const arch = def?.archetype ?? "mammal";

      // Prefer nearest bait pile matching affinity, else any pile
      let bestPile: BaitPile | null = null;
      let bestScore = -Infinity;
      for (const p of piles) {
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
        c.targetX = 40 + Math.random() * (W - 80);
        c.targetY = H * 0.4 + Math.random() * (H * 0.5);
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
      c.x = Math.max(20, Math.min(W - 20, c.x));
      c.y = Math.max(H * 0.36, Math.min(H - 24, c.y));

      // Archetype motion phases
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
        // flutter amplitude stored in hopVel for draw
        const amp = arch === "bird" ? 5.5 : arch === "moth" ? 4.2 : 3.2;
        c.hopVel = amp;
      }

      // Settle near bait → photo ready (faster after scare hunger)
      const readyRate = 0.35 * (c.hungerBoost > 0 ? 2.2 : 1);
      if (bestPile && Math.hypot(c.x - bestPile.x, c.y - bestPile.y) < 28 && Math.hypot(c.vx, c.vy) < 18) {
        c.photoReady = Math.min(1, c.photoReady + dt * readyRate);
      }
    }
    crittersEl.textContent = String(critters.length);
  }

  function motionOffsetY(c: Critter): number {
    const def = creatureById(c.creatureId);
    const arch = def?.archetype ?? "mammal";
    if (arch === "mammal") {
      return -c.hopVel;
    }
    if (arch === "amphibian") {
      return -c.hopVel;
    }
    if (arch === "moth" || arch === "bird" || arch === "insect") {
      const amp = c.hopVel || 4;
      return Math.sin(c.hopPhase) * amp;
    }
    return Math.sin(performance.now() / 280 + c.x) * 2;
  }

  function draw() {
    // Sky
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#1a2430");
    g.addColorStop(0.35, "#3d4a38");
    g.addColorStop(1, "#2a3324");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Moon
    ctx.fillStyle = "rgba(245,239,224,0.35)";
    ctx.beginPath();
    ctx.arc(W * 0.82, H * 0.12, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(245,239,224,0.12)";
    ctx.beginPath();
    ctx.arc(W * 0.82, H * 0.12, 36, 0, Math.PI * 2);
    ctx.fill();

    // Ground band
    ctx.fillStyle = "#4a5c38";
    ctx.beginPath();
    ctx.moveTo(0, H * 0.42);
    ctx.quadraticCurveTo(W * 0.3, H * 0.38, W * 0.5, H * 0.44);
    ctx.quadraticCurveTo(W * 0.75, H * 0.48, W, H * 0.4);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();

    // Path
    ctx.strokeStyle = "rgba(200,180,140,0.35)";
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(W * 0.5, H);
    ctx.quadraticCurveTo(W * 0.45, H * 0.7, W * 0.5, H * 0.55);
    ctx.stroke();

    // Bushes / props
    drawBush(48, H * 0.72, 28);
    drawBush(W - 52, H * 0.68, 32);
    drawTree(70, H * 0.5);
    drawTree(W - 80, H * 0.48);
    drawRock(W * 0.28, H * 0.78);
    drawRock(W * 0.72, H * 0.82);

    // Scent trails (under piles/critters)
    drawScentTrails();

    // Bait piles
    for (const p of piles) {
      drawBaitPile(p);
    }

    // Scare pulses
    for (const p of scarePulses) {
      const a = Math.max(0, p.life / 0.55);
      ctx.strokeStyle = `rgba(232,196,138,${0.55 * a})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(245,239,224,${0.25 * a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Critters (sort by y for depth)
    const sorted = [...critters].sort((a, b) => a.y - b.y);
    for (const c of sorted) {
      drawCritter(c);
    }

    // Fireflies
    for (const f of fireflies) {
      drawFirefly(f);
    }

    // Floating text
    drawFloats();

    // Camera reticle
    if (tool === "camera" && reticle.on) {
      ctx.strokeStyle = "rgba(245,239,224,0.85)";
      ctx.lineWidth = 2;
      const s = 36;
      ctx.strokeRect(reticle.x - s, reticle.y - s * 0.75, s * 2, s * 1.5);
      ctx.beginPath();
      ctx.moveTo(reticle.x - 8, reticle.y);
      ctx.lineTo(reticle.x + 8, reticle.y);
      ctx.moveTo(reticle.x, reticle.y - 8);
      ctx.lineTo(reticle.x, reticle.y + 8);
      ctx.stroke();
      // Firefly aim hint
      const nearFf = nearestFirefly(reticle.x, reticle.y, 30);
      if (nearFf) {
        ctx.strokeStyle = "rgba(160,230,255,0.9)";
        ctx.beginPath();
        ctx.arc(nearFf.x, nearFf.y, 14, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Flash
    if (flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${flash})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Tool label + combo strip
    ctx.fillStyle = "rgba(245,239,224,0.75)";
    ctx.font = "600 11px Georgia, serif";
    ctx.textAlign = "start";
    ctx.fillText(
      tool === "place"
        ? `PLACING ${selectedBait.toUpperCase()}`
        : tool === "camera"
          ? "CAMERA READY"
          : "PET MODE",
      12,
      18
    );
    if (combo >= 2) {
      ctx.fillStyle = "rgba(255,215,106,0.95)";
      ctx.font = "bold 12px Georgia, serif";
      ctx.fillText(`COMBO x${combo}`, W - 88, 18);
    }
  }

  function drawScentTrails() {
    for (const d of scentDots) {
      const t = 1 - d.age / d.maxAge;
      const alpha = 0.15 + t * 0.45;
      ctx.fillStyle = `rgba(220,200,120,${alpha})`;
      ctx.beginPath();
      // dashed particle look: small elongated dots
      const r = 1.2 + t * 1.6;
      ctx.ellipse(d.x, d.y, r, r * 0.55, (d.x + d.y) * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
    // Animated dashed lines from pile toward nearest critter
    for (const pile of piles) {
      let best: Critter | null = null;
      let bestD = 160;
      for (const c of critters) {
        const dist = Math.hypot(c.x - pile.x, c.y - pile.y);
        if (dist < bestD && dist > 24) {
          bestD = dist;
          best = c;
        }
      }
      if (!best) continue;
      const def = creatureById(best.creatureId);
      const affinity = def?.baitAffinity.includes(pile.baitId);
      ctx.save();
      ctx.setLineDash([3, 6]);
      ctx.lineDashOffset = -time * 28;
      ctx.strokeStyle = affinity ? "rgba(210,190,100,0.35)" : "rgba(180,170,140,0.18)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pile.x, pile.y);
      const mx = (pile.x + best.x) / 2 + Math.sin(time + pile.x * 0.01) * 8;
      const my = (pile.y + best.y) / 2 - 12;
      ctx.quadraticCurveTo(mx, my, best.x, best.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawFirefly(f: Firefly) {
    const glow = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(f.pulse * 3));
    const lifeFade = Math.min(1, f.life / 1.2);
    const a = glow * lifeFade;
    const grd = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, 16);
    grd.addColorStop(0, `rgba(200,255,180,${0.55 * a})`);
    grd.addColorStop(0.4, `rgba(160,230,120,${0.25 * a})`);
    grd.addColorStop(1, "rgba(120,200,80,0)");
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(f.x, f.y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(230,255,200,${0.85 * a})`;
    ctx.beginPath();
    ctx.arc(f.x, f.y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFloats() {
    for (const f of floats) {
      if (!f.active) continue;
      const t = f.life / f.maxLife;
      const alpha = Math.min(1, t * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `bold ${Math.round(12 * f.scale)}px Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = "rgba(20,16,12,0.55)";
      ctx.lineWidth = 3;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
  }

  function drawBush(x: number, y: number, r: number) {
    ctx.fillStyle = "#3a4f2e";
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#4d6a3a";
    ctx.beginPath();
    ctx.ellipse(x - r * 0.3, y - r * 0.15, r * 0.55, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTree(x: number, y: number) {
    ctx.fillStyle = "#5a4030";
    ctx.fillRect(x - 4, y, 8, 36);
    ctx.fillStyle = "#2f4a28";
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3d6234";
    ctx.beginPath();
    ctx.arc(x - 10, y + 4, 14, 0, Math.PI * 2);
    ctx.arc(x + 10, y + 2, 13, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(x: number, y: number) {
    ctx.fillStyle = "#6a6a62";
    ctx.beginPath();
    ctx.ellipse(x, y, 18, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#8a8a80";
    ctx.beginPath();
    ctx.ellipse(x - 4, y - 3, 8, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBaitPile(p: BaitPile) {
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 6, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#efe4c8";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#2b2233";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = "16px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(BAIT_EMOJI[p.baitId], p.x, p.y + 1);
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
    // scent ring
    ctx.strokeStyle = "rgba(200,180,100,0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 28 + Math.sin(time * 2.5) * 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawCritter(c: Critter) {
    const def = creatureById(c.creatureId);
    const bob = motionOffsetY(c);
    // shadow (stays grounded)
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.beginPath();
    const shadowScale = 1 - Math.min(0.35, Math.abs(bob) * 0.03);
    ctx.ellipse(c.x, c.y + 14, 12 * c.scale * shadowScale, 4 * c.scale * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // body blob by rarity color
    const col =
      def?.rarity === "migratory"
        ? "#c9a227"
        : def?.rarity === "rare"
          ? "#7a5cff"
          : def?.rarity === "uncommon"
            ? "#3d8f6e"
            : "#c4a574";
    ctx.fillStyle = col;
    ctx.strokeStyle = "#2b2233";
    ctx.lineWidth = 1.6;

    // Subtle wing stretch for moth/bird
    const arch = def?.archetype ?? "mammal";
    if (arch === "moth" || arch === "bird" || arch === "insect") {
      const wing = 1 + Math.sin(c.hopPhase * 2) * 0.18;
      ctx.save();
      ctx.translate(c.x, c.y + bob);
      ctx.scale(wing, 1);
      ctx.beginPath();
      ctx.ellipse(0, 0, 11 * c.scale, 9 * c.scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + bob, 11 * c.scale, 9 * c.scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // head
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(c.x + 8 * c.scale, c.y - 4 * c.scale + bob, 6 * c.scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // eye
    ctx.fillStyle = "#1a1010";
    ctx.beginPath();
    ctx.arc(c.x + 10 * c.scale, c.y - 5 * c.scale + bob, 1.4 * c.scale, 0, Math.PI * 2);
    ctx.fill();

    // photo ready ring
    if (c.photoReady > 0.35) {
      ctx.strokeStyle = `rgba(245,215,110,${0.4 + c.photoReady * 0.5})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y + bob, 18 + c.photoReady * 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    // hunger boost shimmer after scare
    if (c.hungerBoost > 0) {
      ctx.strokeStyle = `rgba(232,160,100,${0.25 + 0.2 * Math.sin(time * 8)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(c.x, c.y + bob, 22, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (c.justUnlocked) {
      ctx.fillStyle = "#e0703a";
      ctx.font = "bold 9px Georgia, serif";
      ctx.fillText("NEW", c.x - 10, c.y - 18 + bob);
    }
  }

  requestAnimationFrame(tick);

  return () => {
    running = false;
    hud.remove();
  };
}

function seedCritters(opts: GardenPlayOpts): Critter[] {
  const ids = new Set<string>();
  for (const v of opts.pending) ids.add(v.creatureId);
  for (const e of opts.collection.slice(0, 8)) ids.add(e.creatureId);
  // Always have a few ambient commons so the garden never feels dead
  if (ids.size < 3) {
    for (const c of ROSTER) {
      if (c.rarity === "common" && !c.isOneOfOne) {
        ids.add(c.id);
        if (ids.size >= 4) break;
      }
    }
  }
  // Ensure at least one rare/migratory for daily challenge playability in demo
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
      x: 40 + ((i * 67) % (W - 80)),
      y: H * 0.5 + ((i * 37) % (H * 0.35)),
      vx: 0,
      vy: 0,
      targetX: 40 + Math.random() * (W - 80),
      targetY: H * 0.45 + Math.random() * (H * 0.4),
      scale: def?.rarity === "migratory" ? 1.25 : def?.rarity === "rare" ? 1.1 : 1,
      spook: 0,
      photoReady: 0,
      justUnlocked: pendingSet.has(creatureId),
      hungerBoost: 0,
      hopPhase: Math.random() * Math.PI * 2,
      hopVel: 0,
    };
  });
}

/** Tiny label for guide cells — re-export convenience. */
export function critterLabel(creatureId: string): string {
  const c = creatureById(creatureId);
  return c ? `${c.name} · ${rarityLabel(c.rarity)}` : creatureId;
}

// Keep SVG helper available for guide panel without circular imports noise
export { creatureSvg };
