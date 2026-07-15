/**
 * Creature SVG art + visit reveal helpers (spec §9).
 * Grid/detail cells use pure DOM SVG silhouettes (readable at small size).
 * Rich sheet art lives at assets/art/creatures-sheet.png for headers/splash.
 * Phaser garden play lives in gardenPlay.ts / scenes/Garden.ts.
 */

/** Public art paths (served from apps/visitors/public). */
export const ART = {
  bg: "assets/bg.jpg",
  logo: "assets/logo.png",
  creaturesSheet: "assets/art/creatures-sheet.png",
  bgRich: "assets/art/bg-rich.png",
} as const;

import type { Creature, RarityTier, VisitEvent, BaitType } from "../shared/types";
import { ROSTER } from "../shared/constants";
import { playChime, playRustle, playSparkle, unlockAudio } from "./audio";

const INK = "#2b2233";

/** Soft watercolor-wash palettes keyed by variant 0-7. */
const PALETTES: ReadonlyArray<{ body: string; accent: string; wash: string; eye: string }> = [
  { body: "#c4a574", accent: "#8b5a2b", wash: "#e8dcc8", eye: "#2b2233" },
  { body: "#7a9e7e", accent: "#3d6b45", wash: "#d4e8d0", eye: "#1a2e1a" },
  { body: "#8fa8c4", accent: "#4a6a8a", wash: "#d8e4f0", eye: "#1a2433" },
  { body: "#c47a7a", accent: "#8a3d3d", wash: "#f0d8d8", eye: "#331a1a" },
  { body: "#9b8ab8", accent: "#5a4a7a", wash: "#e4dcf0", eye: "#221a33" },
  { body: "#d4a84b", accent: "#a07820", wash: "#f5e6c0", eye: "#332211" },
  { body: "#6b8f71", accent: "#2d5016", wash: "#c8e0c4", eye: "#1a2a1a" },
  { body: "#e0703a", accent: "#a04820", wash: "#f5d4c0", eye: "#331a10" },
];

function palette(variant: number) {
  return PALETTES[Math.abs(variant) % PALETTES.length]!;
}

export type CreatureArtSize = "xs" | "sm" | "md" | "lg";

const SIZE_PX: Record<CreatureArtSize, number> = {
  xs: 28,
  sm: 40,
  md: 72,
  lg: 120,
};

/**
 * Hand-inked silhouette paths per archetype (viewBox 0 0 64 64).
 * Soft fills + 2px ink outlines for storybook feel.
 */
