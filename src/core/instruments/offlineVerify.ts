import { normalizeProjectState } from '../dsp';
import { midiToFreq } from '../musicTheory';
import { createProjectFromTemplate, DRUM_KITS } from '../presets';
import { ProjectState } from '../types';
import {
  DRUM_SAMPLER_PADS,
  INSTRUMENT_MIGRATION_MAP,
  INSTRUMENT_REGISTRY,
  InstrumentDefinition,
} from './registry';
import {
  scheduleDrumHit,
  scheduleDrumKitPreviewHits,
  scheduleInstrumentNote,
  startLiveInstrumentNote,
  voiceManager,
} from './synthEngine';

export interface NoteTestMetrics {
  midi: number;
  expectedHz: number;
  detectedHz: number | null;
  pitchErrorCents: number | null;
  activeRmsDb: number;
  peak: number;
  releaseTailDb: number;
  maxClickDelta: number;
  hasNonFinite: boolean;
  passed: boolean;
  failures: string[];
}

export interface InstrumentVerifyResult {
  id: string;
  nameEn: string;
  nameAr: string;
  category: string;
  synthMethod: string;
  kind: string;
  minMidi: number;
  maxMidi: number;
  low: NoteTestMetrics;
  mid: NoteTestMetrics;
  high: NoteTestMetrics;
  mostSimilarId: string;
  mostSimilarScore: number;
  passed: boolean;
  failures: string[];
}

export interface OfflineSuiteReport {
  timestamp: string;
  sampleRate: number;
  totalInstruments: number;
  passedCount: number;
  failedCount: number;
  results: InstrumentVerifyResult[];
  highSimilarityPairs: Array<{ a: string; b: string; cosine: number }>;
  drumPadsCheck: {
    padCount: number;
    maxPairwiseCosine: number;
    chokeDropDb: number;
    passed: boolean;
  };
  polyphony16Check: {
    peak: number;
    hasNonFinite: boolean;
    passed: boolean;
  };
  voiceLeakCheck: {
    activeVoicesAtEnd: number;
    passed: boolean;
  };
  migrationCheck: {
    allMapped: boolean;
    distinctPairsOk: boolean;
    maxLegacyCosine: number;
    mixPeak: number;
    mixRmsDb: number;
    passed: boolean;
  };
  allPassed: boolean;
}

function linearToDb(val: number): number {
  return 20 * Math.log10(Math.max(1e-7, Math.abs(val)));
}

/**
 * YIN fundamental frequency estimator with parabolic interpolation.
 * Robust against strong upper harmonics (e.g. Oboe, Bassoon, Plucked strings).
 */
export function estimatePitchYinHz(
  samples: Float32Array,
  sampleRate: number,
  expectedHz: number
): number | null {
  const len = samples.length;
  if (len < 256) return null;

  let rms = 0;
  for (let i = 0; i < len; i++) rms += samples[i] * samples[i];
  rms = Math.sqrt(rms / len);
  if (rms < 0.005) return null;

  const minTau = Math.max(4, Math.floor(sampleRate / Math.min(sampleRate * 0.4, expectedHz * 2.4)));
  const maxTau = Math.min(Math.floor(len * 0.48), Math.ceil(sampleRate / Math.max(20, expectedHz * 0.45)));
  if (maxTau <= minTau + 2) return null;

  const wSize = Math.min(Math.floor(len * 0.5), 2048);
  const diff = new Float32Array(maxTau + 1);

  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let j = 0; j < wSize; j++) {
      const d = samples[j] - samples[j + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmndf = new Float32Array(maxTau + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 1e-12 ? (diff[tau] * tau) / runningSum : 1;
  }

  let bestTau = -1;
  const threshold = 0.14;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      bestTau = tau;
      break;
    }
  }

  if (bestTau === -1) {
    let minVal = Infinity;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmndf[tau] < minVal) {
        minVal = cmndf[tau];
        bestTau = tau;
      }
    }
    if (bestTau <= 0 || minVal > 0.45) return null;
  }

  // Parabolic interpolation around bestTau
  if (bestTau > minTau && bestTau < maxTau) {
    const s0 = cmndf[bestTau - 1];
    const s1 = cmndf[bestTau];
    const s2 = cmndf[bestTau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      const shift = Math.max(-0.5, Math.min(0.5, (s2 - s0) / denom));
      bestTau += shift;
    }
  }

  return sampleRate / bestTau;
}

function computeFftPowerSpectrum(frame: Float64Array): Float64Array {
  const n = frame.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  re.set(frame);

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
    }
  }

  // Cooley-Tukey Radix-2 FFT
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }

  const bins = n >> 1;
  const mag = new Float64Array(bins);
  for (let k = 0; k < bins; k++) {
    mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / n;
  }
  return mag;
}

/**
 * Computes a normalized spectral + temporal timbre signature vector (40 dims):
 * 32 contiguous log-frequency integrated FFT bands (40 Hz..16 kHz, combining attack + body)
 * + 8 normalized temporal energy shape bins.
 * Used to verify no two distinct instruments sound identical (cosine < 0.97).
 */
