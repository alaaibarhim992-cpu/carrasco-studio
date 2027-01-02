import { normalizeInsertChain } from './effectChainLogic';
import { MIXER_BUS_ORDER } from './mixerLogic';
import { resolveInstrumentId } from './instruments/registry';
import { cloneLaneVoiceSpec } from './instruments/drumKitVoices';
import {
  AutomationPoint,
  BusId,
  Clip,
  DrumLane,
  EffectInstance,
  MidiNote,
  Pattern,
  ProjectState,
  StepCell,
  Track,
} from './types';

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  return 20 * Math.log10(Math.max(1e-6, Math.abs(gain)));
}

export function computeStereoCorrelation(left: Float32Array, right: Float32Array): number {
  const len = Math.min(left.length, right.length);
  if (len === 0) return 1;
  let sumLR = 0;
  let sumL2 = 0;
  let sumR2 = 0;
  for (let i = 0; i < len; i++) {
    const l = left[i];
    const r = right[i];
    sumLR += l * r;
    sumL2 += l * l;
    sumR2 += r * r;
  }
  const denom = Math.sqrt(sumL2 * sumR2);
  if (denom < 1e-12) return 1;
  return Math.max(-1, Math.min(1, Number((sumLR / denom).toFixed(4))));
}

export function applyMidSideWidth(
  left: Float32Array,
  right: Float32Array,
  widthPct: number,
  balance = 0,
  monoCheck = false
): { left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> } {
  const len = Math.min(left.length, right.length);
  const outL = new Float32Array(new ArrayBuffer(len * 4));
  const outR = new Float32Array(new ArrayBuffer(len * 4));
  const widthScale = monoCheck ? 0 : Math.max(0, Math.min(2.5, widthPct / 100));
  const bal = Math.max(-1, Math.min(1, balance / 100));
  const lGain = bal > 0 ? 1 - bal * 0.65 : 1;
  const rGain = bal < 0 ? 1 + bal * 0.65 : 1;

  for (let i = 0; i < len; i++) {
    const mid = 0.5 * (left[i] + right[i]);
    const side = 0.5 * (left[i] - right[i]) * widthScale;
    outL[i] = (mid + side) * lGain;
    outR[i] = (mid - side) * rGain;
  }
  return { left: outL, right: outR };
}

export function computeFormantShiftFreqs(shiftSemitones: number): [number, number, number] {
  const ratio = Math.pow(2, Math.max(-24, Math.min(24, shiftSemitones)) / 12);
  return [
    Math.round(Math.max(180, Math.min(2400, 550 * ratio))),
    Math.round(Math.max(500, Math.min(5500, 1550 * ratio))),
    Math.round(Math.max(1100, Math.min(9000, 2650 * ratio))),
  ];
}

export interface Eq8BandConfig {
  index: number;
  freq: number;
  gain: number;
  q: number;
  type: BiquadFilterType;
  typeCode: number;
  enabled: boolean;
}

const EQ8_TYPE_LIST: BiquadFilterType[] = ['highpass', 'lowshelf', 'peaking', 'highshelf', 'lowpass'];
const EQ8_DEFAULT_FREQS = [35, 80, 250, 1000, 2800, 5500, 12000, 16000];
const EQ8_DEFAULT_TYPES = [0, 1, 2, 2, 2, 2, 3, 4];
const EQ8_DEFAULT_QS = [0.71, 0.71, 1.2, 1.2, 1.2, 1.2, 0.71, 0.71];

export function extractEq8Bands(params: Record<string, number>): Eq8BandConfig[] {
  const bands: Eq8BandConfig[] = [];
  const hasExplicit8 = Object.keys(params).some((k) => /^b[1-8](Freq|Gain|On|Type|Q)$/.test(k));

  for (let i = 1; i <= 8; i++) {
    let freq = params[`b${i}Freq`] ?? EQ8_DEFAULT_FREQS[i - 1];
    let gain = params[`b${i}Gain`] ?? 0;
    const q = Math.max(0.2, Math.min(18, params[`b${i}Q`] ?? EQ8_DEFAULT_QS[i - 1]));
    const rawTypeCode = Math.round(params[`b${i}Type`] ?? EQ8_DEFAULT_TYPES[i - 1]);
    const typeCode = Math.max(0, Math.min(EQ8_TYPE_LIST.length - 1, rawTypeCode));
    const type = EQ8_TYPE_LIST[typeCode] ?? 'peaking';
    const enabled = (params[`b${i}On`] ?? (i === 1 || i === 8 ? (hasExplicit8 ? 0 : 0) : 1)) >= 0.5;

    if (!hasExplicit8) {
      if (i === 2 && params.lowGain !== undefined) gain = params.lowGain;
      if (i === 4) {
        if (params.midFreq !== undefined) freq = params.midFreq;
        if (params.midGain !== undefined) gain = params.midGain;
      }
      if (i === 7 && params.highGain !== undefined) gain = params.highGain;
    }

    bands.push({
      index: i,
      freq: Math.max(20, Math.min(20000, freq)),
      gain: Math.max(-24, Math.min(24, gain)),
      q,
      type,
      typeCode,
      enabled,
    });
  }
  return bands;
}

