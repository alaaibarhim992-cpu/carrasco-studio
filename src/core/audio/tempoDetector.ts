import {
  TempoCandidate,
  TempoConfidenceLevel,
  TempoDetectionResult,
} from '../types';

export const TEMPO_ALGORITHM_VERSION = 2;
export const MIN_BPM = 40;
export const MAX_BPM = 240;

const FFT_SIZE = 256;
const HALF_FFT = FFT_SIZE >> 1;

// Precomputed radix-2 Hann window and twiddle tables for 256-point FFT
const HANN_WIN = new Float32Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  HANN_WIN[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
}

const BITREV_256 = new Uint8Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  let rev = 0;
  let x = i;
  for (let b = 0; b < 8; b++) {
    rev = (rev << 1) | (x & 1);
    x >>= 1;
  }
  BITREV_256[i] = rev;
}

const TWIDDLE_COS_256 = new Float32Array(HALF_FFT);
const TWIDDLE_SIN_256 = new Float32Array(HALF_FFT);
for (let i = 0; i < HALF_FFT; i++) {
  const angle = (-2 * Math.PI * i) / FFT_SIZE;
  TWIDDLE_COS_256[i] = Math.cos(angle);
  TWIDDLE_SIN_256[i] = Math.sin(angle);
}

function fft256InPlace(re: Float32Array, im: Float32Array): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    const j = BITREV_256[i];
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }
  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const step = FFT_SIZE / size;
    for (let i = 0; i < FFT_SIZE; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const c = TWIDDLE_COS_256[k];
        const s = TWIDDLE_SIN_256[k];
        const idx2 = i + j + half;
        const tRe = c * re[idx2] - s * im[idx2];
        const tIm = s * re[idx2] + c * im[idx2];
        const idx1 = i + j;
        re[idx2] = re[idx1] - tRe;
        im[idx2] = im[idx1] - tIm;
        re[idx1] += tRe;
        im[idx1] += tIm;
      }
    }
  }
}

// Generic iterative radix-2 FFT for O(N log N) autocorrelation
function fftPow2(re: Float32Array, im: Float32Array, inverse: boolean): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wLenCos = Math.cos(ang);
    const wLenSin = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const idx = i + k + half;
        const vRe = re[idx] * wRe - im[idx] * wIm;
        const vIm = re[idx] * wIm + im[idx] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[idx] = uRe - vRe;
        im[idx] = uIm - vIm;
        const nextRe = wRe * wLenCos - wIm * wLenSin;
        wIm = wRe * wLenSin + wIm * wLenCos;
        wRe = nextRe;
      }
    }
  }
  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function computeAutoCorrelation(signal: Float32Array, maxLag: number): Float32Array {
  const len = signal.length;
  if (len === 0) return new Float32Array(0);
  const targetLen = len + Math.min(len, maxLag + 2);
  let n = 1;
  while (n < targetLen) n <<= 1;

  // Mean-center signal so non-negative half-wave onset envelope does not add a DC bias floor to ACF
  let mean = 0;
  for (let i = 0; i < len; i++) mean += signal[i];
  mean /= len;

  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < len; i++) {
    re[i] = signal[i] - mean;
  }
  fftPow2(re, im, false);
  for (let i = 0; i < n; i++) {
    const pwr = re[i] * re[i] + im[i] * im[i];
    re[i] = pwr;
    im[i] = 0;
  }
  fftPow2(re, im, true);

  const outLen = Math.min(len, maxLag + 1);
  const acf = new Float32Array(outLen);
  const zeroLag = Math.max(1e-9, re[0]);
  for (let lag = 0; lag < outLen; lag++) {
    const overlap = Math.max(1, len - lag);
    const norm = Math.sqrt(zeroLag * Math.max(1e-9, zeroLag * (overlap / len)));
    acf[lag] = re[lag] / norm;
  }
  return acf;
}

function sampleLinear(arr: Float32Array, idxFloat: number): number {
  const len = arr.length;
  if (idxFloat < 0 || idxFloat >= len - 1) {
    if (idxFloat >= len - 1 && idxFloat < len) return arr[len - 1];
    return 0;
  }
  const lo = Math.floor(idxFloat);
  const frac = idxFloat - lo;
  return arr[lo] * (1 - frac) + arr[lo + 1] * frac;
}

function adaptiveSubtractAndNormalize(raw: Float32Array, halfWinFrames: number): Float32Array {
  const n = raw.length;
  const out = new Float32Array(n);
  if (n === 0) return out;

  // Prefix sums for O(N) local moving mean
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + raw[i];
  }

  let maxVal = 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - halfWinFrames);
    const hi = Math.min(n, i + halfWinFrames + 1);
    const localMean = (prefix[hi] - prefix[lo]) / Math.max(1, hi - lo);
    const v = Math.max(0, raw[i] - localMean * 1.15);
    out[i] = v;
    if (v > maxVal) maxVal = v;
    sum += v;
  }

  // RMS / max normalization
  const mean = sum / Math.max(1, n);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const d = out[i] - mean;
    sumSq += d * d;
  }
  const std = Math.sqrt(sumSq / Math.max(1, n));
  const scale = Math.max(1e-6, std > 1e-6 ? std : maxVal);
  for (let i = 0; i < n; i++) {
    out[i] = out[i] / scale;
  }
  return out;
}

