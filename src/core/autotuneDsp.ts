/**
 * Carrasco Auto-Tune Pro — pure DSP.
 *
 * No DOM and no Web Audio objects in here, so the exact same code runs inside the
 * live ScriptProcessor, the offline bounce path and unit tests.
 *
 * Signal flow per block:
 *   mono analysis ring -> YIN pitch detector -> nearest note of the chosen key/scale
 *   (with hysteresis) -> retune-speed smoothing of the correction (cents)
 *   -> two-tap delay-line pitch shifter with a per-sample ratio ramp.
 */

export const AUTOTUNE_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export interface AutoTuneScaleDef {
  id: string;
  name: string;
  nameAr: string;
  /** Semitone offsets from the key root. Fractional values are quarter-tones (maqam). */
  degrees: number[];
}

export const AUTOTUNE_SCALES: AutoTuneScaleDef[] = [
  { id: 'chromatic', name: 'Chromatic', nameAr: 'كروماتيك (كل النغمات)', degrees: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { id: 'major', name: 'Major', nameAr: 'ماجور', degrees: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'minor', name: 'Minor', nameAr: 'مينور', degrees: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'harmonic-minor', name: 'Harmonic Minor', nameAr: 'هارمونيك مينور (نهاوند)', degrees: [0, 2, 3, 5, 7, 8, 11] },
  { id: 'dorian', name: 'Dorian', nameAr: 'دوريان', degrees: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'pentatonic-minor', name: 'Minor Pentatonic', nameAr: 'بنتاتونيك مينور', degrees: [0, 3, 5, 7, 10] },
  { id: 'pentatonic-major', name: 'Major Pentatonic', nameAr: 'بنتاتونيك ماجور', degrees: [0, 2, 4, 7, 9] },
  { id: 'hijaz', name: 'Hijaz', nameAr: 'حجاز', degrees: [0, 1, 4, 5, 7, 8, 10] },
  { id: 'kurd', name: 'Kurd', nameAr: 'كرد', degrees: [0, 1, 3, 5, 7, 8, 10] },
  { id: 'bayati', name: 'Bayati (quarter-tone)', nameAr: 'بياتي (ربع تون)', degrees: [0, 1.5, 3, 5, 7, 8, 10] },
  { id: 'rast', name: 'Rast (quarter-tone)', nameAr: 'راست (ربع تون)', degrees: [0, 2, 3.5, 5, 7, 9, 10.5] },
];

export interface AutoTuneParams {
  /** Key root pitch class, 0 = C ... 11 = B */
  key: number;
  /** Index into AUTOTUNE_SCALES */
  scale: number;
  /** Retune speed in ms. 0 = instant (hard "robot" tune). */
  retune: number;
  /** 0..100, keeps natural wobble / vibrato for small deviations */
  humanize: number;
  /** 0..100, how much of the correction is applied */
  amount: number;
  /** Extra transpose in semitones */
  transpose: number;
  /** 0..100 wet mix */
  mix: number;
  /** Bit per pitch class (C = bit 0): a set bit means "never tune to this note" */
  noteMask: number;
  /** Index into AUTOTUNE_INPUTS */
  input: number;
  /** Index into AUTOTUNE_PATTERNS (0 = off) */
  pattern: number;
  /** Index into AUTOTUNE_RATES */
  rate: number;
}

export const AUTOTUNE_INPUTS = [
  { name: 'Any', nameAr: 'تلقائي', fMin: 70, fMax: 1000 },
  { name: 'Male', nameAr: 'رجالي', fMin: 70, fMax: 420 },
  { name: 'Female', nameAr: 'حريمي', fMin: 140, fMax: 900 },
  { name: 'Instrument', nameAr: 'آلة', fMin: 70, fMax: 1200 },
] as const;

/** Rhythmic note patterns, written as steps up the chosen scale. 'oct' is one octave. */
export const AUTOTUNE_PATTERNS: Array<{ name: string; nameAr: string; steps: Array<number | 'oct'> }> = [
  { name: 'Off', nameAr: 'بدون', steps: [] },
  { name: 'Trill', nameAr: 'تريل', steps: [0, 1] },
  { name: 'Third', nameAr: 'تالتة', steps: [0, 2] },
  { name: 'Climb', nameAr: 'طلوع', steps: [0, 1, 2, 3] },
  { name: 'Octave', nameAr: 'أوكتاف', steps: [0, 'oct'] },
];

/** Step length of a pattern, in beats. */
export const AUTOTUNE_RATES = [
  { name: '1/4', beats: 1 },
  { name: '1/8', beats: 0.5 },
  { name: '1/16', beats: 0.25 },
];

export const AUTOTUNE_DEFAULTS: AutoTuneParams = {
  key: 0,
  scale: 0,
  retune: 25,
  humanize: 20,
  amount: 100,
  transpose: 0,
  mix: 100,
  noteMask: 0,
  input: 0,
  pattern: 0,
  rate: 1,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function readAutoTuneParams(p: Record<string, number> | undefined): AutoTuneParams {
  const src = p ?? {};
  const pick = (k: keyof AutoTuneParams): number => {
    const v = src[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : AUTOTUNE_DEFAULTS[k];
  };
  return {
    key: clamp(Math.round(pick('key')), 0, 11),
    scale: clamp(Math.round(pick('scale')), 0, AUTOTUNE_SCALES.length - 1),
    retune: clamp(pick('retune'), 0, 400),
    humanize: clamp(pick('humanize'), 0, 100),
    amount: clamp(pick('amount'), 0, 100),
    transpose: clamp(pick('transpose'), -12, 12),
    mix: clamp(pick('mix'), 0, 100),
    noteMask: clamp(Math.round(pick('noteMask')), 0, 4095),
    input: clamp(Math.round(pick('input')), 0, AUTOTUNE_INPUTS.length - 1),
    pattern: clamp(Math.round(pick('pattern')), 0, AUTOTUNE_PATTERNS.length - 1),
    rate: clamp(Math.round(pick('rate')), 0, AUTOTUNE_RATES.length - 1),
  };
}

/** Pitch classes (0..12, may be fractional) allowed by key + scale, sorted. */
export function scalePitchClasses(keyRoot: number, scaleIndex: number): number[] {
  const sc = AUTOTUNE_SCALES[clamp(Math.round(scaleIndex), 0, AUTOTUNE_SCALES.length - 1)];
  const root = ((Math.round(keyRoot) % 12) + 12) % 12;
  return sc.degrees.map((d) => (((root + d) % 12) + 12) % 12).sort((a, b) => a - b);
}

/** Scale notes minus the ones the singer switched off. Switching everything off is ignored. */
export function allowedPitchClasses(keyRoot: number, scaleIndex: number, noteMask: number): number[] {
  const all = scalePitchClasses(keyRoot, scaleIndex);
  const kept = all.filter((pc) => !(noteMask & (1 << Math.floor(pc))));
  return kept.length > 0 ? kept : all;
}

/** Semitones from `targetMidi` to the note `step` places up the scale. */
export function patternOffset(targetMidi: number, pcs: number[], step: number | 'oct'): number {
  if (step === 'oct') return 12;
  const base = Math.floor(targetMidi / 12) * 12;
  const notes = [-12, 0, 12, 24].flatMap((o) => pcs.map((pc) => base + o + pc)).sort((a, b) => a - b);
  const at = notes.findIndex((m) => m >= targetMidi - 1e-6);
  return (notes[at + step] ?? targetMidi) - targetMidi;
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

/**
 * Nearest note of the scale (as a fractional MIDI number).
 * `heldMidi` + `hysteresisCents` stop the target from flickering between two notes
 * when the singer sits right between them.
 */
export function nearestScaleMidi(
  midiFloat: number,
  pitchClasses: number[],
  heldMidi: number | null,
  hysteresisCents: number
): number {
  const base = Math.floor(midiFloat / 12) * 12;
  let best = midiFloat;
  let bestDist = Infinity;
  for (let oct = -12; oct <= 12; oct += 12) {
    for (const pc of pitchClasses) {
      const m = base + oct + pc;
      const d = Math.abs(m - midiFloat);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
  }
  if (heldMidi !== null && Math.abs(heldMidi - best) > 1e-6) {
    const heldDistCents = Math.abs(heldMidi - midiFloat) * 100;
    if (heldDistCents <= bestDist * 100 + hysteresisCents) return heldMidi;
  }
  return best;
}

export interface YinResult {
  hz: number;
  confidence: number;
}

/**
 * YIN fundamental-frequency estimator (de Cheveigné & Kawahara, 2002).
 * Works on a 2x decimated copy to stay cheap on phones.
 */
export function yinDetect(
  samples: Float32Array,
  sampleRate: number,
  fMin = 70,
  fMax = 1000,
  threshold = 0.15
): YinResult | null {
  const n = samples.length;
  if (n < 512) return null;

  let energy = 0;
  for (let i = 0; i < n; i++) energy += samples[i] * samples[i];
  if (Math.sqrt(energy / n) < 0.006) return null;

  const half = Math.floor(n / 2);
  const d = new Float32Array(half);
  for (let i = 0; i < half; i++) d[i] = 0.5 * (samples[2 * i] + samples[2 * i + 1]);
  const fs = sampleRate / 2;

  const tauMax = Math.min(Math.floor(fs / fMin), half - 64);
  const tauMin = Math.max(2, Math.floor(fs / fMax));
  const w = Math.min(512, half - tauMax - 1);
  if (w < 128 || tauMax <= tauMin + 2) return null;

  const diff = new Float32Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1 && tau + w <= half; tau++) {
    let sum = 0;
    for (let j = 0; j < w; j++) {
      const delta = d[j] - d[j + tau];
      sum += delta * delta;
    }
    diff[tau] = sum;
  }

  const cmnd = new Float32Array(tauMax + 2);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    running += diff[tau];
    cmnd[tau] = running > 1e-12 ? (diff[tau] * tau) / running : 1;
  }

  let tauEst = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (cmnd[tau] < threshold) {
      while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
      tauEst = tau;
      break;
    }
  }
  if (tauEst < 0) {
    let minVal = Infinity;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (cmnd[tau] < minVal) {
        minVal = cmnd[tau];
        tauEst = tau;
      }
    }
    if (tauEst < 0 || minVal > 0.35) return null;
  }

  let refined = tauEst;
  if (tauEst > 1 && tauEst < tauMax) {
    const s0 = cmnd[tauEst - 1];
    const s1 = cmnd[tauEst];
    const s2 = cmnd[tauEst + 1];
    const den = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(den) > 1e-9) refined = tauEst + clamp((s2 - s0) / den, -0.5, 0.5);
  }
  if (refined <= 0) return null;
  return { hz: fs / refined, confidence: clamp(1 - cmnd[tauEst], 0, 1) };
}