function biquadMagResponseDb(
  band: Eq8BandConfig,
  freqHz: number,
  sampleRate: number
): number {
  if (!band.enabled) return 0;
  const sr = Math.max(8000, sampleRate || 48000);
  const f0 = Math.max(10, Math.min(sr * 0.49, band.freq));
  const w0 = (2 * Math.PI * f0) / sr;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const A = Math.pow(10, band.gain / 40);
  const Q = Math.max(0.15, band.q);
  const alpha = sinW0 / (2 * Q);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  switch (band.type) {
    case 'peaking': {
      b0 = 1 + alpha * A;
      b1 = -2 * cosW0;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosW0;
      a2 = 1 - alpha / A;
      break;
    }
    case 'lowshelf': {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
      b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = -2 * (A - 1 + (A + 1) * cosW0);
      a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }
    case 'highshelf': {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
      b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = 2 * (A - 1 - (A + 1) * cosW0);
      a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }
    case 'highpass': {
      b0 = (1 + cosW0) / 2;
      b1 = -(1 + cosW0);
      b2 = (1 + cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    case 'lowpass': {
      b0 = (1 - cosW0) / 2;
      b1 = 1 - cosW0;
      b2 = (1 - cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    default:
      return 0;
  }

  const w = (2 * Math.PI * Math.max(1, Math.min(sr * 0.495, freqHz))) / sr;
  const cw1 = Math.cos(-w);
  const sw1 = Math.sin(-w);
  const cw2 = Math.cos(-2 * w);
  const sw2 = Math.sin(-2 * w);

  const numRe = (b0 + b1 * cw1 + b2 * cw2) / a0;
  const numIm = (b1 * sw1 + b2 * sw2) / a0;
  const denRe = (a0 + a1 * cw1 + a2 * cw2) / a0;
  const denIm = (a1 * sw1 + a2 * sw2) / a0;

  const numMag2 = numRe * numRe + numIm * numIm;
  const denMag2 = Math.max(1e-18, denRe * denRe + denIm * denIm);
  return 10 * Math.log10(Math.max(1e-12, numMag2 / denMag2));
}

export function computeEq8TotalResponseDb(
  bands: Eq8BandConfig[],
  freqHz: number,
  sampleRate = 48000
): number {
  let total = 0;
  for (const band of bands) {
    total += biquadMagResponseDb(band, freqHz, sampleRate);
  }
  return total;
}

export function computeCompressorTransferDb(
  inputDb: number,
  thresholdDb: number,
  ratio: number,
  kneeDb: number,
  makeupDb: number
): number {
  const safeRatio = Math.max(1, ratio);
  const knee = Math.max(0, kneeDb);
  let out = inputDb;

  if (knee > 0 && 2 * (inputDb - thresholdDb) > -knee && 2 * (inputDb - thresholdDb) < knee) {
    const x = inputDb - thresholdDb + knee / 2;
    out = inputDb + ((1 / safeRatio - 1) * x * x) / (2 * knee);
  } else if (inputDb > thresholdDb) {
    out = thresholdDb + (inputDb - thresholdDb) / safeRatio;
  }

  return out + makeupDb;
}

export interface DeEsserState {
  hpPrevInL: number;
  hpPrevOutL: number;
  hpPrevInR: number;
  hpPrevOutR: number;
  env: number;
  lastReductionDb: number;
}

export function createDeEsserState(): DeEsserState {
  return {
    hpPrevInL: 0,
    hpPrevOutL: 0,
    hpPrevInR: 0,
    hpPrevOutR: 0,
    env: 0,
    lastReductionDb: 0,
  };
}

export function processDeEsserStereo(
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sampleRate: number,
  freqHz: number,
  thresholdDb: number,
  amountDb: number,
  attackMs: number,
  releaseMs: number,
  state: DeEsserState
): number {
  const sr = Math.max(8000, sampleRate || 48000);
  const rc = 1 / (2 * Math.PI * Math.max(1500, Math.min(14000, freqHz)));
  const dt = 1 / sr;
  const alphaHp = rc / (rc + dt);
  const atk = Math.exp(-1 / (Math.max(0.0005, attackMs / 1000) * sr));
  const rel = Math.exp(-1 / (Math.max(0.005, releaseMs / 1000) * sr));
  const threshLin = dbToGain(thresholdDb);
  const maxAtten = Math.max(0, Math.min(24, amountDb));
  let maxGr = 0;

  for (let i = 0; i < inL.length; i++) {
    const xL = inL[i];
    const xR = inR[i] ?? xL;

    const hpL = alphaHp * (state.hpPrevOutL + xL - state.hpPrevInL);
    state.hpPrevInL = xL;
    state.hpPrevOutL = hpL;

    const hpR = alphaHp * (state.hpPrevOutR + xR - state.hpPrevInR);
    state.hpPrevInR = xR;
    state.hpPrevOutR = hpR;

    const det = Math.max(Math.abs(hpL), Math.abs(hpR));
    if (det > state.env) {
      state.env = atk * state.env + (1 - atk) * det;
    } else {
      state.env = rel * state.env + (1 - rel) * det;
    }

    let gain = 1;
    if (state.env > threshLin && state.env > 1e-6) {
      const overDb = gainToDb(state.env / threshLin);
      const redDb = Math.min(maxAtten, overDb * 0.85);
      gain = dbToGain(-redDb);
      if (redDb > maxGr) maxGr = redDb;
    }

    // Attenuate sibilant high band while preserving low body
    const lowL = xL - hpL;
    const lowR = xR - hpR;
    outL[i] = lowL + hpL * gain;
    outR[i] = lowR + hpR * gain;
  }

  state.lastReductionDb = maxGr;
  return maxGr;
}

export interface LimiterState {
  ringL: Float32Array;
  ringR: Float32Array;
  writeIdx: number;
  env: number;
  prevL: number;
  prevR: number;
  lastReductionDb: number;
}

export function createLimiterState(maxLookaheadSamples = 1024): LimiterState {
  const size = Math.max(64, maxLookaheadSamples);
  return {
    ringL: new Float32Array(size),
    ringR: new Float32Array(size),
    writeIdx: 0,
    env: 1,
    prevL: 0,
    prevR: 0,
    lastReductionDb: 0,
  };
}

export function processLimiterLookaheadStereo(
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sampleRate: number,
  inputGainDb: number,
  thresholdDb: number,
  ceilingDb: number,
  releaseMs: number,
  lookaheadMs: number,
  truePeak: boolean,
  outputGainDb: number,
  state: LimiterState
): number {
  const sr = Math.max(8000, sampleRate || 48000);
  const bufSize = state.ringL.length;
  const inGain = dbToGain(inputGainDb);
  const threshLin = dbToGain(thresholdDb);
  const ceilLin = dbToGain(ceilingDb);
  const outGain = dbToGain(outputGainDb);
  const releaseCoeff = Math.exp(-1 / (Math.max(0.005, releaseMs / 1000) * sr));
  const lookSamples = Math.max(
    0,
    Math.min(bufSize - 1, Math.round((Math.max(0, lookaheadMs) / 1000) * sr))
  );
  const limitRef = Math.min(threshLin, ceilLin);
  const hardCeil = ceilLin * outGain;

  let maxGrDb = 0;
  for (let i = 0; i < inL.length; i++) {
    const sL = inL[i] * inGain;
    const sR = (inR[i] ?? inL[i]) * inGain;

    let peak = Math.max(Math.abs(sL), Math.abs(sR));
    if (truePeak) {
      const midL = 0.5 * (sL + state.prevL);
      const midR = 0.5 * (sR + state.prevR);
      peak = Math.max(peak, Math.abs(midL) * 1.04, Math.abs(midR) * 1.04);
    }
    state.prevL = sL;
    state.prevR = sR;

    state.ringL[state.writeIdx] = sL;
    state.ringR[state.writeIdx] = sR;
    const readIdx = (state.writeIdx - lookSamples + bufSize) % bufSize;
    state.writeIdx = (state.writeIdx + 1) % bufSize;

    const targetGain = peak > limitRef && peak > 1e-6 ? limitRef / peak : 1;
    if (targetGain < state.env) {
      state.env = targetGain;
    } else {
      state.env = releaseCoeff * state.env + (1 - releaseCoeff) * targetGain;
    }

    const dL = state.ringL[readIdx] * state.env * outGain;
    const dR = state.ringR[readIdx] * state.env * outGain;
    outL[i] = Math.max(-hardCeil, Math.min(hardCeil, dL));
    outR[i] = Math.max(-hardCeil, Math.min(hardCeil, dR));

    const grDb = state.env < 0.9999 ? -gainToDb(Math.max(1e-5, state.env)) : 0;
    if (grDb > maxGrDb) maxGrDb = grDb;
  }

  state.lastReductionDb = maxGrDb;
  return maxGrDb;
}

export function makeSaturationTransferCurve(
  distType: number,
  drive: number
): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const mode = Math.round(Math.max(0, Math.min(4, distType)));
  const normDrive = Math.max(0.05, Math.min(1, drive / 100));

  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    if (mode === 0) {
      // Tape Warmth: smooth asymmetric tanh
      const g = 1 + normDrive * 3.5;
      curve[i] = Math.tanh(x * g + 0.08 * normDrive * x * x) / Math.tanh(g);
    } else if (mode === 1) {
      // Tube Triode: asymmetric even-harmonic saturation
      const k = 1 + normDrive * 4.5;
      const biased = x + 0.14 * normDrive;
      curve[i] = Math.tanh(biased * k) - Math.tanh(0.14 * normDrive * k);
    } else if (mode === 2) {
      // Soft Clip: cubic-like atan waveshaper
      const g = 1 + normDrive * 6;
      curve[i] = (2 / Math.PI) * Math.atan(x * g);
    } else if (mode === 3) {
      // Hard Fuzz: aggressive hard clip with gain boost
      const g = 1 + normDrive * 10;
      curve[i] = Math.max(-0.85, Math.min(0.85, x * g));
    } else {
      // Quantized Grit: staircase bitcrusher transfer
      const steps = Math.max(3, Math.round(20 - normDrive * 15));
      curve[i] = Math.round(x * steps) / steps;
    }
  }
  return curve;
}

export interface GateState {
  env: number;
  gain: number;
}

export function createGateState(): GateState {
  return { env: 0, gain: 0 };
}

export function processGateStereo(
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sampleRate: number,
  thresholdDb: number,
  reduction: number,
  state: GateState
): void {
  const sr = Math.max(8000, sampleRate || 48000);
  const atk = Math.exp(-1 / (0.002 * sr));
  const rel = Math.exp(-1 / (0.045 * sr));
  const threshLin = dbToGain(thresholdDb);
  const floorGain = Math.max(0.01, 1 - Math.max(0, Math.min(1, reduction)));

  for (let i = 0; i < inL.length; i++) {
    const xL = inL[i];
    const xR = inR[i] ?? xL;
    const pk = Math.max(Math.abs(xL), Math.abs(xR));
    if (pk > state.env) {
      state.env = atk * state.env + (1 - atk) * pk;
    } else {
      state.env = rel * state.env + (1 - rel) * pk;
    }
    const target = state.env >= threshLin ? 1 : floorGain;
    state.gain = 0.96 * state.gain + 0.04 * target;
    outL[i] = xL * state.gain;
    outR[i] = xR * state.gain;
  }
}

export function processExpanderStereo(
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sampleRate: number,
  thresholdDb: number,
  range: number,
  state: { env: number }
): void {
  const sr = Math.max(8000, sampleRate || 48000);
  const atk = Math.exp(-1 / (0.003 * sr));
  const rel = Math.exp(-1 / (0.06 * sr));
  const threshLin = dbToGain(thresholdDb);
  const minGain = Math.max(0.05, 1 - Math.max(0, Math.min(0.95, range)));

  for (let i = 0; i < inL.length; i++) {
    const xL = inL[i];
    const xR = inR[i] ?? xL;
    const pk = Math.max(Math.abs(xL), Math.abs(xR));
    if (pk > state.env) {
      state.env = atk * state.env + (1 - atk) * pk;
    } else {
      state.env = rel * state.env + (1 - rel) * pk;
    }

    let g = 1;
    if (state.env < threshLin) {
      const ratio = state.env / Math.max(1e-6, threshLin);
      g = Math.max(minGain, Math.pow(ratio, 1.5 * Math.max(0.2, range)));
    }
    outL[i] = xL * g;
    outR[i] = xR * g;
  }
}

export interface TransientState {
  fastEnv: number;
  slowEnv: number;
}

export function createTransientState(): TransientState {
  return { fastEnv: 0, slowEnv: 0 };
}

export function processTransientStereo(
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sampleRate: number,
  attackAmount: number,
  sustainAmount: number,
  state: TransientState
): void {
  const sr = Math.max(8000, sampleRate || 48000);
  const fastCoeff = Math.exp(-1 / (0.0012 * sr));
  const slowCoeff = Math.exp(-1 / (0.045 * sr));
  const atkScale = Math.max(-12, Math.min(12, attackAmount)) / 10;
  const susScale = Math.max(-12, Math.min(12, sustainAmount)) / 12;

  for (let i = 0; i < inL.length; i++) {
    const xL = inL[i];
    const xR = inR[i] ?? xL;
    const pk = Math.max(Math.abs(xL), Math.abs(xR));

    state.fastEnv = fastCoeff * state.fastEnv + (1 - fastCoeff) * pk;
    state.slowEnv = slowCoeff * state.slowEnv + (1 - slowCoeff) * pk;

    const diff = state.fastEnv - state.slowEnv;
    let gain = 1;
    if (diff > 0.005) {
      gain += atkScale * Math.min(1.5, diff * 12);
    } else {
      gain += susScale * 0.45;
    }
    gain = Math.max(0.25, Math.min(2.6, gain));
    outL[i] = Math.max(-1, Math.min(1, xL * gain));
    outR[i] = Math.max(-1, Math.min(1, xR * gain));
  }
}

export function detectPitchHz(samples: Float32Array, sampleRate: number): number | null {
  const sr = Math.max(8000, sampleRate || 48000);
  const len = samples.length;
  if (len < 256) return null;

  let rms = 0;
  for (let i = 0; i < len; i++) {
    rms += samples[i] * samples[i];
  }
  rms = Math.sqrt(rms / len);
  if (rms < 0.01) return null;

  const minLag = Math.max(20, Math.floor(sr / 1100));
  const maxLag = Math.min(Math.floor(len * 0.6), Math.floor(sr / 65));
  if (maxLag <= minLag) return null;

  const windowLen = Math.min(len - maxLag, 1024);
  if (windowLen < 128) return null;

  let bestLag = -1;
  let bestCorr = -1;
  const corrs = new Float32Array(maxLag + 1);

  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let denA = 0;
    let denB = 0;
    for (let i = 0; i < windowLen; i++) {
      const a = samples[i];
      const b = samples[i + lag];
      num += a * b;
      denA += a * a;
      denB += b * b;
    }
    const denom = Math.sqrt(denA * denB);
    const corr = denom > 1e-9 ? num / denom : 0;
    corrs[lag] = corr;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag <= minLag || bestLag >= maxLag || bestCorr < 0.55) {
    return null;
  }

  // Prefer the first strong peak (fundamental rather than subharmonic)
  for (let lag = minLag + 1; lag < bestLag; lag++) {
    if (
      corrs[lag] > 0.88 &&
      corrs[lag] >= corrs[lag - 1] &&
      corrs[lag] >= corrs[lag + 1]
    ) {
      bestLag = lag;
      break;
    }
  }

  // Parabolic interpolation around bestLag
  const y0 = corrs[bestLag - 1];
  const y1 = corrs[bestLag];
  const y2 = corrs[bestLag + 1];
  const denom = 2 * (2 * y1 - y2 - y0);
  const shift = Math.abs(denom) > 1e-6 ? (y2 - y0) / denom : 0;
  const refinedLag = bestLag + Math.max(-0.5, Math.min(0.5, shift));
  return sr / refinedLag;
}

export function nearestChromaticTargetRatio(
  freqHz: number,
  tightness = 1,
  humanize = 0,
  allowedPitchClasses?: number[]
): number {
  if (!freqHz || freqHz <= 20) return 1;
  const midiFloat = 69 + 12 * Math.log2(freqHz / 440);
  let targetMidi = Math.round(midiFloat);

  if (allowedPitchClasses && allowedPitchClasses.length > 0) {
    let bestDist = Infinity;
    for (let m = targetMidi - 6; m <= targetMidi + 6; m++) {
      const pc = ((m % 12) + 12) % 12;
      if (allowedPitchClasses.includes(pc)) {
        const d = Math.abs(m - midiFloat);
        if (d < bestDist) {
          bestDist = d;
          targetMidi = m;
        }
      }
    }
  }

  const targetHz = 440 * Math.pow(2, (targetMidi - 69) / 12);
  const fullRatio = targetHz / freqHz;
  const strength = Math.max(0, Math.min(1, tightness * (1 - humanize * 0.7)));
  return 1 + (fullRatio - 1) * strength;
}

export interface PitchShifterState {
  ringL: Float32Array;
  ringR: Float32Array;
  writeIdx: number;
  phaseA: number;
  phaseB: number;
}

export function createPitchShifterState(bufSize = 4096): PitchShifterState {
  const size = Math.max(512, bufSize);
  return {
    ringL: new Float32Array(size),
    ringR: new Float32Array(size),
    writeIdx: 0,
    phaseA: 0,
    phaseB: 0.5,
  };
}

function readRingLinear(buf: Float32Array, pos: number): number {
  const len = buf.length;
  const wrapped = ((pos % len) + len) % len;
  const idx0 = Math.floor(wrapped);
  const idx1 = (idx0 + 1) % len;
  const frac = wrapped - idx0;
  return buf[idx0] * (1 - frac) + buf[idx1] * frac;
}

export function processGranularPitchShiftStereo(
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  ratio: number,
  mix: number,
  state: PitchShifterState
): void {
  const size = state.ringL.length;
  const grainSamples = Math.min(1024, Math.floor(size * 0.45));
  const safeRatio = Math.max(0.5, Math.min(2.0, ratio || 1));
  const wet = Math.max(0, Math.min(1, mix));
  const dry = 1 - wet;
  const phaseStep = (1 - safeRatio) / grainSamples;

  for (let i = 0; i < inL.length; i++) {
    const xL = inL[i];
    const xR = inR[i] ?? xL;

    state.ringL[state.writeIdx] = xL;
    state.ringR[state.writeIdx] = xR;

    const delayA = state.phaseA * grainSamples;
    const delayB = state.phaseB * grainSamples;
    const wA = 0.5 * (1 - Math.cos(2 * Math.PI * state.phaseA));
    const wB = 0.5 * (1 - Math.cos(2 * Math.PI * state.phaseB));
    const wSum = Math.max(1e-6, wA + wB);

    const posA = state.writeIdx - delayA - 16;
    const posB = state.writeIdx - delayB - 16;

    const shiftedL =
      (readRingLinear(state.ringL, posA) * wA + readRingLinear(state.ringL, posB) * wB) / wSum;
    const shiftedR =
      (readRingLinear(state.ringR, posA) * wA + readRingLinear(state.ringR, posB) * wB) / wSum;

    outL[i] = xL * dry + shiftedL * wet;
    outR[i] = xR * dry + shiftedR * wet;

    state.writeIdx = (state.writeIdx + 1) % size;
    state.phaseA = (state.phaseA + phaseStep + 1) % 1;
    state.phaseB = (state.phaseB + phaseStep + 1) % 1;
  }
}

export function sampleAutomationValue(
  points: AutomationPoint[] | Array<{ beat: number; value: number }> | undefined,
  beat: number,
  fallback = 1
): number {
  if (!points || points.length === 0) return fallback;
  const sorted = points.slice().sort((a, b) => a.beat - b.beat);
  if (beat <= sorted[0].beat) return sorted[0].value;
  if (beat >= sorted[sorted.length - 1].beat) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const p0 = sorted[i];
    const p1 = sorted[i + 1];
    if (beat >= p0.beat && beat <= p1.beat) {
      const span = p1.beat - p0.beat;
      if (span <= 1e-6) return p1.value;
      const t = (beat - p0.beat) / span;
      return p0.value + (p1.value - p0.value) * t;
    }
  }
  return fallback;
}