function computeTempoPrior(bpm: number): number {
  // Very gentle perceptual prior around 105-120 BPM (width broad enough that 60..180 all stay competitive)
  const octaveDist = Math.log2(bpm / 112);
  return Math.exp(-0.5 * Math.pow(octaveDist / 0.85, 2));
}

function buildBeatGridEvaluation(
  onset: Float32Array,
  lowFlux: Float32Array,
  frameRate: number,
  bpm: number,
  coarsePhaseSteps = 48
): {
  score: number;
  bestPhaseFrame: number;
  onBeatMean: number;
  offBeatMean: number;
  evenOddBalance: number;
  lowEvenOddBalance: number;
  hitConsistency: number;
  sharpness: number;
} {
  const n = onset.length;
  const period = (60 / bpm) * frameRate;
  if (period < 4 || n < period * 2) {
    return {
      score: 0,
      bestPhaseFrame: 0,
      onBeatMean: 0,
      offBeatMean: 0,
      evenOddBalance: 1,
      lowEvenOddBalance: 1,
      hitConsistency: 0,
      sharpness: 1,
    };
  }

  // Evaluate candidate phase offsets by summing a 3-tap kernel (peak + neighbors)
  // around each beat k * period inside [0, period)
  const steps = Math.max(24, Math.min(coarsePhaseSteps, Math.ceil(period * 2)));
  let bestPhase = 0;
  let bestPhaseScore = -1;

  for (let p = 0; p < steps; p++) {
    const phi = (p / steps) * period;
    let total = 0;
    let beats = 0;
    for (let t = phi; t < n - 1; t += period) {
      const val =
        sampleLinear(onset, t) +
        0.55 * sampleLinear(onset, t - 1) +
        0.55 * sampleLinear(onset, t + 1) +
        0.45 * (sampleLinear(lowFlux, t) + 0.5 * sampleLinear(lowFlux, t - 1) + 0.5 * sampleLinear(lowFlux, t + 1));
      total += val;
      beats++;
    }
    const meanBeat = beats > 0 ? total / beats : 0;
    if (meanBeat > bestPhaseScore) {
      bestPhaseScore = meanBeat;
      bestPhase = phi;
    }
  }

  // Fine phase polish around bestPhase (+/- 0.75 frames)
  let refinedPhase = bestPhase;
  let refinedPhaseScore = bestPhaseScore;
  const fineDelta = Math.min(1.0, period / steps);
  for (let off = -fineDelta; off <= fineDelta; off += 0.25) {
    let phi = bestPhase + off;
    if (phi < 0) phi += period;
    if (phi >= period) phi -= period;
    let total = 0;
    let beats = 0;
    for (let t = phi; t < n - 1; t += period) {
      const val =
        sampleLinear(onset, t) +
        0.55 * sampleLinear(onset, t - 1) +
        0.55 * sampleLinear(onset, t + 1) +
        0.45 * (sampleLinear(lowFlux, t) + 0.5 * sampleLinear(lowFlux, t - 1) + 0.5 * sampleLinear(lowFlux, t + 1));
      total += val;
      beats++;
    }
    const meanBeat = beats > 0 ? total / beats : 0;
    if (meanBeat > refinedPhaseScore) {
      refinedPhaseScore = meanBeat;
      refinedPhase = phi;
    }
  }

  // Collect detailed beat vs offbeat vs even/odd stats at winning phase
  const beatEnergies: number[] = [];
  let onSum = 0;
  let onLowSum = 0;
  let offSum = 0;
  let offLowSum = 0;
  let offCount = 0;
  let evenLowSum = 0;
  let oddLowSum = 0;
  let evenAllSum = 0;
  let oddAllSum = 0;
  let evenCnt = 0;
  let oddCnt = 0;

  // Measure local peak within +/- 1.5 frames (~9ms) of each predicted beat
  const localPeakAt = (arr: Float32Array, center: number) => {
    let mx = sampleLinear(arr, center);
    const m1 = sampleLinear(arr, center - 1);
    const p1 = sampleLinear(arr, center + 1);
    if (m1 > mx) mx = m1;
    if (p1 > mx) mx = p1;
    return mx;
  };

  let beatIdx = 0;
  for (let t = refinedPhase; t < n - 1; t += period) {
    const e = localPeakAt(onset, t);
    const eLow = localPeakAt(lowFlux, t);
    beatEnergies.push(e + 0.4 * eLow);
    onSum += e;
    onLowSum += eLow;
    if (beatIdx % 2 === 0) {
      evenAllSum += e;
      evenLowSum += eLow;
      evenCnt++;
    } else {
      oddAllSum += e;
      oddLowSum += eLow;
      oddCnt++;
    }

    // Offbeat at half-period
    const tOff = t + period * 0.5;
    if (tOff < n - 1) {
      offSum += localPeakAt(onset, tOff);
      offLowSum += localPeakAt(lowFlux, tOff);
      offCount++;
    }
    beatIdx++;
  }

  const beatsCount = Math.max(1, beatEnergies.length);
  const onBeatMean = onSum / beatsCount;
  const offBeatMean = offCount > 0 ? offSum / offCount : 0;

  // Compute global baseline mean of onset
  let globalSum = 0;
  for (let i = 0; i < n; i++) globalSum += onset[i];
  const globalMean = globalSum / Math.max(1, n);

  const sharpness = onBeatMean / Math.max(1e-4, globalMean);

  // Beat hit consistency: proportion of beats having significant onset compared to median beat energy
  const sortedE = beatEnergies.slice().sort((a, b) => a - b);
  const medianBeatE = sortedE[Math.floor(sortedE.length * 0.5)] || 0;
  let activeBeats = 0;
  for (let i = 0; i < beatEnergies.length; i++) {
    if (beatEnergies[i] > Math.max(0.25, medianBeatE * 0.25)) {
      activeBeats++;
    }
  }
  const hitConsistency = activeBeats / beatsCount;

  // Even vs Odd balance (detects if double-time BPM actually has hits only every 2 beats!)
  const evenMean = evenCnt > 0 ? (evenAllSum + 0.7 * evenLowSum) / evenCnt : 0;
  const oddMean = oddCnt > 0 ? (oddAllSum + 0.7 * oddLowSum) / oddCnt : 0;
  const maxEO = Math.max(evenMean, oddMean);
  const minEO = Math.min(evenMean, oddMean);
  const evenOddBalance = maxEO > 1e-5 ? minEO / maxEO : 1;

  const lowEvenMean = evenCnt > 0 ? evenLowSum / evenCnt : 0;
  const lowOddMean = oddCnt > 0 ? oddLowSum / oddCnt : 0;
  const maxLowEO = Math.max(lowEvenMean, lowOddMean);
  const minLowEO = Math.min(lowEvenMean, lowOddMean);
  const lowEvenOddBalance = maxLowEO > 1e-5 ? minLowEO / maxLowEO : 1;

  // Off-beat ratio: if off-beats at T/2 are nearly as strong as on-beats, then this tempo is likely half-time (skipping every other beat!)
  const onPower = onBeatMean + 0.55 * (onLowSum / beatsCount);
  const offPower = offBeatMean + 0.55 * (offLowSum / Math.max(1, offCount));
  const offBeatRatio = onPower > 1e-5 ? offPower / onPower : 0;
  const skippedBeatPenalty =
    offBeatRatio > 0.5 ? Math.max(0.35, 1.0 - (offBeatRatio - 0.5) * 1.15) : 1.0;

  // Contrast over offbeat
  const contrastBonus = Math.max(0, onPower - 0.7 * offPower);

  const score =
    (Math.max(0, refinedPhaseScore) *
      (0.5 + 0.5 * hitConsistency) *
      (0.75 + 0.25 * lowEvenOddBalance) +
      contrastBonus * 0.65) *
    skippedBeatPenalty;

  return {
    score,
    bestPhaseFrame: refinedPhase,
    onBeatMean,
    offBeatMean,
    evenOddBalance,
    lowEvenOddBalance,
    hitConsistency,
    sharpness,
  };
}