function archetypePaths(
  archetype: Creature["archetype"],
  body: string,
  accent: string,
  wash: string,
  eye: string,
  migratory: boolean
): string {
  const stroke = `stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"`;
  switch (archetype) {
    case "bird":
      return `
        <ellipse cx="32" cy="36" rx="14" ry="12" fill="${body}" ${stroke}/>
        <path d="M20 32 Q12 24 18 18 Q26 22 28 28" fill="${accent}" ${stroke}/>
        <path d="M42 30 Q52 22 54 28 Q50 36 42 34" fill="${wash}" ${stroke}/>
        <path d="M38 28 Q44 18 40 14" fill="none" ${stroke}/>
        <circle cx="40" cy="14" r="3.2" fill="${body}" ${stroke}/>
        <circle cx="41.2" cy="13.2" r="1" fill="${eye}"/>
        <path d="M43.5 14.5 L48 15.5 L43.5 16.5" fill="${accent}" ${stroke}/>
        <path d="M26 46 Q28 54 32 54 Q36 54 38 46" fill="none" ${stroke}/>
        ${migratory ? sparkle(48, 12) : ""}
      `;
    case "moth":
      return `
        <ellipse cx="22" cy="32" rx="12" ry="16" fill="${wash}" ${stroke}/>
        <ellipse cx="42" cy="32" rx="12" ry="16" fill="${wash}" ${stroke}/>
        <ellipse cx="32" cy="34" rx="6" ry="14" fill="${body}" ${stroke}/>
        <circle cx="32" cy="18" r="4" fill="${accent}" ${stroke}/>
        <path d="M29 16 Q26 8 24 6" fill="none" ${stroke}/>
        <path d="M35 16 Q38 8 40 6" fill="none" ${stroke}/>
        <circle cx="26" cy="28" r="2.5" fill="${accent}" opacity="0.7"/>
        <circle cx="38" cy="28" r="2.5" fill="${accent}" opacity="0.7"/>
        <circle cx="24" cy="38" r="2" fill="${body}" opacity="0.5"/>
        <circle cx="40" cy="38" r="2" fill="${body}" opacity="0.5"/>
        ${migratory ? sparkle(50, 16) + sparkle(14, 20) : ""}
      `;
    case "mammal":
      return `
        <ellipse cx="32" cy="38" rx="16" ry="12" fill="${body}" ${stroke}/>
        <circle cx="44" cy="28" r="9" fill="${body}" ${stroke}/>
        <path d="M38 22 L36 14 L40 18 Z" fill="${accent}" ${stroke}/>
        <path d="M48 22 L52 14 L50 20 Z" fill="${accent}" ${stroke}/>
        <circle cx="47" cy="26" r="1.2" fill="${eye}"/>
        <ellipse cx="52" cy="30" rx="3" ry="2" fill="${wash}" ${stroke}/>
        <path d="M20 40 Q14 36 16 42" fill="${accent}" ${stroke}/>
        <path d="M24 48 Q26 54 30 52" fill="none" ${stroke}/>
        <path d="M36 48 Q38 54 42 52" fill="none" ${stroke}/>
        ${migratory ? sparkle(18, 18) + accessoryScarf(accent) : ""}
      `;
    case "amphibian":
      return `
        <ellipse cx="32" cy="40" rx="18" ry="12" fill="${body}" ${stroke}/>
        <circle cx="22" cy="28" r="8" fill="${body}" ${stroke}/>
        <circle cx="42" cy="28" r="8" fill="${body}" ${stroke}/>
        <circle cx="22" cy="27" r="3.5" fill="${wash}" ${stroke}/>
        <circle cx="42" cy="27" r="3.5" fill="${wash}" ${stroke}/>
        <circle cx="22" cy="27" r="1.4" fill="${eye}"/>
        <circle cx="42" cy="27" r="1.4" fill="${eye}"/>
        <ellipse cx="32" cy="44" rx="6" ry="3" fill="${accent}" opacity="0.5"/>
        <path d="M16 46 Q12 52 18 50" fill="none" ${stroke}/>
        <path d="M48 46 Q52 52 46 50" fill="none" ${stroke}/>
        <circle cx="28" cy="38" r="1.5" fill="${accent}" opacity="0.6"/>
        <circle cx="36" cy="36" r="1.2" fill="${accent}" opacity="0.6"/>
        ${migratory ? sparkle(50, 22) : ""}
      `;
    case "insect":
      return `
        <ellipse cx="32" cy="36" rx="7" ry="14" fill="${body}" ${stroke}/>
        <ellipse cx="22" cy="30" rx="8" ry="5" fill="${wash}" ${stroke} opacity="0.85"/>
        <ellipse cx="42" cy="30" rx="8" ry="5" fill="${wash}" ${stroke} opacity="0.85"/>
        <circle cx="32" cy="20" r="5" fill="${accent}" ${stroke}/>
        <path d="M28 17 Q24 10 22 8" fill="none" ${stroke}/>
        <path d="M36 17 Q40 10 42 8" fill="none" ${stroke}/>
        <circle cx="30" cy="19" r="0.9" fill="${eye}"/>
        <circle cx="34" cy="19" r="0.9" fill="${eye}"/>
        <path d="M28 44 L24 52" fill="none" ${stroke}/>
        <path d="M32 46 L32 54" fill="none" ${stroke}/>
        <path d="M36 44 L40 52" fill="none" ${stroke}/>
        ${migratory ? sparkle(48, 14) : ""}
      `;
    default:
      return `<circle cx="32" cy="32" r="14" fill="${body}" ${stroke}/>`;
  }
}

function sparkle(x: number, y: number): string {
  return `
    <g class="creature-sparkle" transform="translate(${x},${y})">
      <path d="M0 -4 L1 -1 L4 0 L1 1 L0 4 L-1 1 L-4 0 L-1 -1 Z" fill="#f5d76e" stroke="${INK}" stroke-width="0.8"/>
    </g>
  `;
}

function accessoryScarf(color: string): string {
  return `<path d="M40 34 Q48 38 46 46 Q42 42 38 40" fill="${color}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/>`;
}