export function mergeSelectedClipsPure(clips: Clip[], selectedIds: Set<string>): Clip[] {
  if (selectedIds.size < 2) return clips;
  const selectedByTrack = new Map<string, Clip[]>();
  for (const clip of clips) {
    if (!selectedIds.has(clip.id)) continue;
    const arr = selectedByTrack.get(clip.trackId) ?? [];
    arr.push(clip);
    selectedByTrack.set(clip.trackId, arr);
  }

  const removeIds = new Set<string>();
  const additions: Clip[] = [];

  for (const [trackId, group] of selectedByTrack.entries()) {
    if (group.length < 2) continue;
    const sorted = group.slice().sort((a, b) => a.startBeat - b.startBeat);
    const first = sorted[0];
    const minStart = first.startBeat;
    const maxEnd = sorted.reduce(
      (m, c) => Math.max(m, c.startBeat + c.durationBeats),
      minStart + first.durationBeats
    );

    const mergedNotes: MidiNote[] = [];
    for (const c of sorted) {
      removeIds.add(c.id);
      if (c.notes) {
        const offset = c.startBeat - minStart;
        for (const n of c.notes) {
          mergedNotes.push({
            ...n,
            startBeat: Number((n.startBeat + offset).toFixed(4)),
          });
        }
      }
    }

    additions.push({
      ...first,
      id: `${first.id}-merged`,
      trackId,
      name: `${first.name} (Merged)`,
      startBeat: minStart,
      durationBeats: Math.max(0.5, Number((maxEnd - minStart).toFixed(4))),
      notes: first.type === 'midi' ? mergedNotes : first.notes,
    });
  }

  if (removeIds.size === 0) return clips;
  return [...clips.filter((c) => !removeIds.has(c.id)), ...additions];
}