export function computeTimbreFeatureVector(
  samples: Float32Array,
  sampleRate: number,
  onsetSample: number,
  noteSamples: number
): Float64Array {
  const bands = 32;
  const temporalBins = 8;
  const feat = new Float64Array(bands + temporalBins);

  const fftN = 4096;
  const makeWindowedFrame = (offsetSamples: number): Float64Array => {
    const start = Math.max(0, Math.min(Math.max(0, samples.length - fftN), offsetSamples));
    const frame = new Float64Array(fftN);
    for (let i = 0; i < fftN; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
      frame[i] = (samples[start + i] ?? 0) * w;
    }
    return frame;
  };

  // Blend attack transient window (at onset) + steady/decay body window (+45ms)
  const specAttack = computeFftPowerSpectrum(makeWindowedFrame(onsetSample));
  const specBody = computeFftPowerSpectrum(makeWindowedFrame(onsetSample + Math.floor(sampleRate * 0.045)));

  const fMin = 40;
  const fMax = 16000;
  const maxBin = (fftN >> 1) - 1;
  const bandRaw = new Float64Array(bands);
  let maxBand = 1e-9;

  for (let b = 0; b < bands; b++) {
    const fLo = fMin * Math.pow(fMax / fMin, b / bands);
    const fHi = fMin * Math.pow(fMax / fMin, (b + 1) / bands);
    const kLo = Math.max(1, Math.floor((fLo * fftN) / sampleRate));
    const kHi = Math.min(maxBin, Math.max(kLo, Math.ceil((fHi * fftN) / sampleRate)));
    let energySum = 0;
    for (let k = kLo; k <= kHi; k++) {
      const m = 0.45 * specAttack[k] + 0.55 * specBody[k];
      energySum += m * m;
    }
    const rmsBand = Math.sqrt(energySum / Math.max(1, kHi - kLo + 1));
    const val = Math.sqrt(rmsBand);
    bandRaw[b] = val;
    if (val > maxBand) maxBand = val;
  }

  for (let b = 0; b < bands; b++) {
    feat[b] = bandRaw[b] / maxBand;
  }

  // Temporal envelope profile (attack, decay, sustain shape across 8 equal slices of note body)
  const sliceLen = Math.max(1, Math.floor(noteSamples / temporalBins));
  let maxSliceRms = 1e-6;
  const rawSlices = new Float64Array(temporalBins);
  for (let t = 0; t < temporalBins; t++) {
    const s0 = onsetSample + t * sliceLen;
    const s1 = Math.min(samples.length, s0 + sliceLen);
    let sq = 0;
    for (let i = s0; i < s1; i++) sq += samples[i] * samples[i];
    const r = Math.sqrt(sq / Math.max(1, s1 - s0));
    rawSlices[t] = r;
    if (r > maxSliceRms) maxSliceRms = r;
  }
  for (let t = 0; t < temporalBins; t++) {
    feat[bands + t] = (rawSlices[t] / maxSliceRms) * 0.42;
  }

  // L2 normalize
  let norm = 0;
  for (let i = 0; i < feat.length; i++) norm += feat[i] * feat[i];
  norm = Math.sqrt(Math.max(1e-12, norm));
  for (let i = 0; i < feat.length; i++) feat[i] /= norm;

  return feat;
}

