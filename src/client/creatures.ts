/**
 * Creature SVG art + visit reveal helpers (spec §9).
 * Grid/detail cells use pure DOM SVG silhouettes (readable at small size).
 * Rich sheet art lives at assets/art/creatures-sheet.png for headers/splash.
 * No Phaser, no emoji.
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

/**
 * Full-screen sequential visit reveal: one creature card at a time with
 * rarity sparkle. Plays once per page load (session flag).
 */
export function playVisitReveal(visits: VisitEvent[]): Promise<void> {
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
        <button type="button" class="reveal-dismiss">Tap for next</button>
      </div>
    `;

    document.body.appendChild(overlay);
    const seq = overlay.querySelector(".reveal-seq") as HTMLElement;
    const progress = overlay.querySelector(".reveal-progress") as HTMLElement;
    const dismissBtn = overlay.querySelector(".reveal-dismiss") as HTMLButtonElement;

    let index = 0;
    let settled = false;
    let autoTimer = 0;
    const CARD_MS = 1800;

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

    const showCard = (i: number) => {
      const creature = creatures[i];
      if (!creature) {
        finish();
        return;
      }
      const special = isSpecialRarity(creature.rarity);
      seq.innerHTML = `
        <div class="reveal-card reveal-card--solo ${special ? "reveal-card--special" : ""}">
          <div class="reveal-card-inner">
            <div class="reveal-card-face reveal-card-front">
              ${special ? `<div class="reveal-sparkles" aria-hidden="true"></div>` : ""}
              <div class="reveal-art">${creatureSvg(creature, "lg")}</div>
              <div class="reveal-name">${escapeHtml(creature.name)}</div>
              <div class="reveal-rarity rarity-${creature.rarity}">${rarityLabel(creature.rarity)}</div>
            </div>
          </div>
        </div>
      `;
      progress.innerHTML = creatures
        .map((_, di) => `<span class="reveal-dot ${di === i ? "reveal-dot--on" : di < i ? "reveal-dot--done" : ""}"></span>`)
        .join("");
      progress.setAttribute("aria-label", `${i + 1} of ${creatures.length}`);
      dismissBtn.textContent = i < creatures.length - 1 ? "Tap for next" : "Tap to continue";

      playChime();
      if (special) playSparkle();

      window.clearTimeout(autoTimer);
      autoTimer = window.setTimeout(() => advance(), CARD_MS);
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

    dismissBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (index >= creatures.length - 1) finish();
      else advance();
    });
    overlay.addEventListener("click", (e) => {
      if (e.target === dismissBtn) return;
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