function normalizeStepCell(s: Partial<StepCell>): StepCell {
  return {
    active: Boolean(s.active),
    velocity: typeof s.velocity === 'number' ? s.velocity : 98,
    pitchOffset: typeof s.pitchOffset === 'number' ? s.pitchOffset : 0,
    panOffset: typeof s.panOffset === 'number' ? s.panOffset : 0,
    probability: typeof s.probability === 'number' ? s.probability : 100,
    flam: Boolean(s.flam),
    rollCount: typeof s.rollCount === 'number' ? s.rollCount : 1,
  };
}

function normalizeLane(lane: DrumLane): DrumLane {
  return {
    ...lane,
    mute: Boolean(lane.mute),
    solo: Boolean(lane.solo),
    volume: typeof lane.volume === 'number' ? lane.volume : 0.85,
    pan: typeof lane.pan === 'number' ? lane.pan : 0,
    pitch: typeof lane.pitch === 'number' ? lane.pitch : 0,
    voice: cloneLaneVoiceSpec(lane.voice),
    steps: (lane.steps ?? []).map((s) => normalizeStepCell(s)),
  };
}

function normalizePattern(pattern: Pattern): Pattern {
  return {
    ...pattern,
    stepsCount: pattern.stepsCount ?? 16,
    kitId: typeof pattern.kitId === 'string' ? pattern.kitId : undefined,
    kitVoiceVersion: typeof pattern.kitVoiceVersion === 'number' ? pattern.kitVoiceVersion : undefined,
    lanes: (pattern.lanes ?? []).map(normalizeLane),
  };
}