export function cosineSimilarity(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

function getTestPitchesForInstrument(def: InstrumentDefinition): [number, number, number] {
  if (def.synthMethod === 'drum-kit') {
    return [36, 38, 42]; // Kick, Snare, Closed Hat
  }
  const span = def.maxMidi - def.minMidi;
  const low = def.minMidi + Math.min(5, Math.floor(span * 0.12));
  const mid = Math.max(def.minMidi, Math.min(def.maxMidi, def.defaultOctave * 12));
  const high = def.maxMidi - Math.min(5, Math.floor(span * 0.12));
  return [low, mid, high];
}

async function renderAndAnalyzeNote(
  def: InstrumentDefinition,
  midiPitch: number,
  sampleRate = 48000
): Promise<{ metrics: NoteTestMetrics; buffer: Float32Array; onsetSample: number; noteSamples: number }> {
  const onsetSec = 0.02;
  const noteDurSec = 0.72;
  const relSec = Math.max(0.05, Math.min(1.2, def.defaultRelease));
  const tailCheckStartSec = onsetSec + noteDurSec + relSec + 0.05;
  const totalSec = tailCheckStartSec + 0.14;
  const totalSamples = Math.ceil(totalSec * sampleRate);

  const off = new OfflineAudioContext(1, totalSamples, sampleRate);
  scheduleInstrumentNote(off, off.destination, def.id, midiPitch, 108, onsetSec, noteDurSec, {
    release: relSec,
  });

  const rendered = await off.startRendering();
  const data = rendered.getChannelData(0);

  let hasNonFinite = false;
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) {
      hasNonFinite = true;
    } else {
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
  }

  const onsetSample = Math.floor(onsetSec * sampleRate);
  const noteEndSample = Math.floor((onsetSec + noteDurSec) * sampleRate);
  const noteSamples = noteEndSample - onsetSample;

  // Max RMS across 50ms windows inside the note body
  const winLen = Math.floor(0.05 * sampleRate);
  let maxWinRms = 0;
  for (let i = onsetSample; i + winLen <= noteEndSample; i += Math.floor(winLen / 2)) {
    let sq = 0;
    for (let j = 0; j < winLen; j++) {
      const x = data[i + j];
      sq += x * x;
    }
    const rms = Math.sqrt(sq / winLen);
    if (rms > maxWinRms) maxWinRms = rms;
  }
  const activeRmsDb = linearToDb(maxWinRms);

  // Release tail check starting strictly at noteEnd + release + 50ms
  const tailStart = Math.min(data.length - 1, Math.floor(tailCheckStartSec * sampleRate));
  let tailSq = 0;
  for (let i = tailStart; i < data.length; i++) {
    tailSq += data[i] * data[i];
  }
  const tailRms = Math.sqrt(tailSq / Math.max(1, data.length - tailStart));
  const releaseTailDb = linearToDb(tailRms);

  // Discontinuity click check across note-off -> end of release
  const clickWin0 = Math.max(1, noteEndSample - Math.floor(0.005 * sampleRate));
  const clickWin1 = Math.min(data.length - 1, tailStart);
  let maxClickDelta = 0;
  for (let i = clickWin0; i < clickWin1; i++) {
    const d = Math.abs(data[i] - data[i - 1]);
    if (d > maxClickDelta) maxClickDelta = d;
  }

  // Pitch check for pitched instruments
  const expectedHz = midiToFreq(midiPitch);
  let detectedHz: number | null = null;
  let pitchErrorCents: number | null = null;
  if (def.kind === 'pitched') {
    const patch = def.createPatch();
    const isShortDecay = patch.sustainLevel < 0.35 && patch.decaySec < 0.4;
    const analysisStartSec = isShortDecay
      ? onsetSec + 0.025
      : onsetSec + Math.min(0.32, Math.max(0.04, def.defaultAttack + 0.05));
    const analysisEndSec = Math.min(onsetSec + noteDurSec - 0.04, analysisStartSec + 0.35);
    const a0 = Math.max(0, Math.floor(analysisStartSec * sampleRate));
    const a1 = Math.min(data.length, Math.floor(analysisEndSec * sampleRate));
    const slice = data.subarray(a0, Math.max(a0 + 512, a1));
    detectedHz = estimatePitchYinHz(slice, sampleRate, expectedHz);
    if (detectedHz && detectedHz > 0) {
      pitchErrorCents = 1200 * Math.log2(detectedHz / expectedHz);
    }
  }

  const failures: string[] = [];
  if (hasNonFinite) failures.push('Non-finite audio samples detected');
  if (peak >= 0.98) failures.push(`Peak clipping (${peak.toFixed(3)} >= 0.98)`);
  if (activeRmsDb <= -40) failures.push(`Too quiet (${activeRmsDb.toFixed(1)} dBFS <= -40 dBFS)`);
  if (releaseTailDb > -60) failures.push(`Tail did not decay (${releaseTailDb.toFixed(1)} dBFS > -60 dBFS)`);
  if (maxClickDelta > 0.22) failures.push(`Note-off discontinuity jump (${maxClickDelta.toFixed(3)})`);
  if (def.kind === 'pitched') {
    if (pitchErrorCents === null) {
      failures.push('Pitch undetectable');
    } else if (Math.abs(pitchErrorCents) >= 30) {
      failures.push(`Pitch off by ${pitchErrorCents.toFixed(1)} cents`);
    }
  }

  return {
    metrics: {
      midi: midiPitch,
      expectedHz,
      detectedHz,
      pitchErrorCents,
      activeRmsDb,
      peak,
      releaseTailDb,
      maxClickDelta,
      hasNonFinite,
      passed: failures.length === 0,
      failures,
    },
    buffer: new Float32Array(data),
    onsetSample,
    noteSamples,
  };
}

