/**
 * VISITORS reward math: stars, garden points, nightly mission tiers.
 */

export type VisitMissionId = "bait" | "photo" | "rares" | "visit";

export interface VisitMission {
  id: VisitMissionId;
  label: string;
  blurb: string;
}

export const VISIT_MISSIONS: readonly VisitMission[] = [
  { id: "bait", label: "SET BAIT", blurb: "Place tonight's lure" },
  { id: "photo", label: "SNAP 1", blurb: "Photograph any visitor" },
  { id: "rares", label: "RARE HUNT", blurb: "Photograph 2 rares" },
  { id: "visit", label: "NEIGHBOR", blurb: "Peek a friend's garden" },
] as const;

export function photoStars(opts: {
  rarity: "common" | "uncommon" | "rare" | "migratory" | string;
  justUnlocked?: boolean;
}): number {
  if (opts.rarity === "migratory") return 3;
  if (opts.rarity === "rare") return 3;
  if (opts.rarity === "uncommon") return 2;
  if (opts.justUnlocked) return 2;
  return 1;
}

export function photoPoints(opts: {
  rarity: string;
  stars: number;
  stillBonus?: number;
}): number {
  const rarityBase =
    opts.rarity === "migratory" ? 400 : opts.rarity === "rare" ? 280 : opts.rarity === "uncommon" ? 140 : 60;
  return rarityBase + opts.stars * 40 + Math.round((opts.stillBonus ?? 1) * 30);
}

export function starGlyphs(stars: number): string {
  const s = Math.max(0, Math.min(3, Math.round(stars)));
  return "★".repeat(s) + "☆".repeat(3 - s);
}

const MISSION_KEY = "visitors:missionsToday";

function dayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export type MissionProgress = Record<VisitMissionId, boolean>;

type Kv = { getItem(k: string): string | null; setItem(k: string, v: string): void };

function storage(): Kv | null {
  try {
    const g = globalThis as unknown as { localStorage?: Kv };
    return g.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadMissionProgress(): MissionProgress {
  const empty: MissionProgress = { bait: false, photo: false, rares: false, visit: false };
  try {
    const raw = storage()?.getItem(MISSION_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as { day?: string; done?: Partial<MissionProgress> };
    if (parsed.day !== dayKey()) return empty;
    return { ...empty, ...(parsed.done ?? {}) };
  } catch {
    return empty;
  }
}

export function markMission(id: VisitMissionId): MissionProgress {
  const cur = loadMissionProgress();
  cur[id] = true;
  try {
    storage()?.setItem(MISSION_KEY, JSON.stringify({ day: dayKey(), done: cur }));
  } catch {
    /* ignore */
  }
  return cur;
}