function normalizeTrack(track: Track): Track {
  const legacyRaw = track as Track & {
    slots?: unknown;
    ins1?: unknown;
    ins2?: unknown;
    ins3?: unknown;
    slot1?: unknown;
    slot2?: unknown;
    slot3?: unknown;
  };
  const rawEffects =
    legacyRaw.effects !== undefined
      ? legacyRaw.effects
      : legacyRaw.slots !== undefined
      ? legacyRaw.slots
      : legacyRaw.ins1 !== undefined ||
        legacyRaw.ins2 !== undefined ||
        legacyRaw.ins3 !== undefined ||
        legacyRaw.slot1 !== undefined ||
        legacyRaw.slot2 !== undefined ||
        legacyRaw.slot3 !== undefined
      ? legacyRaw
      : [];

  return {
    ...track,
    instrument: resolveInstrumentId(track.instrument),
    volume: typeof track.volume === 'number' ? track.volume : 0.85,
    pan: typeof track.pan === 'number' ? track.pan : 0,
    mute: Boolean(track.mute),
    solo: Boolean(track.solo),
    armed: Boolean(track.armed),
    inputGain: typeof track.inputGain === 'number' ? track.inputGain : 1,
    directMonitor: Boolean(track.directMonitor),
    sendReverb: typeof track.sendReverb === 'number' ? track.sendReverb : 0.15,
    sendDelay: typeof track.sendDelay === 'number' ? track.sendDelay : 0,
    busTarget: track.busTarget ?? 'music',
    synthCutoff: typeof track.synthCutoff === 'number' ? track.synthCutoff : 4800,
    synthAttack: typeof track.synthAttack === 'number' ? track.synthAttack : 0.012,
    synthRelease: typeof track.synthRelease === 'number' ? track.synthRelease : 0.18,
    synthDetune: typeof track.synthDetune === 'number' ? track.synthDetune : 6,
    effects: normalizeInsertChain(rawEffects),
    takes: Array.isArray(track.takes) ? track.takes : [],
    compRegions: Array.isArray(track.compRegions) ? track.compRegions : [],
  };
}