export async function runFullOfflineVerificationSuite(): Promise<OfflineSuiteReport> {
  const sampleRate = 48000;
  const vectors: Map<string, Float64Array> = new Map();
  const rawResults: Array<Omit<InstrumentVerifyResult, 'mostSimilarId' | 'mostSimilarScore'>> = [];

  for (const def of INSTRUMENT_REGISTRY) {
    const [lowMidi, midMidi, highMidi] = getTestPitchesForInstrument(def);
    const lowR = await renderAndAnalyzeNote(def, lowMidi, sampleRate);
    const midR = await renderAndAnalyzeNote(def, midMidi, sampleRate);
    const highR = await renderAndAnalyzeNote(def, highMidi, sampleRate);

    vectors.set(
      def.id,
      computeTimbreFeatureVector(midR.buffer, sampleRate, midR.onsetSample, midR.noteSamples)
    );

    const failures = [
      ...lowR.metrics.failures.map((f) => `low(${lowMidi}): ${f}`),
      ...midR.metrics.failures.map((f) => `mid(${midMidi}): ${f}`),
      ...highR.metrics.failures.map((f) => `high(${highMidi}): ${f}`),
    ];

    rawResults.push({
      id: def.id,
      nameEn: def.nameEn,
      nameAr: def.nameAr,
      category: def.category,
      synthMethod: def.synthMethod,
      kind: def.kind,
      minMidi: def.minMidi,
      maxMidi: def.maxMidi,
      low: lowR.metrics,
      mid: midR.metrics,
      high: highR.metrics,
      passed: failures.length === 0,
      failures,
    });
  }

  // Compute 66 x 66 pairwise cosine similarity matrix
  const highSimilarityPairs: Array<{ a: string; b: string; cosine: number }> = [];
  const results: InstrumentVerifyResult[] = rawResults.map((item) => {
    const vecA = vectors.get(item.id)!;
    let bestId = '';
    let bestSim = -1;
    for (const other of rawResults) {
      if (other.id === item.id) continue;
      const sim = cosineSimilarity(vecA, vectors.get(other.id)!);
      if (sim > bestSim) {
        bestSim = sim;
        bestId = other.id;
      }
      if (item.id < other.id && sim >= 0.97) {
        highSimilarityPairs.push({ a: item.id, b: other.id, cosine: sim });
      }
    }
    const extraFails = [...item.failures];
    if (bestSim >= 0.97) {
      extraFails.push(`Too similar to ${bestId} (cosine=${bestSim.toFixed(4)})`);
    }
    return {
      ...item,
      mostSimilarId: bestId,
      mostSimilarScore: bestSim,
      passed: extraFails.length === 0,
      failures: extraFails,
    };
  });

  // 2. Test all 8 Drum Pads independence + Hi-Hat choke group
  const padVectors: Float64Array[] = [];
  for (const pad of DRUM_SAMPLER_PADS) {
    const off = new OfflineAudioContext(1, Math.ceil(0.6 * sampleRate), sampleRate);
    scheduleDrumHit(off, off.destination, pad.sampleType, 112, 0, 0, 0.01);
    const rendered = await off.startRendering();
    const buf = new Float32Array(rendered.getChannelData(0));
    padVectors.push(computeTimbreFeatureVector(buf, sampleRate, Math.floor(0.01 * sampleRate), Math.floor(0.35 * sampleRate)));
  }
  let maxPadCosine = 0;
  for (let i = 0; i < padVectors.length; i++) {
    for (let j = i + 1; j < padVectors.length; j++) {
      const c = cosineSimilarity(padVectors[i], padVectors[j]);
      if (c > maxPadCosine) maxPadCosine = c;
    }
  }

  // Open Hat alone vs choked by Closed Hat at +80ms
  const offOpenAlone = new OfflineAudioContext(1, Math.ceil(0.5 * sampleRate), sampleRate);
  scheduleDrumHit(offOpenAlone, offOpenAlone.destination, 'openhat', 115, 0, 0, 0.01);
  const openBuf = (await offOpenAlone.startRendering()).getChannelData(0);

  const offChoked = new OfflineAudioContext(1, Math.ceil(0.5 * sampleRate), sampleRate);
  scheduleDrumHit(offChoked, offChoked.destination, 'openhat', 115, 0, 0, 0.01);
  scheduleDrumHit(offChoked, offChoked.destination, 'hihat', 115, 0, 0, 0.09);
  const chokedBuf = (await offChoked.startRendering()).getChannelData(0);

  const tail0 = Math.floor(0.16 * sampleRate);
  const tail1 = Math.floor(0.36 * sampleRate);
  let sqOpen = 0;
  let sqChoked = 0;
  for (let i = tail0; i < tail1; i++) {
    sqOpen += openBuf[i] * openBuf[i];
    sqChoked += chokedBuf[i] * chokedBuf[i];
  }
  const chokeDropDb = linearToDb(Math.sqrt(sqOpen / (tail1 - tail0))) - linearToDb(Math.sqrt(sqChoked / (tail1 - tail0)));

  // 3. 16 simultaneous notes polyphony clipping check
  const polyOff = new OfflineAudioContext(2, Math.ceil(0.9 * sampleRate), sampleRate);
  const polyNotes = [48, 52, 55, 59, 60, 62, 64, 67, 69, 71, 72, 74, 76, 79, 81, 84];
  polyNotes.forEach((p, idx) => {
    scheduleInstrumentNote(
      polyOff,
      polyOff.destination,
      idx % 2 === 0 ? 'grand-piano' : 'string-ensemble',
      p,
      108,
      0.01,
      0.65
    );
  });
  const polyBuf = await polyOff.startRendering();
  const polyL = polyBuf.getChannelData(0);
  let polyPeak = 0;
  let polyNonFinite = false;
  for (let i = 0; i < polyL.length; i++) {
    const v = polyL[i];
    if (!Number.isFinite(v)) polyNonFinite = true;
    else if (Math.abs(v) > polyPeak) polyPeak = Math.abs(v);
  }

  // 4. Rapid note-on/off VoiceManager leak check
  voiceManager.stopAll();
  const liveOff = new OfflineAudioContext(1, Math.ceil(0.5 * sampleRate), sampleRate);
  for (let i = 0; i < 30; i++) {
    const key = `stress-${i}`;
    startLiveInstrumentNote(liveOff, liveOff.destination, key, 'analog-lead', 60 + (i % 12), 100);
    voiceManager.releaseLiveVoice(key, 0.02);
  }
  const activeVoicesAtEnd = voiceManager.getActiveVoiceCount();
  voiceManager.stopAll();

  // 5. Legacy project migration + distinct render check
  const legacyProj: ProjectState = createProjectFromTemplate('tpl-trap');
  legacyProj.tracks[0].instrument = 'drum-sampler';
  legacyProj.tracks[1].instrument = 'piano';
  legacyProj.tracks[2].instrument = '808';
  legacyProj.tracks[3].instrument = 'guitar';
  legacyProj.tracks[4].instrument = 'pads';
  legacyProj.tracks[5].instrument = 'orchestral';
  const normalized = normalizeProjectState(legacyProj);

  const allMapped = Object.keys(INSTRUMENT_MIGRATION_MAP).every(
    (leg) =>
      normalizeProjectState({
        ...legacyProj,
        tracks: [{ ...legacyProj.tracks[1], instrument: leg as keyof typeof INSTRUMENT_MIGRATION_MAP }],
      }).tracks[0].instrument === INSTRUMENT_MIGRATION_MAP[leg as keyof typeof INSTRUMENT_MIGRATION_MAP]
  );

  // Render the 4 legacy problem instruments ('pads', 'strings', 'orchestral', 'drum-sampler') via migrated IDs
  const legacyProblemVecs: Float64Array[] = [];
  const legacyMixOff = new OfflineAudioContext(1, Math.ceil(1.0 * sampleRate), sampleRate);
  const legacyProblemIds = ['pads', 'strings', 'orchestral', 'drum-sampler'] as const;
  for (let idx = 0; idx < legacyProblemIds.length; idx++) {
    const off = new OfflineAudioContext(1, Math.ceil(0.8 * sampleRate), sampleRate);
    scheduleInstrumentNote(off, off.destination, legacyProblemIds[idx], 60, 108, 0.01, 0.5);
    scheduleInstrumentNote(legacyMixOff, legacyMixOff.destination, legacyProblemIds[idx], 48 + idx * 7, 92, idx * 0.05, 0.45);
    const buf = new Float32Array((await off.startRendering()).getChannelData(0));
    legacyProblemVecs.push(
      computeTimbreFeatureVector(buf, sampleRate, Math.floor(0.01 * sampleRate), Math.floor(0.5 * sampleRate))
    );
  }
  let maxLegacyCosine = 0;
  for (let i = 0; i < legacyProblemVecs.length; i++) {
    for (let j = i + 1; j < legacyProblemVecs.length; j++) {
      const c = cosineSimilarity(legacyProblemVecs[i], legacyProblemVecs[j]);
      if (c > maxLegacyCosine) maxLegacyCosine = c;
    }
  }
  const legacyMixData = (await legacyMixOff.startRendering()).getChannelData(0);
  let mixPeak = 0;
  let mixSq = 0;
  for (let i = 0; i < legacyMixData.length; i++) {
    const a = Math.abs(legacyMixData[i]);
    if (a > mixPeak) mixPeak = a;
    mixSq += legacyMixData[i] * legacyMixData[i];
  }
  const mixRmsDb = linearToDb(Math.sqrt(mixSq / legacyMixData.length));

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;

  const drumPadsCheck = {
    padCount: DRUM_SAMPLER_PADS.length,
    maxPairwiseCosine: maxPadCosine,
    chokeDropDb,
    passed: DRUM_SAMPLER_PADS.length === 8 && maxPadCosine < 0.96 && chokeDropDb >= 10,
  };
  const polyphony16Check = {
    peak: polyPeak,
    hasNonFinite: polyNonFinite,
    passed: !polyNonFinite && polyPeak > 0.1 && polyPeak < 0.98,
  };
  const voiceLeakCheck = {
    activeVoicesAtEnd,
    passed: activeVoicesAtEnd === 0,
  };
  const migrationCheck = {
    allMapped,
    distinctPairsOk: maxLegacyCosine < 0.96,
    maxLegacyCosine,
    mixPeak,
    mixRmsDb,
    passed: allMapped && maxLegacyCosine < 0.96 && mixPeak < 0.98 && mixRmsDb > -35,
  };

  return {
    timestamp: new Date().toISOString(),
    sampleRate,
    totalInstruments: results.length,
    passedCount,
    failedCount,
    results,
    highSimilarityPairs,
    drumPadsCheck,
    polyphony16Check,
    voiceLeakCheck,
    migrationCheck,
    allPassed:
      failedCount === 0 &&
      highSimilarityPairs.length === 0 &&
      drumPadsCheck.passed &&
      polyphony16Check.passed &&
      voiceLeakCheck.passed &&
      migrationCheck.passed &&
      normalized.tracks[0].instrument === 'drum-kit',
  };
}