function estimateWindowBpm(
  onset: Float32Array,
  lowFlux: Float32Array,
  frameRate: number
): { bpm: number; prominence: number } | null {
  const n = onset.length;
  if (n < frameRate * 3) return null;
  const maxLag = Math.min(n - 2, Math.ceil((60 / MIN_BPM) * frameRate * 2.2));
  const acf = computeAutoCorrelation(onset, maxLag);

  let bestBpm = 0;
  let bestScore = -1;
  const scores: number[] = [];

  for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm += 1) {
    const lag = (60 / bpm) * frameRate;
    if (lag >= acf.length - 1) continue;
    const c1 = sampleLinear(acf, lag);
    const c2 = lag * 2 < acf.length - 1 ? sampleLinear(acf, lag * 2) : c1 * 0.6;
    const c3 = lag * 3 < acf.length - 1 ? sampleLinear(acf, lag * 3) : c2 * 0.5;
    const comb = (c1 * 1.0 + c2 * 0.65 + c3 * 0.35) * (0.88 + 0.12 * computeTempoPrior(bpm));
    scores.push(comb);
    if (comb > bestScore) {
      bestScore = comb;
      bestBpm = bpm;
    }
  }

  if (bestBpm <= 0 || scores.length === 0) return null;
  const sorted = scores.slice().sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length * 0.5)] || 1e-6;
  const prominence = bestScore / Math.max(1e-6, med);
  if (prominence < 1.35) return null;

  // Quick beat-grid check
  const grid = buildBeatGridEvaluation(onset, lowFlux, frameRate, bestBpm, 24);
  if (grid.hitConsistency < 0.4) return null;
  return { bpm: bestBpm, prominence };
}

function isOctaveOrMetricMultiple(a: number, b: number): boolean {
  const ratio = Math.max(a, b) / Math.max(1e-6, Math.min(a, b));
  return (
    Math.abs(ratio - 1) < 0.04 ||
    Math.abs(ratio - 2) < 0.08 ||
    Math.abs(ratio - 1.5) < 0.06
  );
}

export interface DetectTempoOptions {
  analyzedAt?: number;
}