export function normalizeProjectState(raw: Partial<ProjectState>): ProjectState {
  const defaultBusVols: Record<BusId, number> = {
    drums: 1,
    vocals: 1,
    guitars: 1,
    fx: 1,
    music: 1,
  };
  const defaultBusFlags: Record<BusId, boolean> = {
    drums: false,
    vocals: false,
    guitars: false,
    fx: false,
    music: false,
  };
  const defaultBusFx: Record<BusId, EffectInstance[]> = {
    drums: [],
    vocals: [],
    guitars: [],
    fx: [],
    music: [],
  };

  for (const bus of MIXER_BUS_ORDER) {
    if (raw.busVolumes && typeof raw.busVolumes[bus] === 'number') {
      defaultBusVols[bus] = raw.busVolumes[bus];
    }
    if (raw.busMutes && typeof raw.busMutes[bus] === 'boolean') {
      defaultBusFlags[bus] = raw.busMutes[bus];
    }
    if (raw.busEffects && raw.busEffects[bus] !== undefined) {
      defaultBusFx[bus] = normalizeInsertChain(raw.busEffects[bus]);
    }
  }

  const defaultBusSolos: Record<BusId, boolean> = {
    drums: false,
    vocals: false,
    guitars: false,
    fx: false,
    music: false,
  };
  for (const bus of MIXER_BUS_ORDER) {
    if (raw.busSolos && typeof raw.busSolos[bus] === 'boolean') {
      defaultBusSolos[bus] = raw.busSolos[bus];
    }
  }

  const tracks = Array.isArray(raw.tracks) ? raw.tracks.map(normalizeTrack) : [];
  const patterns = Array.isArray(raw.patterns) ? raw.patterns.map(normalizePattern) : [];

  const normalizedInstSettings: ProjectState['instrumentSettings'] = raw.instrumentSettings
    ? Object.entries(raw.instrumentSettings).reduce<
        NonNullable<ProjectState['instrumentSettings']>
      >((acc, [rawKey, entry]) => {
        if (!entry || typeof entry !== 'object') return acc;
        const canonical = resolveInstrumentId(rawKey);
        const clean: NonNullable<ProjectState['instrumentSettings']>[typeof canonical] = {};
        if (typeof entry.volume === 'number' && Number.isFinite(entry.volume)) {
          clean.volume = Math.max(0, Math.min(1.5, entry.volume));
        }
        if (typeof entry.attack === 'number' && Number.isFinite(entry.attack)) {
          clean.attack = Math.max(0.002, Math.min(1.5, entry.attack));
        }
        if (typeof entry.release === 'number' && Number.isFinite(entry.release)) {
          clean.release = Math.max(0.02, Math.min(2.5, entry.release));
        }
        if (typeof entry.cutoff === 'number' && Number.isFinite(entry.cutoff)) {
          clean.cutoff = Math.max(120, Math.min(18000, entry.cutoff));
        }
        if (typeof entry.reverbSend === 'number' && Number.isFinite(entry.reverbSend)) {
          clean.reverbSend = Math.max(0, Math.min(1, entry.reverbSend));
        }
        for (const key of ['toneA', 'toneB'] as const) {
          const v = entry[key];
          if (typeof v === 'number' && Number.isFinite(v)) clean[key] = Math.max(-1, Math.min(1, v));
        }
        if (Object.keys(clean).length > 0) {
          acc[canonical] = clean;
        }
        return acc;
      }, {})
    : undefined;

  const rawMasterSlots = (raw as { masterSlots?: unknown }).masterSlots;

  return {
    id: raw.id ?? `proj-${Date.now().toString(36)}`,
    name: raw.name ?? 'CARRASCO Studio Session',
    genre: typeof raw.genre === 'string' && raw.genre.trim() ? raw.genre.trim() : undefined,
    collapsedBusGroups: raw.collapsedBusGroups,
    createdAt: raw.createdAt ?? Date.now(),
    updatedAt: raw.updatedAt ?? Date.now(),
    bpm: typeof raw.bpm === 'number' ? raw.bpm : 140,
    timeSignature: raw.timeSignature ?? [4, 4],
    sampleRate: raw.sampleRate ?? 48000,
    bitDepth: raw.bitDepth ?? 24,
    swing: typeof raw.swing === 'number' ? raw.swing : 0,
    quantize: raw.quantize ?? '1/16',
    snapToGrid: raw.snapToGrid ?? true,
    loopEnabled: raw.loopEnabled ?? true,
    loopStartBeat: typeof raw.loopStartBeat === 'number' ? raw.loopStartBeat : 0,
    loopEndBeat: typeof raw.loopEndBeat === 'number' ? raw.loopEndBeat : 16,
    metronomeEnabled: Boolean(raw.metronomeEnabled),
    punchEnabled: Boolean(raw.punchEnabled),
    punchInBeat: typeof raw.punchInBeat === 'number' ? raw.punchInBeat : 4,
    punchOutBeat: typeof raw.punchOutBeat === 'number' ? raw.punchOutBeat : 12,
    selectedTrackId: raw.selectedTrackId ?? tracks[0]?.id ?? '',
    // null means the person has nothing selected (for example after deleting); keep it that way.
    selectedClipId: raw.selectedClipId === null ? null : raw.selectedClipId ?? raw.clips?.[0]?.id ?? null,
    activePatternId: raw.activePatternId ?? patterns[0]?.id ?? '',
    masterVolume: typeof raw.masterVolume === 'number' ? raw.masterVolume : 0.92,
    masterEffects: normalizeInsertChain(
      raw.masterEffects !== undefined ? raw.masterEffects : rawMasterSlots
    ),
    busVolumes: defaultBusVols,
    busMutes: defaultBusFlags,
    busSolos: defaultBusSolos,
    busEffects: defaultBusFx,
    sendReverbVolume: typeof raw.sendReverbVolume === 'number' ? raw.sendReverbVolume : 0.75,
    sendReverbDecay: typeof raw.sendReverbDecay === 'number' ? raw.sendReverbDecay : 1.8,
    sendDelayVolume: typeof raw.sendDelayVolume === 'number' ? raw.sendDelayVolume : 0.65,
    sendDelayTimeBeats: typeof raw.sendDelayTimeBeats === 'number' ? raw.sendDelayTimeBeats : 0.5,
    sendDelayFeedback: typeof raw.sendDelayFeedback === 'number' ? raw.sendDelayFeedback : 0.35,
    instrumentSettings:
      normalizedInstSettings && Object.keys(normalizedInstSettings).length > 0
        ? normalizedInstSettings
        : undefined,
    tracks,
    clips: Array.isArray(raw.clips) ? raw.clips : [],
    patterns,
  };
}