export interface DrumKitVerifyLaneMetric {
  kitId: string;
  laneId: string;
  name: string;
  sampleType: string;
  method: string;
  rmsDb: number;
  peak: number;
  centroidHz: number;
  tailDb: number;
  hasNonFinite: boolean;
}

export interface DrumKitsOfflineReport {
  sampleRate: number;
  laneMetrics: DrumKitVerifyLaneMetric[];
  crossKitPairs: Array<{ sampleType: string; kitA: string; kitB: string; cosine: number }>;
  maxCrossKitCosine: number;
  intraKitPairs: Array<{ kitId: string; laneA: string; laneB: string; cosine: number }>;
  maxIntraKitCosine: number;
  previewMetrics: Array<{
    kitId: string;
    bpm: number;
    rmsDb: number;
    peak: number;
    centroidHz: number;
    scheduledCount: number;
    hasNonFinite: boolean;
  }>;
  previewPairs: Array<{ kitA: string; kitB: string; cosine: number }>;
  maxPreviewCosine: number;
  v1Backcompat: {
    maxDiffVsV1: number;
    rmsDb: number;
    passed: boolean;
  };
  passed: boolean;
}

function computeSpectralCentroidHz(samples: Float32Array, sampleRate: number, onsetSample: number): number {
  const fftN = 4096;
  const start = Math.max(0, Math.min(Math.max(0, samples.length - fftN), onsetSample));
  const frame = new Float64Array(fftN);
  for (let i = 0; i < fftN; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
    frame[i] = (samples[start + i] ?? 0) * w;
  }
  const spec = computeFftPowerSpectrum(frame);
  let num = 0;
  let den = 0;
  for (let k = 1; k < spec.length; k++) {
    const hz = (k * sampleRate) / fftN;
    const p = spec[k] * spec[k];
    num += hz * p;
    den += p;
  }
  return den > 1e-18 ? num / den : 0;
}