export function detectTempoFromAudio(
  chL: Float32Array,
  chR: Float32Array | undefined,
  sampleRate: number,
  options?: DetectTempoOptions
): TempoDetectionResult {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const analyzedAt = options?.analyzedAt ?? Date.now();
  const sr = Math.max(8000, sampleRate || 44100);
  const len = chR && chR.length > 0 ? Math.min(chL.length, chR.length) : chL.length;
  const durationSec = len / sr;
  const shortTrack = durationSec < 10;

  const emptyUncertain = (): TempoDetectionResult => ({
    bpm: null,
    confidence: 'low',
    confidenceScore: 0,
    uncertain: true,
    candidates: [],
    tempoChanges: false,
    firstBeatOffsetSec: 0,
    durationSec: Number(durationSec.toFixed(3)),
    shortTrack,
    analyzedAt,
    analysisMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs),
    algorithmVersion: TEMPO_ALGORITHM_VERSION,
  });

  if (len < sr * 1.2) {
    return emptyUncertain();
  }

  // 1) Mono downmix + decimate cleanly to ~11025-12000 Hz
  const decFactor = Math.max(1, Math.round(sr / 11500));
  const effSr = sr / decFactor;
  const decLen = Math.floor(len / decFactor);
  const monoDec = new Float32Array(decLen);

  let peakAbs = 0;
  let sumSq = 0;
  for (let d = 0; d < decLen; d++) {
    let acc = 0;
    const base = d * decFactor;
    for (let k = 0; k < decFactor; k++) {
      const idx = base + k;
      const l = chL[idx];
      const r = chR && chR.length > idx ? chR[idx] : l;
      acc += 0.5 * (l + r);
    }
    const val = acc / decFactor;
    monoDec[d] = val;
    const a = Math.abs(val);
    if (a > peakAbs) peakAbs = a;
    sumSq += val * val;
  }

  const globalRms = Math.sqrt(sumSq / Math.max(1, decLen));
  if (peakAbs < 1e-5 || globalRms < 1e-6) {
    return emptyUncertain();
  }

  // 2) Trim leading / trailing near-silence so 2s+ silence or quiet intros don't skew onset stats
  const blockSamples = Math.max(128, Math.round(effSr * 0.04)); // 40ms blocks
  const numBlocks = Math.floor(decLen / blockSamples);
  const silenceThresh = Math.max(1e-4, Math.min(globalRms * 0.12, peakAbs * 0.025));

  let firstActiveBlock = 0;
  let lastActiveBlock = Math.max(0, numBlocks - 1);
  for (let b = 0; b < numBlocks; b++) {
    let bSum = 0;
    let bPeak = 0;
    const start = b * blockSamples;
    for (let i = 0; i < blockSamples; i++) {
      const s = monoDec[start + i];
      bSum += s * s;
      const a = Math.abs(s);
      if (a > bPeak) bPeak = a;
    }
    const bRms = Math.sqrt(bSum / blockSamples);
    if (bRms > silenceThresh || bPeak > silenceThresh * 2.5) {
      firstActiveBlock = b;
      break;
    }
  }
  for (let b = numBlocks - 1; b >= firstActiveBlock; b--) {
    let bSum = 0;
    let bPeak = 0;
    const start = b * blockSamples;
    for (let i = 0; i < blockSamples; i++) {
      const s = monoDec[start + i];
      bSum += s * s;
      const a = Math.abs(s);
      if (a > bPeak) bPeak = a;
    }
    const bRms = Math.sqrt(bSum / blockSamples);
    if (bRms > silenceThresh || bPeak > silenceThresh * 2.5) {
      lastActiveBlock = b;
      break;
    }
  }

  // Include small 80ms pre-roll before active start so transient attack isn't clipped
  const preRollSamples = Math.round(effSr * 0.08);
  const activeStartSample = Math.max(0, firstActiveBlock * blockSamples - preRollSamples);
  const activeEndSample = Math.min(decLen, (lastActiveBlock + 1) * blockSamples + preRollSamples);
  const activeStartSec = activeStartSample / effSr;
  const activeLen = activeEndSample - activeStartSample;

  if (activeLen < effSr * 1.2) {
    return emptyUncertain();
  }

  // Compute active RMS for gain invariance
  let actSq = 0;
  for (let i = activeStartSample; i < activeEndSample; i++) {
    actSq += monoDec[i] * monoDec[i];
  }
  const activeRms = Math.max(1e-5, Math.sqrt(actSq / activeLen));
  const normGain = 0.25 / activeRms;

  // 3) 4-Band Log-Compressed Spectral Flux (~6ms hop -> ~160 Hz frame rate)
  const hop = Math.max(40, Math.round(effSr * 0.006));
  const frameRate = effSr / hop;
  const numFrames = Math.floor((activeLen - FFT_SIZE) / hop) + 1;
  if (numFrames < 40) {
    return emptyUncertain();
  }

  const binHz = effSr / FFT_SIZE;
  const b0Max = Math.max(2, Math.min(HALF_FFT - 4, Math.round(180 / binHz)));
  const b1Max = Math.max(b0Max + 2, Math.min(HALF_FFT - 3, Math.round(950 / binHz)));
  const b2Max = Math.max(b1Max + 2, Math.min(HALF_FFT - 2, Math.round(3000 / binHz)));

  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);

  const prevLog0 = 0;
  let p0 = prevLog0;
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;

  const rawCombined = new Float32Array(numFrames);
  const rawLowFlux = new Float32Array(numFrames);
  const frameRms = new Float32Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const base = activeStartSample + f * hop;
    let sq = 0;
    for (let i = 0; i < FFT_SIZE; i++) {
      const s = monoDec[base + i] * normGain;
      re[i] = s * HANN_WIN[i];
      im[i] = 0;
      sq += s * s;
    }
    frameRms[f] = Math.sqrt(sq / FFT_SIZE);

    fft256InPlace(re, im);

    let e0 = 0;
    let e1 = 0;
    let e2 = 0;
    let e3 = 0;
    for (let k = 1; k < HALF_FFT; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      if (k <= b0Max) e0 += mag;
      else if (k <= b1Max) e1 += mag;
      else if (k <= b2Max) e2 += mag;
      else e3 += mag;
    }

    const l0 = Math.log1p(12 * (e0 / Math.max(1, b0Max)));
    const l1 = Math.log1p(12 * (e1 / Math.max(1, b1Max - b0Max)));
    const l2 = Math.log1p(12 * (e2 / Math.max(1, b2Max - b1Max)));
    const l3 = Math.log1p(12 * (e3 / Math.max(1, HALF_FFT - 1 - b2Max)));

    const d0 = Math.max(0, l0 - p0);
    const d1 = Math.max(0, l1 - p1);
    const d2 = Math.max(0, l2 - p2);
    const d3 = Math.max(0, l3 - p3);
    rawLowFlux[f] = d0 * 1.4 + d1 * 1.0;
    rawCombined[f] = d0 * 1.5 + d1 * 1.25 + d2 * 1.0 + d3 * 0.65;
    p0 = l0;
    p1 = l1;
    p2 = l2;
    p3 = l3;
  }

  // Adaptive local mean subtraction (~100ms half-window)
  const localHalfWin = Math.max(6, Math.round(0.1 * frameRate));
  const onset = adaptiveSubtractAndNormalize(rawCombined, localHalfWin);
  const lowFlux = adaptiveSubtractAndNormalize(rawLowFlux, localHalfWin);

  // Check if there is any real transient activity (rejects steady sine tones & silence)
  let rawFluxPeak = 0;
  let rawFluxSum = 0;
  for (let i = 1; i < numFrames; i++) {
    const v = rawCombined[i];
    if (v > rawFluxPeak) rawFluxPeak = v;
    rawFluxSum += v;
  }
  const rawFluxMean = rawFluxSum / Math.max(1, numFrames - 1);
  if (rawFluxPeak < 0.04 || rawFluxMean < 1e-4) {
    return emptyUncertain();
  }

  // 4) Full-track Autocorrelation & Multi-Harmonic Comb Spectrum (40..240 BPM)
  const maxBeatLag = Math.min(numFrames - 2, Math.ceil((60 / MIN_BPM) * frameRate * 3.1));
  const acfFull = computeAutoCorrelation(onset, maxBeatLag);
  const acfLow = computeAutoCorrelation(lowFlux, maxBeatLag);

  const coarseBpms: number[] = [];
  const coarseScores: number[] = [];

  for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm += 0.5) {
    const lag = (60 / bpm) * frameRate;
    if (lag >= acfFull.length - 1) {
      coarseBpms.push(bpm);
      coarseScores.push(0);
      continue;
    }
    const w1 = sampleLinear(acfFull, lag) * 0.7 + sampleLinear(acfLow, lag) * 0.3;
    const w2 =
      lag * 2 < acfFull.length - 1
        ? sampleLinear(acfFull, lag * 2) * 0.65 + sampleLinear(acfLow, lag * 2) * 0.35
        : w1 * 0.55;
    const w3 =
      lag * 3 < acfFull.length - 1
        ? sampleLinear(acfFull, lag * 3) * 0.65 + sampleLinear(acfLow, lag * 3) * 0.35
        : w2 * 0.5;
    const w4 =
      lag * 4 < acfFull.length - 1
        ? sampleLinear(acfFull, lag * 4) * 0.6 + sampleLinear(acfLow, lag * 4) * 0.4
        : w3 * 0.5;

    // Gentle penalization for missing fundamental if half-tempo (2*lag) is vastly stronger than 1*lag
    const comb = w1 + 0.65 * w2 + 0.38 * w3 + 0.22 * w4;
    const score = comb * (0.88 + 0.12 * computeTempoPrior(bpm));
    coarseBpms.push(bpm);
    coarseScores.push(score);
  }

  // Compute comb statistics for prominence & confidence
  const nonZeroScores = coarseScores.filter((s) => s > 0).sort((a, b) => a - b);
  if (nonZeroScores.length === 0) {
    return emptyUncertain();
  }
  const medianComb = nonZeroScores[Math.floor(nonZeroScores.length * 0.5)];
  let combMean = 0;
  for (let i = 0; i < nonZeroScores.length; i++) combMean += nonZeroScores[i];
  combMean /= nonZeroScores.length;
  let combVar = 0;
  for (let i = 0; i < nonZeroScores.length; i++) {
    const d = nonZeroScores[i] - combMean;
    combVar += d * d;
  }
  const combStd = Math.max(1e-5, Math.sqrt(combVar / nonZeroScores.length));

  // Extract local maxima separated by >= 3 BPM
  const localPeaks: Array<{ bpm: number; coarseScore: number }> = [];
  for (let i = 1; i < coarseScores.length - 1; i++) {
    if (
      coarseScores[i] >= coarseScores[i - 1] &&
      coarseScores[i] >= coarseScores[i + 1] &&
      coarseScores[i] > medianComb * 1.05
    ) {
      localPeaks.push({ bpm: coarseBpms[i], coarseScore: coarseScores[i] });
    }
  }
  localPeaks.sort((a, b) => b.coarseScore - a.coarseScore);

  const distinctPeaks: Array<{ bpm: number; coarseScore: number }> = [];
  for (const pk of localPeaks) {
    if (!distinctPeaks.some((d) => Math.abs(d.bpm - pk.bpm) < 3.0)) {
      distinctPeaks.push(pk);
      if (distinctPeaks.length >= 6) break;
    }
  }

  if (distinctPeaks.length === 0) {
    return emptyUncertain();
  }

  // Seed candidate pool with peaks + explicit half/double harmonics within 40..240 BPM
  const candidateSeeds: number[] = [];
  const addSeed = (val: number) => {
    if (val < MIN_BPM || val > MAX_BPM) return;
    if (!candidateSeeds.some((s) => Math.abs(s - val) < 2.5)) {
      candidateSeeds.push(val);
    }
  };
  for (const pk of distinctPeaks) {
    addSeed(pk.bpm);
    addSeed(pk.bpm * 0.5);
    addSeed(pk.bpm * 2);
  }
  // Also check 2/3 & 3/2 only against the top 2 peaks to guard triplet vs duplet ambiguity
  for (let i = 0; i < Math.min(2, distinctPeaks.length); i++) {
    addSeed(distinctPeaks[i].bpm / 1.5);
    addSeed(distinctPeaks[i].bpm * 1.5);
  }

  // 5) Whole-track beat-grid fitting + 0.05 BPM sweep -> 0.1 BPM refinement
  interface RefinedCandidate {
    bpm: number;
    gridScore: number;
    combinedScore: number;
    bestPhaseFrame: number;
    onBeatMean: number;
    offBeatMean: number;
    evenOddBalance: number;
    lowEvenOddBalance: number;
    hitConsistency: number;
    sharpness: number;
    combZ: number;
    directAcf: number;
    localComb: number;
    offBeatRatio: number;
  }

  const refinedPool: RefinedCandidate[] = [];

  for (const seedBpm of candidateSeeds) {
    const lo = Math.max(MIN_BPM, seedBpm - 1.5);
    const hi = Math.min(MAX_BPM, seedBpm + 1.5);
    const fineBpms: number[] = [];
    const fineScores: number[] = [];
    let bestIdx = 0;

    for (let b = lo; b <= hi + 1e-6; b += 0.05) {
      const ev = buildBeatGridEvaluation(onset, lowFlux, frameRate, b);
      fineBpms.push(b);
      fineScores.push(ev.score);
      if (ev.score > fineScores[bestIdx]) {
        bestIdx = fineBpms.length - 1;
      }
    }

    // Parabolic interpolation around bestIdx for true sub-step 0.1 BPM precision
    let exactBpm = fineBpms[bestIdx];
    if (bestIdx > 0 && bestIdx < fineBpms.length - 1) {
      const yL = fineScores[bestIdx - 1];
      const yC = fineScores[bestIdx];
      const yR = fineScores[bestIdx + 1];
      const denom = 2 * (yL - 2 * yC + yR);
      if (Math.abs(denom) > 1e-9) {
        const delta = (yL - yR) / denom;
        if (Math.abs(delta) <= 1.0) {
          exactBpm = fineBpms[bestIdx] + delta * 0.05;
        }
      }
    }

    const roundedBpm = Math.max(
      MIN_BPM,
      Math.min(MAX_BPM, Math.round(exactBpm * 10) / 10)
    );

    // Final evaluation at exact roundedBpm
    const finalGrid = buildBeatGridEvaluation(onset, lowFlux, frameRate, roundedBpm, 64);
    const coarseIdx = Math.max(
      0,
      Math.min(coarseScores.length - 1, Math.round((roundedBpm - MIN_BPM) * 2))
    );
    const localComb = Math.max(
      coarseScores[coarseIdx],
      coarseScores[Math.max(0, coarseIdx - 1)],
      coarseScores[Math.min(coarseScores.length - 1, coarseIdx + 1)]
    );
    const combZ = (localComb - combMean) / combStd;

    // Combined octave-aware score:
    // High periodicity (localComb) + strong beat-grid fit (finalGrid.score) + low-band even-odd consistency
    const acfLag = (60 / roundedBpm) * frameRate;
    const directAcf =
      acfLag < acfFull.length - 1
        ? sampleLinear(acfFull, acfLag) * 0.65 + sampleLinear(acfLow, acfLag) * 0.35
        : 0;
    const offBeatRatio =
      finalGrid.onBeatMean > 1e-5 ? finalGrid.offBeatMean / finalGrid.onBeatMean : 0;
    const prior = 0.86 + 0.14 * computeTempoPrior(roundedBpm);
    const combinedScore =
      finalGrid.score *
      (0.45 + 0.55 * Math.min(1.5, Math.max(0.1, directAcf * 2.5))) *
      (0.7 + 0.3 * finalGrid.lowEvenOddBalance) *
      prior;

    refinedPool.push({
      bpm: roundedBpm,
      gridScore: finalGrid.score,
      combinedScore,
      bestPhaseFrame: finalGrid.bestPhaseFrame,
      onBeatMean: finalGrid.onBeatMean,
      offBeatMean: finalGrid.offBeatMean,
      evenOddBalance: finalGrid.evenOddBalance,
      lowEvenOddBalance: finalGrid.lowEvenOddBalance,
      hitConsistency: finalGrid.hitConsistency,
      sharpness: finalGrid.sharpness,
      combZ,
      directAcf,
      localComb,
      offBeatRatio,
    });
  }

  // Deduplicate close candidates
  refinedPool.sort((a, b) => b.combinedScore - a.combinedScore);
  const uniqueRefined: RefinedCandidate[] = [];
  for (const item of refinedPool) {
    if (!uniqueRefined.some((u) => Math.abs(u.bpm - item.bpm) < 1.5)) {
      uniqueRefined.push(item);
    }
  }

  if (uniqueRefined.length === 0) {
    return emptyUncertain();
  }

  // Octave / metrical disambiguation check:
  // Compare low-band (kick+snare) even/odd symmetry vs off-beat contrast
  let winner = uniqueRefined[0];
  for (let i = 1; i < Math.min(4, uniqueRefined.length); i++) {
    const other = uniqueRefined[i];
    const ratio = other.bpm / winner.bpm;
    if (Math.abs(ratio - 0.5) < 0.04) {
      // Other is half-tempo: prefer half-tempo if winner's low-band hits mostly only on even beats (classic 8th-note hihat halftime!)
      if (
        winner.lowEvenOddBalance < 0.5 &&
        other.offBeatRatio < 0.48 &&
        other.hitConsistency > 0.7 &&
        other.combinedScore > winner.combinedScore * 0.68
      ) {
        winner = other;
      }
    } else if (Math.abs(ratio - 2.0) < 0.08) {
      // Other is double-tempo: prefer double-tempo when winner skipped half-beats AND double-tempo has strong low/mid hits on BOTH odd & even beats
      const winnerSkippedHalfBeats = winner.offBeatRatio > 0.52;
      if (
        (winnerSkippedHalfBeats || other.combinedScore > winner.combinedScore * 0.8) &&
        other.lowEvenOddBalance >= 0.52 &&
        other.hitConsistency >= 0.78 &&
        other.bpm <= 185
      ) {
        winner = other;
      }
    }
  }

  // 6) Check for beatless / ambient / white-noise audio honestly using zero-mean normalized ACF + contrast
  const bestCombZ = Math.max(winner.combZ, (nonZeroScores[nonZeroScores.length - 1] - combMean) / combStd);
  const contrastRatio = winner.onBeatMean / Math.max(1e-4, winner.offBeatMean);
  const hasRealPeriodicBeat =
    winner.hitConsistency >= 0.42 &&
    winner.sharpness >= 1.65 &&
    bestCombZ >= 1.9 &&
    winner.directAcf >= 0.14 &&
    winner.localComb >= 0.22 &&
    (contrastRatio >= 1.2 || winner.sharpness >= 2.4);

  if (!hasRealPeriodicBeat) {
    return emptyUncertain();
  }

  // 7) Detect tempo changes across windows (if active length >= 14s)
  let tempoChanges = false;
  const activeDurationSec = activeLen / effSr;
  if (activeDurationSec >= 14) {
    const winFrames = Math.round(9.0 * frameRate);
    const stepFrames = Math.round(Math.max(4.5, (activeDurationSec - 9.0) / 3) * frameRate);
    const winBpms: number[] = [];
    for (let startF = 0; startF + winFrames <= numFrames; startF += Math.max(1, stepFrames)) {
      const subOnset = onset.subarray(startF, startF + winFrames);
      const subLow = lowFlux.subarray(startF, startF + winFrames);
      const est = estimateWindowBpm(subOnset, subLow, frameRate);
      if (est) {
        winBpms.push(est.bpm);
      }
    }
    if (winBpms.length >= 2) {
      for (let i = 0; i < winBpms.length; i++) {
        for (let j = i + 1; j < winBpms.length; j++) {
          const diff = Math.abs(winBpms[i] - winBpms[j]);
          if (diff > 3.5 && !isOctaveOrMetricMultiple(winBpms[i], winBpms[j])) {
            tempoChanges = true;
            break;
          }
        }
        if (tempoChanges) break;
      }
    }
  }

  // 8) Compute firstBeatOffsetSec in original file coordinates (accounting for leading silence & MP3 padding)
  const periodFrames = (60 / winner.bpm) * frameRate;
  const periodSec = 60 / winner.bpm;
  // Walk phase grid inside active region to find the first beat that carries a real transient hit
  let activePeakMean = 0;
  let activeBeatSamples = 0;
  for (let f = winner.bestPhaseFrame; f < numFrames - 1; f += periodFrames) {
    const val = Math.max(
      sampleLinear(onset, f),
      sampleLinear(onset, f - 1),
      sampleLinear(onset, f + 1)
    );
    activePeakMean += val;
    activeBeatSamples++;
  }
  activePeakMean /= Math.max(1, activeBeatSamples);

  let firstHitFrame = winner.bestPhaseFrame;
  // Guard against wrap-around where phase wrapped close to periodFrames even though beat-0 started near frame 0..3
  if (firstHitFrame > periodFrames * 0.5) {
    const wrappedBack = firstHitFrame - periodFrames;
    if (wrappedBack >= -3) {
      const wCenter = Math.max(0, wrappedBack);
      const wOnset = Math.max(
        sampleLinear(onset, wCenter),
        sampleLinear(onset, wCenter + 1),
        sampleLinear(onset, wCenter + 2)
      );
      const wRms = Math.max(
        sampleLinear(frameRms, wCenter),
        sampleLinear(frameRms, wCenter + 1)
      );
      if (wOnset >= activePeakMean * 0.2 && wRms >= 0.06) {
        firstHitFrame = wCenter;
      }
    }
  }
  for (let f = firstHitFrame; f < numFrames - 1; f += periodFrames) {
    const localOnset = Math.max(
      sampleLinear(onset, f),
      sampleLinear(onset, f - 1),
      sampleLinear(onset, f + 1)
    );
    const localRms = Math.max(
      sampleLinear(frameRms, f),
      sampleLinear(frameRms, f - 1),
      sampleLinear(frameRms, f + 1)
    );
    if (localOnset >= activePeakMean * 0.25 && localRms >= 0.06) {
      firstHitFrame = f;
      break;
    }
  }

  // Refine sample-level transient onset near firstHitFrame (+/- 22 ms)
  const roughSample = Math.round(activeStartSample + firstHitFrame * hop);
  const searchRadius = Math.round(effSr * 0.022);
  const loS = Math.max(0, roughSample - searchRadius);
  const hiS = Math.min(decLen - 1, roughSample + searchRadius);
  let localMaxAmp = 0;
  for (let i = loS; i <= hiS; i++) {
    const a = Math.abs(monoDec[i]);
    if (a > localMaxAmp) localMaxAmp = a;
  }
  let refinedSample = roughSample;
  if (localMaxAmp > 1e-4) {
    const riseThresh = localMaxAmp * 0.22;
    for (let i = loS; i <= hiS; i++) {
      if (Math.abs(monoDec[i]) >= riseThresh) {
        refinedSample = i;
        break;
      }
    }
  }

  let firstBeatOffsetSec = Math.max(0, refinedSample / effSr);
  // If firstBeatOffsetSec is > 1.5 beats after activeStartSec when leading audio actually started earlier, guard it cleanly
  if (firstBeatOffsetSec - activeStartSec > periodSec * 2 && activePeakMean > 0) {
    firstBeatOffsetSec = Math.max(0, activeStartSec + (winner.bestPhaseFrame * hop) / effSr);
  }
  firstBeatOffsetSec = Number(Math.max(0, firstBeatOffsetSec).toFixed(4));

  // 9) Compute honest Confidence Score (0..1) and Level
  const combStrengthNorm = Math.min(1, Math.max(0, (bestCombZ - 1.6) / 3.2));
  const sharpnessNorm = Math.min(1, Math.max(0, (winner.sharpness - 1.35) / 2.2));
  const consistencyNorm = Math.min(1, Math.max(0, winner.hitConsistency));
  let confidenceScore = 0.38 * sharpnessNorm + 0.34 * consistencyNorm + 0.28 * combStrengthNorm;
  if (tempoChanges) confidenceScore *= 0.68;
  if (shortTrack) confidenceScore = Math.min(confidenceScore, 0.44);
  confidenceScore = Number(Math.max(0, Math.min(1, confidenceScore)).toFixed(2));

  let confidence: TempoConfidenceLevel = 'low';
  if (!shortTrack && !tempoChanges && confidenceScore >= 0.72) {
    confidence = 'high';
  } else if (!shortTrack && confidenceScore >= 0.48) {
    confidence = 'medium';
  } else {
    confidence = 'low';
  }

  const uncertain = confidence === 'low';

  // 10) Ranked Candidates list (including Half-time & Double-time within 40..240 BPM)
  const topScore = Math.max(1e-6, winner.combinedScore);
  const candidates: TempoCandidate[] = [
    { bpm: winner.bpm, score: 1.0, relation: 'primary' },
  ];
  const pushCandidate = (bpm: number, rawScore: number, relation: TempoCandidate['relation']) => {
    const rounded = Math.round(bpm * 10) / 10;
    if (rounded < MIN_BPM || rounded > MAX_BPM) return;
    if (candidates.some((c) => Math.abs(c.bpm - rounded) < 1.0)) return;
    candidates.push({
      bpm: rounded,
      score: Number(Math.max(0.05, Math.min(0.99, rawScore / topScore)).toFixed(2)),
      relation,
    });
  };

  // Look up matching refined candidates for half/double/alternate
  const halfTarget = winner.bpm * 0.5;
  if (halfTarget >= MIN_BPM) {
    const foundHalf = uniqueRefined.find((r) => Math.abs(r.bpm - halfTarget) < 2.0);
    pushCandidate(foundHalf?.bpm ?? halfTarget, foundHalf?.combinedScore ?? topScore * 0.55, 'half');
  }
  const doubleTarget = winner.bpm * 2;
  if (doubleTarget <= MAX_BPM) {
    const foundDouble = uniqueRefined.find((r) => Math.abs(r.bpm - doubleTarget) < 2.0);
    pushCandidate(foundDouble?.bpm ?? doubleTarget, foundDouble?.combinedScore ?? topScore * 0.55, 'double');
  }
  for (const r of uniqueRefined) {
    if (candidates.length >= 4) break;
    if (r.bpm !== winner.bpm && r.combinedScore > topScore * 0.45) {
      pushCandidate(r.bpm, r.combinedScore, 'alternate');
    }
  }

  const analysisMs = Math.round(
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs
  );

  return {
    bpm: winner.bpm,
    confidence,
    confidenceScore,
    uncertain,
    candidates,
    tempoChanges,
    firstBeatOffsetSec,
    durationSec: Number(durationSec.toFixed(3)),
    shortTrack,
    analyzedAt,
    analysisMs,
    algorithmVersion: TEMPO_ALGORITHM_VERSION,
  };
}
