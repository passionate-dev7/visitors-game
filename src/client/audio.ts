/**
 * Tiny procedural Web Audio for VISITORS (garden ticks, no asset files).
 * Safe no-ops if AudioContext is blocked or unavailable.
 */

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    if (typeof window === "undefined") return null;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
    return ctx;
  } catch {
    return null;
  }
}

/** Call from first user gesture so later autoplay chimes are allowed. */
export function unlockAudio(): void {
  getCtx();
}

function playTone(
  freq: number,
  dur: number,
  type: OscillatorType = "sine",
  gain = 0.08,
  when = 0
): void {
  const ac = getCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime + when;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  } catch {
    // ignore
  }
}

function noiseBurst(dur: number, gain: number, filterFreq: number): void {
  const ac = getCtx();
  if (!ac) return;
  try {
    const n = Math.floor(ac.sampleRate * dur);
    const buffer = ac.createBuffer(1, n, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    }
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = filterFreq;
    filter.Q.value = 0.8;
    const g = ac.createGain();
    g.gain.value = gain;
    src.connect(filter);
    filter.connect(g);
    g.connect(ac.destination);
    src.start();
  } catch {
    // ignore
  }
}

/** Soft grass rustle for visit reveal open. */
export function playRustle(): void {
  noiseBurst(0.14, 0.045, 1800);
  noiseBurst(0.1, 0.03, 900);
}

/** Soft major-third chime when a reveal card lands. */
export function playChime(): void {
  playTone(523.25, 0.22, "sine", 0.07);
  playTone(659.25, 0.28, "sine", 0.055, 0.04);
}

/** High sparkle for rare / migratory cards. */
export function playSparkle(): void {
  playTone(1318.5, 0.12, "triangle", 0.05);
  playTone(1760, 0.16, "triangle", 0.04, 0.05);
  playTone(2093, 0.1, "triangle", 0.03, 0.1);
}

/** Short low tick for bait / tab select. */
export function playSelect(): void {
  playTone(220, 0.06, "square", 0.035);
  playTone(330, 0.05, "sine", 0.03, 0.03);
}

/** Two-note success when bait locks in. */
export function playSuccess(): void {
  playTone(392, 0.12, "sine", 0.06);
  playTone(523.25, 0.18, "sine", 0.07, 0.1);
}