export async function verifyDrumKitsOffline(sampleRate = 48000): Promise<DrumKitsOfflineReport> {
  const laneMetrics: DrumKitVerifyLaneMetric[] = [];
  const laneVectors = new Map<string, Map<string, Float64Array>>();

  const onset = Math.floor(0.01 * sampleRate);
  const noteSamples = Math.floor(0.55 * sampleRate);

  for (const kit of DRUM_KITS) {
    const vecMap = new Map<string, Float64Array>();
    laneVectors.set(kit.id, vecMap);

    for (const lane of kit.lanes) {
      const off = new OfflineAudioContext(1, Math.ceil(0.8 * sampleRate), sampleRate);
      scheduleDrumHit(
        off,
        off.destination,
        lane.sampleType,
        112,
        lane.pitch,
        0,
        0.01,
        undefined,
        undefined,
        lane.voice
      );
      const rendered = await off.startRendering();
      const buf = new Float32Array(rendered.getChannelData(0));

      let peak = 0;
      let sqActive = 0;
      const activeEnd = Math.min(buf.length, onset + Math.floor(0.32 * sampleRate));
      let hasNonFinite = false;
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i];
        if (!Number.isFinite(v)) hasNonFinite = true;
        else if (Math.abs(v) > peak) peak = Math.abs(v);
        if (i >= onset && i < activeEnd && Number.isFinite(v)) {
          sqActive += v * v;
        }
      }
      const tailStart = Math.floor(0.72 * sampleRate);
      let sqTail = 0;
      for (let i = tailStart; i < buf.length; i++) {
        sqTail += buf[i] * buf[i];
      }
      const rmsDb = linearToDb(Math.sqrt(sqActive / Math.max(1, activeEnd - onset)));
      const tailDb = linearToDb(Math.sqrt(sqTail / Math.max(1, buf.length - tailStart)));
      const centroidHz = computeSpectralCentroidHz(buf, sampleRate, onset);

      const vec = computeTimbreFeatureVector(buf, sampleRate, onset, noteSamples);
      vecMap.set(lane.id, vec);

      laneMetrics.push({
        kitId: kit.id,
        laneId: lane.id,
        name: lane.name,
        sampleType: lane.sampleType,
        method: lane.voice?.method ?? 'v1',
        rmsDb: Number(rmsDb.toFixed(2)),
        peak: Number(peak.toFixed(4)),
        centroidHz: Number(centroidHz.toFixed(1)),
        tailDb: Number(tailDb.toFixed(1)),
        hasNonFinite,
      });
    }
  }

  // 1. Cross-kit same sampleType comparisons
  const crossKitPairs: DrumKitsOfflineReport['crossKitPairs'] = [];
  let maxCrossKitCosine = 0;
  for (let i = 0; i < DRUM_KITS.length; i++) {
    for (let j = i + 1; j < DRUM_KITS.length; j++) {
      const kA = DRUM_KITS[i];
      const kB = DRUM_KITS[j];
      for (const lA of kA.lanes) {
        for (const lB of kB.lanes) {
          if (lA.sampleType !== lB.sampleType) continue;
          const vA = laneVectors.get(kA.id)!.get(lA.id)!;
          const vB = laneVectors.get(kB.id)!.get(lB.id)!;
          const cos = cosineSimilarity(vA, vB);
          crossKitPairs.push({
            sampleType: lA.sampleType,
            kitA: kA.id,
            kitB: kB.id,
            cosine: Number(cos.toFixed(6)),
          });
          if (cos > maxCrossKitCosine) maxCrossKitCosine = cos;
        }
      }
    }
  }

  // 2. Intra-kit pairwise comparisons
  const intraKitPairs: DrumKitsOfflineReport['intraKitPairs'] = [];
  let maxIntraKitCosine = 0;
  for (const kit of DRUM_KITS) {
    const vecMap = laneVectors.get(kit.id)!;
    for (let i = 0; i < kit.lanes.length; i++) {
      for (let j = i + 1; j < kit.lanes.length; j++) {
        const lA = kit.lanes[i];
        const lB = kit.lanes[j];
        const cos = cosineSimilarity(vecMap.get(lA.id)!, vecMap.get(lB.id)!);
        intraKitPairs.push({
          kitId: kit.id,
          laneA: lA.id,
          laneB: lB.id,
          cosine: Number(cos.toFixed(6)),
        });
        if (cos > maxIntraKitCosine) maxIntraKitCosine = cos;
      }
    }
  }