export interface AutoTuneTelemetry {
  /** Detected input pitch (Hz), 0 when unvoiced */
  hz: number;
  /** Note the voice is being pulled to (Hz), 0 when unvoiced */
  targetHz: number;
  /** Resulting output pitch (Hz), 0 when unvoiced */
  outHz: number;
  confidence: number;
  voiced: boolean;
  /** Smoothed correction currently applied (cents) */
  correctionCents: number;
  updatedAt: number;
}

const telemetryStore = new Map<string, AutoTuneTelemetry>();

export function getAutoTuneTelemetry(effectId: string): AutoTuneTelemetry | undefined {
  return telemetryStore.get(effectId);
}

export function clearAutoTuneTelemetry(effectId: string): void {
  telemetryStore.delete(effectId);
}

const ANALYSIS_WINDOW = 2048;
const RING_SIZE = 8192;

export interface AutoTuneState {
  sampleRate: number;
  analysisRing: Float32Array;
  analysisPos: number;
  analysisFill: number;
  scratch: Float32Array;
  shiftRingL: Float32Array;
  shiftRingR: Float32Array;
  shiftWrite: number;
  phaseA: number;
  phaseB: number;
  grain: number;
  correctionCents: number;
  heldMidi: number | null;
  unvoicedBlocks: number;
  ratioPrev: number;
  lastHz: number;
  scaleSignature: string;
  /** Samples processed so far: the clock for rhythmic patterns */
  elapsed: number;
}

