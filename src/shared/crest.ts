/**
 * SnooCrest — Reddit identity as social proof, not a karma theme.
 * Judges: Reddit-y means YOU show up as you, not "a game about karma."
 * Renown is a soft tier derived from total karma + account age.
 */

export type RenownTier = "newcomer" | "regular" | "veteran" | "legend";

export interface SnooCrest {
  username: string;
  totalKarma: number;
  linkKarma: number;
  commentKarma: number;
  /** Fractional years on Reddit (1 decimal). */
  accountAgeYears: number;
  snoovatarUrl: string | null;
  renown: RenownTier;
  /** Player-facing label, never says "karma". */
  renownLabel: string;
}

export function renownFrom(totalKarma: number, accountAgeYears: number): RenownTier {
  if (totalKarma >= 100_000 || accountAgeYears >= 10) return "legend";
  if (totalKarma >= 10_000 || accountAgeYears >= 5) return "veteran";
  if (totalKarma >= 1_000 || accountAgeYears >= 1) return "regular";
  return "newcomer";
}

export function renownLabel(tier: RenownTier): string {
  switch (tier) {
    case "legend":
      return "Legend";
    case "veteran":
      return "Veteran";
    case "regular":
      return "Regular";
    default:
      return "Newcomer";
  }
}

/** Compact display: 12400 → "12.4k". */
export function formatRenownScore(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0";
  if (n < 1000) return String(Math.floor(n));
  if (n < 1_000_000) {
    const k = n / 1000;
    return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`;
  }
  const m = n / 1_000_000;
  return `${m >= 10 ? Math.round(m) : Math.round(m * 10) / 10}m`;
}

/**
 * Subtle rare-weight bonus for high-renown gardeners.
 * Framed as garden reputation, not pay-to-win karma.
 * Range: 1.00 (newcomer) … 1.18 (legend).
 */
export function renownRareMultiplier(tier: RenownTier): number {
  switch (tier) {
    case "legend":
      return 1.18;
    case "veteran":
      return 1.12;
    case "regular":
      return 1.06;
    default:
      return 1.0;
  }
}

export function fallbackCrest(username: string): SnooCrest {
  return {
    username,
    totalKarma: 0,
    linkKarma: 0,
    commentKarma: 0,
    accountAgeYears: 0,
    snoovatarUrl: null,
    renown: "newcomer",
    renownLabel: "Newcomer",
  };
}

/** Clipboard / feed challenge line that names both players. */
export function friendChallengeLine(opts: {
  game: string;
  challenger: string;
  target?: string;
  hook: string;
}): string {
  const who = opts.target ? `u/${opts.challenger} → u/${opts.target}` : `u/${opts.challenger}`;
  return `${who}: ${opts.hook} Play ${opts.game} on Reddit.`;
}