/** Render creature SVG markup. */
export function creatureSvg(
  creature: Pick<Creature, "archetype" | "variant" | "isOneOfOne" | "rarity" | "name">,
  size: CreatureArtSize = "md",
  opts: { silhouette?: boolean; className?: string } = {}
): string {
  const px = SIZE_PX[size];
  const p = palette(creature.variant);
  const body = opts.silhouette ? "#9a8f9e" : p.body;
  const accent = opts.silhouette ? "#7a7080" : p.accent;
  const wash = opts.silhouette ? "#c8c0cc" : p.wash;
  const eye = opts.silhouette ? "#5a5060" : p.eye;
  const migratory = !opts.silhouette && (creature.isOneOfOne || creature.rarity === "migratory" || creature.rarity === "rare");
  const cls = ["creature-art", opts.className].filter(Boolean).join(" ");
  const opacity = opts.silhouette ? ' opacity="0.45"' : "";

  return `<svg class="${cls}" width="${px}" height="${px}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeAttr(creature.name)}"${opacity}>
    ${archetypePaths(creature.archetype, body, accent, wash, eye, migratory && !opts.silhouette)}
  </svg>`;
}

export function creatureById(id: string): Creature | undefined {
  return ROSTER.find((c) => c.id === id);
}

/** Short human label for rarity. */
export function rarityLabel(rarity: RarityTier): string {
  switch (rarity) {
    case "common":
      return "Common";
    case "uncommon":
      return "Uncommon";
    case "rare":
      return "Rare";
    case "migratory":
      return "Migratory";
    default:
      return rarity;
  }
}

export function isSpecialRarity(rarity: RarityTier): boolean {
  return rarity === "rare" || rarity === "migratory";
}

/** Archetypes attracted by a bait (for bait picker delight line). */
export function archetypesForBait(bait: BaitType): string[] {
  const labels: Record<Creature["archetype"], string> = {
    bird: "birds",
    moth: "moths",
    mammal: "mammals",
    amphibian: "amphibians",
    insect: "insects",
  };
  const seen = new Set<Creature["archetype"]>();
  for (const c of ROSTER) {
    if (c.baitAffinity.includes(bait)) seen.add(c.archetype);
  }
  return [...seen].map((a) => labels[a]);
}

export function baitAttractsLine(bait: BaitType): string {
  const list = archetypesForBait(bait);
  if (list.length === 0) return "Quiet night in the garden";
  if (list.length === 1) return `Attracts ${list[0]}`;
  if (list.length === 2) return `Attracts ${list[0]} & ${list[1]}`;
  return `Attracts ${list.slice(0, -1).join(", ")} & ${list[list.length - 1]}`;
}

const REVEAL_VISITS_KEY = "visitors_pending_reveal";
const REVEAL_PLAYED_KEY = "visitors_reveal_played";
const JUST_UNLOCKED_KEY = "visitors_just_unlocked";
const SESSION_STREAK_KEY = "visitors_session_streak";

/** Prefer visit.unseen; fall back to all visit creature ids. */
export function unseenCreatureIds(visits: VisitEvent[]): string[] {
  const flagged = visits.filter((v) => v.unseen).map((v) => v.creatureId);
  if (flagged.length > 0) return [...new Set(flagged)];
  return [...new Set(visits.map((v) => v.creatureId))];
}

export function stashJustUnlocked(ids: string[]): void {
  try {
    if (ids.length === 0) return;
    const prev = loadJustUnlocked();
    const merged = [...new Set([...prev, ...ids])];
    sessionStorage.setItem(JUST_UNLOCKED_KEY, JSON.stringify(merged));
  } catch (err) {
    console.error("[creatures] stashJustUnlocked failed:", err);
  }
}