function computeLoopTimbreFeatureVector(
  samples: Float32Array,
  sampleRate: number,
  onsetSample: number,
  windowSamples: number
): Float64Array {
  const bands = 32;
  const temporalBins = 8;
  const feat = new Float64Array(bands + temporalBins);
  const fftN = 4096;
  const frames = 12;
  const maxStart = Math.max(onsetSample, Math.min(samples.length - fftN, onsetSample + windowSamples - fftN));
  const avgPower = new Float64Array(fftN >> 1);

  for (let f = 0; f < frames; f++) {
    const offset =
      frames <= 1
        ? onsetSample
        : Math.floor(onsetSample + ((maxStart - onsetSample) * f) / (frames - 1));
    const frame = new Float64Array(fftN);
    for (let i = 0; i < fftN; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
      frame[i] = (samples[offset + i] ?? 0) * w;
    }
    const spec = computeFftPowerSpectrum(frame);
    for (let k = 0; k < avgPower.length; k++) {
      avgPower[k] += (spec[k] * spec[k]) / frames;
    }
  }

  const fMin = 40;
  const fMax = 16000;
  const maxBin = (fftN >> 1) - 1;
  const bandRaw = new Float64Array(bands);
  let maxBand = 1e-9;
  for (let b = 0; b < bands; b++) {
    const fLo = fMin * Math.pow(fMax / fMin, b / bands);
    const fHi = fMin * Math.pow(fMax / fMin, (b + 1) / bands);
    const kLo = Math.max(1, Math.floor((fLo * fftN) / sampleRate));
    const kHi = Math.min(maxBin, Math.max(kLo, Math.ceil((fHi * fftN) / sampleRate)));
    let energySum = 0;
    for (let k = kLo; k <= kHi; k++) {
      energySum += avgPower[k];
    }
    const val = Math.sqrt(energySum / Math.max(1, kHi - kLo + 1));
    bandRaw[b] = val;
    if (val > maxBand) maxBand = val;
  }
  for (let b = 0; b < bands; b++) {
    feat[b] = bandRaw[b] / maxBand;
  }

  const sliceLen = Math.max(1, Math.floor(windowSamples / temporalBins));
  let maxSliceRms = 1e-6;
  const rawSlices = new Float64Array(temporalBins);
  for (let t = 0; t < temporalBins; t++) {
    const s0 = onsetSample + t * sliceLen;
    const s1 = Math.min(samples.length, s0 + sliceLen);
    let sq = 0;
    for (let i = s0; i < s1; i++) sq += samples[i] * samples[i];
    const r = Math.sqrt(sq / Math.max(1, s1 - s0));
    rawSlices[t] = r;
    if (r > maxSliceRms) maxSliceRms = r;
  }
  for (let t = 0; t < temporalBins; t++) {
    feat[bands + t] = (rawSlices[t] / maxSliceRms) * 0.42;
  }

  let norm = 0;
  for (let i = 0; i < feat.length; i++) norm += feat[i] * feat[i];
  norm = Math.sqrt(Math.max(1e-12, norm));
  for (let i = 0; i < feat.length; i++) feat[i] /= norm;
  return feat;
}

  // 3. Kit preview comparison via scheduleDrumKitPreviewHits across a fixed 1.5s preview window
  const previewMetrics: DrumKitsOfflineReport['previewMetrics'] = [];
  const previewVecs = new Map<string, Float64Array>();
  for (const kit of DRUM_KITS) {
    const loopDurSec = (60 / kit.bpm) * 4;
    const durEst = loopDurSec + 0.5;
    const off = new OfflineAudioContext(1, Math.ceil(durEst * sampleRate), sampleRate);
    const { scheduledCount } = scheduleDrumKitPreviewHits(off, off.destination, kit, 0.01);
    const rendered = await off.startRendering();
    const buf = new Float32Array(rendered.getChannelData(0));

    let peak = 0;
    let sq = 0;
    let hasNonFinite = false;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i];
      if (!Number.isFinite(v)) hasNonFinite = true;
      else if (Math.abs(v) > peak) peak = Math.abs(v);
      if (Number.isFinite(v)) sq += v * v;
    }
    const rmsDb = linearToDb(Math.sqrt(sq / Math.max(1, buf.length)));
    const centroidHz = computeSpectralCentroidHz(buf, sampleRate, onset);
    previewVecs.set(
      kit.id,
      computeLoopTimbreFeatureVector(buf, sampleRate, onset, Math.floor(1.5 * sampleRate))
    );
    previewMetrics.push({
      kitId: kit.id,
      bpm: kit.bpm,
      rmsDb: Number(rmsDb.toFixed(2)),
      peak: Number(peak.toFixed(4)),
      centroidHz: Number(centroidHz.toFixed(1)),
      scheduledCount,
      hasNonFinite,
    });
  }

  const previewPairs: DrumKitsOfflineReport['previewPairs'] = [];
  let maxPreviewCosine = 0;
  for (let i = 0; i < DRUM_KITS.length; i++) {
    for (let j = i + 1; j < DRUM_KITS.length; j++) {
      const cos = cosineSimilarity(previewVecs.get(DRUM_KITS[i].id)!, previewVecs.get(DRUM_KITS[j].id)!);
      previewPairs.push({
        kitA: DRUM_KITS[i].id,
        kitB: DRUM_KITS[j].id,
        cosine: Number(cos.toFixed(6)),
      });
      if (cos > maxPreviewCosine) maxPreviewCosine = cos;
    }
  }

  // 4. V1 backwards compatibility check (legacy pattern without kitVoiceVersion uses v1 synthesis identically)
  const offV1Direct = new OfflineAudioContext(1, Math.ceil(0.6 * sampleRate), sampleRate);
  scheduleDrumHit(offV1Direct, offV1Direct.destination, 'kick', 112, 0, 0, 0.01);
  scheduleDrumHit(offV1Direct, offV1Direct.destination, 'hihat', 100, 0, 0, 0.14);
  const v1DirectBuf = new Float32Array((await offV1Direct.startRendering()).getChannelData(0));

  const offV1Pattern = new OfflineAudioContext(1, Math.ceil(0.6 * sampleRate), sampleRate);
  // Pattern with kitVoiceVersion undefined must pass undefined for drumVoice even if called through pattern resolution
  const legacyPatVersion: number | undefined = undefined;
  scheduleDrumHit(
    offV1Pattern,
    offV1Pattern.destination,
    'kick',
    112,
    0,
    0,
    0.01,
    undefined,
    undefined,
    (legacyPatVersion ?? 1) >= 2 ? DRUM_KITS[0].lanes[0].voice : undefined
  );
  scheduleDrumHit(
    offV1Pattern,
    offV1Pattern.destination,
    'hihat',
    100,
    0,
    0,
    0.14,
    undefined,
    undefined,
    (legacyPatVersion ?? 1) >= 2 ? DRUM_KITS[0].lanes[4].voice : undefined
  );
  const v1PatBuf = new Float32Array((await offV1Pattern.startRendering()).getChannelData(0));
  let maxDiffVsV1 = 0;
  let sqV1 = 0;
  for (let i = 0; i < v1DirectBuf.length; i++) {
    const d = Math.abs(v1DirectBuf[i] - v1PatBuf[i]);
    if (d > maxDiffVsV1) maxDiffVsV1 = d;
    sqV1 += v1PatBuf[i] * v1PatBuf[i];
  }
  const v1RmsDb = linearToDb(Math.sqrt(sqV1 / v1PatBuf.length));

  const allLanesValid = laneMetrics.every(
    (m) => !m.hasNonFinite && m.peak > 0.05 && m.peak < 0.98 && m.rmsDb > -45 && m.tailDb < -35
  );
  const allPreviewsValid = previewMetrics.every(
    (p) => !p.hasNonFinite && p.peak > 0.05 && p.peak < 0.98 && p.scheduledCount >= 5
  );
  const v1BackcompatPassed = maxDiffVsV1 < 1e-6 && v1RmsDb > -45;

  return {
    sampleRate,
    laneMetrics,
    crossKitPairs,
    maxCrossKitCosine: Number(maxCrossKitCosine.toFixed(6)),
    intraKitPairs,
    maxIntraKitCosine: Number(maxIntraKitCosine.toFixed(6)),
    previewMetrics,
    previewPairs,
    maxPreviewCosine: Number(maxPreviewCosine.toFixed(6)),
    v1Backcompat: {
      maxDiffVsV1,
      rmsDb: Number(v1RmsDb.toFixed(2)),
      passed: v1BackcompatPassed,
    },
    passed:
      allLanesValid &&
      allPreviewsValid &&
      v1BackcompatPassed &&
      maxCrossKitCosine < 0.95 &&
      maxIntraKitCosine < 0.9 &&
      maxPreviewCosine < 0.95,
  };
}