export function createAutoTuneState(sampleRate: number): AutoTuneState {
  const sr = Math.max(8000, sampleRate || 48000);
  return {
    sampleRate: sr,
    analysisRing: new Float32Array(RING_SIZE),
    analysisPos: 0,
    analysisFill: 0,
    scratch: new Float32Array(ANALYSIS_WINDOW),
    shiftRingL: new Float32Array(4096),
    shiftRingR: new Float32Array(4096),
    shiftWrite: 0,
    phaseA: 0,
    phaseB: 0.5,
    grain: clamp(Math.round(sr * 0.022), 512, 1536),
    correctionCents: 0,
    heldMidi: null,
    unvoicedBlocks: 0,
    ratioPrev: 1,
    lastHz: 0,
    scaleSignature: '',
    elapsed: 0,
  };
}

function readRing(buf: Float32Array, pos: number): number {
  const len = buf.length;
  const wrapped = ((pos % len) + len) % len;
  const i0 = Math.floor(wrapped);
  const i1 = (i0 + 1) % len;
  const frac = wrapped - i0;
  return buf[i0] * (1 - frac) + buf[i1] * frac;
}

function shiftBlock(
  st: AutoTuneState,
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  ratioStart: number,
  ratioEnd: number,
  wet: number
): void {
  const size = st.shiftRingL.length;
  const n = inL.length;
  const dry = 1 - wet;
  for (let i = 0; i < n; i++) {
    const xL = inL[i];
    const xR = inR[i] ?? xL;
    st.shiftRingL[st.shiftWrite] = xL;
    st.shiftRingR[st.shiftWrite] = xR;

    const ratio = ratioStart + ((ratioEnd - ratioStart) * i) / Math.max(1, n);
    const phaseStep = (1 - ratio) / st.grain;

    const delayA = st.phaseA * st.grain;
    const delayB = st.phaseB * st.grain;
    const wA = 0.5 * (1 - Math.cos(2 * Math.PI * st.phaseA));
    const wB = 0.5 * (1 - Math.cos(2 * Math.PI * st.phaseB));
    const wSum = Math.max(1e-6, wA + wB);
    const posA = st.shiftWrite - delayA - 16;
    const posB = st.shiftWrite - delayB - 16;

    const sL = (readRing(st.shiftRingL, posA) * wA + readRing(st.shiftRingL, posB) * wB) / wSum;
    const sR = (readRing(st.shiftRingR, posA) * wA + readRing(st.shiftRingR, posB) * wB) / wSum;

    outL[i] = xL * dry + sL * wet;
    outR[i] = xR * dry + sR * wet;

    st.shiftWrite = (st.shiftWrite + 1) % size;
    st.phaseA = (st.phaseA + phaseStep + 1) % 1;
    st.phaseB = (st.phaseB + phaseStep + 1) % 1;
  }
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Process one block. `inL/inR` and `outL/outR` must have the same length.
 * Pass `effectId` to publish live telemetry for the plugin UI.
 */
export function processAutoTuneStereo(
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  params: AutoTuneParams,
  st: AutoTuneState,
  effectId?: string,
  bpm = 120
): AutoTuneTelemetry {
  const n = inL.length;
  const sr = st.sampleRate;
  const hopSec = n / sr;

  // 1) feed mono analysis ring
  for (let i = 0; i < n; i++) {
    const m = 0.5 * (inL[i] + (inR[i] ?? inL[i]));
    st.analysisRing[st.analysisPos] = m;
    st.analysisPos = (st.analysisPos + 1) % RING_SIZE;
  }
  st.analysisFill = Math.min(RING_SIZE, st.analysisFill + n);

  // 2) detect pitch on the newest 2048 samples
  let detected: YinResult | null = null;
  if (st.analysisFill >= ANALYSIS_WINDOW) {
    const start = (st.analysisPos - ANALYSIS_WINDOW + RING_SIZE) % RING_SIZE;
    for (let i = 0; i < ANALYSIS_WINDOW; i++) st.scratch[i] = st.analysisRing[(start + i) % RING_SIZE];
    const range = AUTOTUNE_INPUTS[params.input];
    detected = yinDetect(st.scratch, sr, range.fMin, range.fMax);
  }
  const voiced = detected !== null && detected.confidence >= 0.72 && detected.hz > 60 && detected.hz < 1250;

  // 3) scale / hysteresis bookkeeping
  const signature = `${params.key}:${params.scale}:${params.noteMask}`;
  if (signature !== st.scaleSignature) {
    st.scaleSignature = signature;
    st.heldMidi = null;
  }
  const pcs = allowedPitchClasses(params.key, params.scale, params.noteMask);

  let targetCorrection = 0;
  let targetHz = 0;
  let detectedHz = 0;
  if (voiced && detected) {
    st.unvoicedBlocks = 0;
    detectedHz = detected.hz;
    st.lastHz = detectedHz;
    const midiFloat = hzToMidi(detectedHz);
    const targetMidi = nearestScaleMidi(midiFloat, pcs, st.heldMidi, 30);
    st.heldMidi = targetMidi;
    targetHz = midiToHz(targetMidi);

    const errCents = clamp((targetMidi - midiFloat) * 100, -600, 600);
    // Humanize: keep part of the natural wobble when the error is small
    const hum = params.humanize / 100;
    const keep = hum * 0.65 * clamp(1 - Math.abs(errCents) / 60, 0, 1);
    targetCorrection = errCents * (1 - keep) * (params.amount / 100);
  } else {
    st.unvoicedBlocks += 1;
    if (st.unvoicedBlocks > 6) st.heldMidi = null;
  }

  // 4) retune speed: first-order smoothing of the correction (cents)
  let alpha: number;
  if (voiced) {
    const tauMs = params.retune * (1 + 2 * (params.humanize / 100));
    alpha = tauMs <= 0.5 ? 1 : 1 - Math.exp(-(hopSec * 1000) / tauMs);
  } else {
    // short gaps: hold; longer gaps (consonants/silence): relax back to 0 correction
    alpha = st.unvoicedBlocks <= 3 ? 0 : 1 - Math.exp(-hopSec / 0.09);
  }
  st.correctionCents += alpha * (targetCorrection - st.correctionCents);
  if (!Number.isFinite(st.correctionCents)) st.correctionCents = 0;

  // 5) ratio ramp across the block and shift
  const steps = AUTOTUNE_PATTERNS[params.pattern].steps;
  let jump = 0;
  if (steps.length > 0 && voiced && st.heldMidi !== null) {
    const beat = ((st.elapsed / sr) * bpm) / 60;
    const index = Math.floor(beat / AUTOTUNE_RATES[params.rate].beats) % steps.length;
    jump = patternOffset(st.heldMidi, pcs, steps[index]);
    targetHz = midiToHz(st.heldMidi + jump);
  }
  st.elapsed += n;
  const totalCents = st.correctionCents + (params.transpose + jump) * 100;
  const ratioTarget = clamp(Math.pow(2, totalCents / 1200), 0.5, 2);
  const wet = params.mix / 100;
  shiftBlock(st, inL, inR, outL, outR, st.ratioPrev, ratioTarget, wet);
  st.ratioPrev = ratioTarget;

  const tele: AutoTuneTelemetry = {
    hz: detectedHz,
    targetHz,
    outHz: detectedHz > 0 ? detectedHz * ratioTarget : 0,
    confidence: detected ? detected.confidence : 0,
    voiced,
    correctionCents: st.correctionCents,
    updatedAt: nowMs(),
  };
  if (effectId) telemetryStore.set(effectId, tele);
  return tele;
}