export function loadJustUnlocked(): string[] {
  try {
    const raw = sessionStorage.getItem(JUST_UNLOCKED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function stashSessionStreak(streak: number): void {
  try {
    sessionStorage.setItem(SESSION_STREAK_KEY, String(Math.max(0, streak)));
  } catch (err) {
    console.error("[creatures] stashSessionStreak failed:", err);
  }
}

export function loadSessionStreak(): number {
  try {
    const raw = sessionStorage.getItem(SESSION_STREAK_KEY);
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

/** Flavor direction for migratory map copy (stable per creature id). */
export function migrationHeading(creatureId: string): string {
  const dirs = [
    "heading east through the hollows",
    "heading north along the ridge",
    "heading west over the creek",
    "heading south into the meadow",
    "drifting east along the hedgerow",
    "winding north past the old well",
  ];
  let h = 0;
  for (let i = 0; i < creatureId.length; i++) h = (h + creatureId.charCodeAt(i) * (i + 1)) % 997;
  return dirs[h % dirs.length]!;
}

/** Short compass word for gossip banners (east/north/west/south). */
export function migrationCompass(creatureId: string): string {
  const heading = migrationHeading(creatureId);
  if (heading.includes("north")) return "north";
  if (heading.includes("west")) return "west";
  if (heading.includes("south")) return "south";
  return "east";
}

/** Shareable flex line for a rare catch (comment fuel). */
export function buildRareFlexText(creatureName: string, streak: number): string {
  const nights = streak > 0 ? streak : 1;
  return `VISITORS: the ${creatureName} landed in my garden on a ${nights}-day streak. What's in yours tonight?`;
}

/** Comment seed for migratory gossip. */
export function buildMigrationGossipText(creatureName: string, creatureId: string): string {
  const dir = migrationCompass(creatureId);
  return `The ${creatureName} was seen heading ${dir}. Leave a theory in the comments.`;
}

/** Streak flex line when nights of bait are cooking. */
export function buildStreakFlexText(streak: number): string {
  return `VISITORS: Nights of bait: ${streak}. The garden remembers who shows up. What's your streak?`;
}

export type ShareResult = "posted" | "copied" | "failed";

/**
 * Prefer feed comment (POST /api/share → submitComment). Clipboard is fallback only.
 */
export async function shareToFeedOrClipboard(text: string): Promise<ShareResult> {
  try {
    const res = await fetch("/api/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; commentId?: string };
      if (data.ok && data.commentId) return "posted";
    } else {
      console.error("[creatures] /api/share returned", res.status, "(clipboard fallback)");
    }
  } catch (err) {
    console.error("[creatures] share to feed failed, clipboard fallback:", err);
  }
  const ok = await copyFlexText(text);
  return ok ? "copied" : "failed";
}

export async function copyFlexText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    console.error("[creatures] clipboard write failed:", err);
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch (err) {
    console.error("[creatures] fallback copy failed:", err);
    return false;
  }
}

/** Mini polaroid strip for session unlocks ("Tonight's visitors"). */
export function renderTonightPolaroidStrip(creatureIds: string[], streak = 0): string {
  const unique = [...new Set(creatureIds)];
  const cards = unique
    .map((id) => creatureById(id))
    .filter((c): c is Creature => Boolean(c));
  if (cards.length === 0) return "";

  const items = cards
    .map((creature) => {
      const special = isSpecialRarity(creature.rarity) || creature.isOneOfOne;
      return `
        <div class="polaroid-mini ${special ? "polaroid-mini--special" : ""}" data-creature="${escapeAttr(creature.id)}">
          <div class="polaroid-mini-photo">${creatureSvg(creature, "sm")}</div>
          <div class="polaroid-mini-caption">${escapeHtml(creature.name)}</div>
        </div>
      `;
    })
    .join("");

  const streakNote =
    streak >= 3
      ? `<span class="tonight-strip-streak">Nights of bait: ${streak}</span>`
      : "";

  return `
    <section class="tonight-strip" aria-label="Tonight's visitors">
      <div class="tonight-strip-header">
        <h2 class="tonight-strip-title">Tonight's visitors</h2>
        ${streakNote}
      </div>
      <div class="tonight-strip-track">${items}</div>
    </section>
  `;
}

/** Cozy empty garden when nothing has landed yet. */
export function renderEmptyGardenState(): string {
  return `
    <div class="empty-garden" role="status">
      <div class="empty-garden-art" aria-hidden="true">
        <svg width="96" height="72" viewBox="0 0 96 72" xmlns="http://www.w3.org/2000/svg">
          <ellipse cx="48" cy="58" rx="36" ry="8" fill="#c8d8b0" opacity="0.7"/>
          <path d="M12 50 Q24 30 36 48" fill="none" stroke="#5a7a3a" stroke-width="2" stroke-linecap="round"/>
          <path d="M40 52 Q52 28 64 50" fill="none" stroke="#4a6b2a" stroke-width="2.2" stroke-linecap="round"/>
          <path d="M60 52 Q72 34 84 48" fill="none" stroke="#5a7a3a" stroke-width="2" stroke-linecap="round"/>
          <circle cx="70" cy="18" r="10" fill="#f5efe0" opacity="0.35"/>
          <circle cx="70" cy="18" r="7" fill="#f5efe0" opacity="0.2"/>
        </svg>
      </div>
      <p class="empty-garden-line">The grass is still.</p>
      <p class="empty-garden-sub">Come back after dark.</p>
    </div>
  `;
}

/** Flame glyph; stronger animation class when streak is hot. */
export function streakFlameSvg(streak: number): string {
  const hot = streak >= 3;
  const cls = hot ? "streak-icon streak-icon--hot" : "streak-icon";
  return `<svg class="${cls}" width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M12 2c1 3-2 4-2 7a4 4 0 0 0 8 0c0-1-.5-2-1-3 2 1 3 4 3 6a6 6 0 1 1-12 0c0-4 3-6 4-10z" fill="${hot ? "#f07830" : "#e0703a"}" stroke="#2b2233" stroke-width="1.2" stroke-linejoin="round"/>
  ${hot ? `<path d="M12 10c0.5 1.5-0.8 2-0.8 3.5a2 2 0 0 0 4 0c0-0.6-0.3-1.2-0.6-1.6 1 0.6 1.4 1.8 1.4 2.8a3.2 3.2 0 1 1-6.4 0c0-1.8 1.4-2.8 2-4.7z" fill="#f5d76e" opacity="0.85"/>` : ""}
</svg>`;
}

/** Stash new visits so game can reveal after splash already consumed /api/init. */
export function stashPendingReveal(visits: VisitEvent[]): void {
  try {
    if (visits.length === 0) return;
    sessionStorage.setItem(REVEAL_VISITS_KEY, JSON.stringify(visits));
  } catch (err) {
    console.error("[creatures] stashPendingReveal failed:", err);
  }
}

export function takePendingReveal(): VisitEvent[] {
  try {
    if (sessionStorage.getItem(REVEAL_PLAYED_KEY) === "1") return [];
    const raw = sessionStorage.getItem(REVEAL_VISITS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as VisitEvent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error("[creatures] takePendingReveal failed:", err);
    return [];
  }
}

export function markRevealPlayed(): void {
  try {
    sessionStorage.setItem(REVEAL_PLAYED_KEY, "1");
    sessionStorage.removeItem(REVEAL_VISITS_KEY);
  } catch (err) {
    console.error("[creatures] markRevealPlayed failed:", err);
  }
}

export function hasRevealPlayed(): boolean {
  try {
    return sessionStorage.getItem(REVEAL_PLAYED_KEY) === "1";
  } catch {
    return false;
  }
}

export type VisitRevealOptions = {
  /** Current garden streak for polaroid caption / flex copy. */
  streak?: number;
};

/**
 * Full-screen sequential visit reveal: one creature card at a time with
 * rarity sparkle. Rare/migratory/one-of-ones expand into a polaroid flex card.
 * Plays once per page load (session flag).
 */
export function playVisitReveal(visits: VisitEvent[], opts: VisitRevealOptions = {}): Promise<void> {
  if (visits.length === 0 || hasRevealPlayed()) {
    return Promise.resolve();
  }

  const creatures = visits
    .map((v) => creatureById(v.creatureId))
    .filter((c): c is Creature => Boolean(c));

  if (creatures.length === 0) {
    markRevealPlayed();
    return Promise.resolve();
  }

  const streak = opts.streak ?? loadSessionStreak();
  stashJustUnlocked(unseenCreatureIds(visits));
  markRevealPlayed();

  return new Promise((resolve) => {
    unlockAudio();
    playRustle();

    const overlay = document.createElement("div");
    overlay.className = "reveal-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "New visitors");

    overlay.innerHTML = `
      <div class="reveal-stage">
        <p class="reveal-whisper">Something rustled in the grass...</p>
        <div class="reveal-seq" aria-live="polite"></div>
        <div class="reveal-progress" aria-hidden="true"></div>
        <div class="reveal-actions">
          <button type="button" class="reveal-flex-btn" hidden>COPY FLEX</button>
          <button type="button" class="reveal-dismiss">Tap for next</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    const seq = overlay.querySelector(".reveal-seq") as HTMLElement;
    const progress = overlay.querySelector(".reveal-progress") as HTMLElement;
    const dismissBtn = overlay.querySelector(".reveal-dismiss") as HTMLButtonElement;
    const flexBtn = overlay.querySelector(".reveal-flex-btn") as HTMLButtonElement;

    let index = 0;
    let settled = false;
    let autoTimer = 0;
    let flexText = "";
    const CARD_MS = 2200;
    const SPECIAL_MS = 4200;

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(autoTimer);
      overlay.classList.add("reveal-overlay--out");
      window.setTimeout(() => {
        overlay.remove();
        resolve();
      }, 320);
    };

    const wireFlexCopy = (text: string) => {
      flexText = text;
      flexBtn.hidden = false;
      flexBtn.textContent = "COPY FLEX";
      flexBtn.classList.remove("reveal-flex-btn--done");
    };

    const hideFlexCopy = () => {
      flexText = "";
      flexBtn.hidden = true;
      flexBtn.textContent = "COPY FLEX";
      flexBtn.classList.remove("reveal-flex-btn--done");
    };

    const showCard = (i: number) => {
      const creature = creatures[i];
      if (!creature) {
        finish();
        return;
      }
      const special =
        isSpecialRarity(creature.rarity) || creature.isOneOfOne;
      const nights = streak > 0 ? streak : 1;

      if (special) {
        // After flip: polaroid frame with flex caption + COPY FLEX.
        seq.innerHTML = `
          <div class="reveal-card reveal-card--solo reveal-card--special reveal-card--polaroid">
            <div class="reveal-card-inner">
              <div class="polaroid-frame">
                <div class="polaroid-photo">
                  <div class="reveal-sparkles" aria-hidden="true"></div>
                  <div class="reveal-art">${creatureSvg(creature, "lg")}</div>
                </div>
                <div class="polaroid-meta">
                  <div class="reveal-name">${escapeHtml(creature.name)}</div>
                  <div class="reveal-rarity rarity-${creature.rarity}">${rarityLabel(creature.rarity)}</div>
                  <div class="polaroid-caught">Caught in my garden · streak ${nights}</div>
                </div>
              </div>
            </div>
          </div>
        `;
        wireFlexCopy(buildRareFlexText(creature.name, nights));
      } else {
        hideFlexCopy();
        seq.innerHTML = `
          <div class="reveal-card reveal-card--solo">
            <div class="reveal-card-inner">
              <div class="reveal-card-face reveal-card-front">
                <div class="reveal-art">${creatureSvg(creature, "lg")}</div>
                <div class="reveal-name">${escapeHtml(creature.name)}</div>
                <div class="reveal-rarity rarity-${creature.rarity}">${rarityLabel(creature.rarity)}</div>
              </div>
            </div>
          </div>
        `;
      }

      progress.innerHTML = creatures
        .map((_, di) => `<span class="reveal-dot ${di === i ? "reveal-dot--on" : di < i ? "reveal-dot--done" : ""}"></span>`)
        .join("");
      progress.setAttribute("aria-label", `${i + 1} of ${creatures.length}`);
      dismissBtn.textContent = i < creatures.length - 1 ? "Tap for next" : "Tap to continue";

      playChime();
      if (special) playSparkle();

      window.clearTimeout(autoTimer);
      autoTimer = window.setTimeout(() => advance(), special ? SPECIAL_MS : CARD_MS);
    };

    const advance = () => {
      if (settled) return;
      if (index >= creatures.length - 1) {
        finish();
        return;
      }
      index += 1;
      showCard(index);
    };

    // Whisper, then first card.
    window.setTimeout(() => {
      overlay.classList.add("reveal-overlay--ready");
      showCard(0);
    }, 650);

    flexBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!flexText) return;
      void shareToFeedOrClipboard(flexText).then((result) => {
        if (result === "posted") {
          flexBtn.textContent = "POSTED!";
          flexBtn.classList.add("reveal-flex-btn--done");
        } else if (result === "copied") {
          flexBtn.textContent = "COPIED!";
          flexBtn.classList.add("reveal-flex-btn--done");
        } else {
          flexBtn.textContent = "SHARE FAILED";
          flexBtn.classList.remove("reveal-flex-btn--done");
        }
        window.clearTimeout(autoTimer);
        autoTimer = window.setTimeout(() => advance(), 900);
      });
    });

    dismissBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (index >= creatures.length - 1) finish();
      else advance();
    });
    overlay.addEventListener("click", (e) => {
      const t = e.target as HTMLElement | null;
      if (t === dismissBtn || t === flexBtn || t?.closest?.(".reveal-flex-btn")) return;
      if (!overlay.classList.contains("reveal-overlay--ready")) return;
      if (index >= creatures.length - 1) finish();
      else advance();
    });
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
  return escapeHtml(s).replace(/'/g, "&#39;");
}
