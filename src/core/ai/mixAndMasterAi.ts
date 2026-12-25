import {
  applyMidSideWidth,
  computeCompressorTransferDb,
  computeStereoCorrelation,
  createLimiterState,
  dbToGain,
  Eq8BandConfig,
  extractEq8Bands,
  gainToDb,
  processLimiterLookaheadStereo,
} from '../dsp';
import { createEffectInstance } from '../presets';
import { EffectInstance, Language, ProjectState } from '../types';
import {
  OFFLINE_GENERATOR_LABEL_AR,
  OFFLINE_GENERATOR_LABEL_EN,
  requestStructuredAi,
  resolveAiLanguage,
} from './aiClient';
import {
  AIAudioExplainResult,
  AIMasterReport,
  AIMixIssue,
  AIMixMetrics,
  AIMixReport,
  AIMixTrackAdjustment,
  ValidationResult,
} from '../types';

/* -------------------------------------------------------------------------- */
/* ITU-R BS.1770-4 K-Weighting + 4x True Peak (dBTP) + DC + Clipping          */
/* -------------------------------------------------------------------------- */

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function buildKWeightStage1Coeffs(sr: number): BiquadCoeffs {
  // ITU-R BS.1770-4 pre-filter high-shelf prototype
  const f0 = 1681.974450955533;
  const gDb = 3.999843853973347;
  const q = 0.7071752369554196;
  const k = Math.tan((Math.PI * Math.min(f0, sr * 0.45)) / sr);
  const vh = Math.pow(10, gDb / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0 = 1 + k / q + k * k;
  return {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
}

function buildKWeightStage2Coeffs(sr: number): BiquadCoeffs {
  // ITU-R BS.1770-4 revised low-frequency B-weighting (RLB) high-pass
  const f0 = 38.13547087602444;
  const q = 0.5003270373238773;
  const k = Math.tan((Math.PI * Math.min(f0, sr * 0.4)) / sr);
  const a0 = 1 + k / q + k * k;
  return {
    b0: 1 / a0,
    b1: -2 / a0,
    b2: 1 / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
}

function buildEqBandCoeffs(band: Eq8BandConfig, sampleRate: number): BiquadCoeffs | null {
  if (!band.enabled) return null;
  const sr = Math.max(8000, sampleRate || 48000);
  const f0 = Math.max(10, Math.min(sr * 0.48, band.freq));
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
    case 'peaking':
      if (Math.abs(band.gain) < 0.05) return null;
      b0 = 1 + alpha * A;
      b1 = -2 * cosW0;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosW0;
      a2 = 1 - alpha / A;
      break;
    case 'lowshelf': {
      if (Math.abs(band.gain) < 0.05) return null;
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
      if (Math.abs(band.gain) < 0.05) return null;
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
      b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = 2 * (A - 1 - (A + 1) * cosW0);
      a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }
    case 'highpass':
      b0 = (1 + cosW0) / 2;
      b1 = -(1 + cosW0);
      b2 = (1 + cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    case 'lowpass':
      b0 = (1 - cosW0) / 2;
      b1 = 1 - cosW0;
      b2 = (1 - cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    default:
      return null;
  }

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

function applyBiquadInPlace(samples: Float32Array, c: BiquadCoeffs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    samples[i] = y0;
  }
}

// Precompute 8-tap Hamming-windowed sinc interpolation kernels for 4x oversampled True Peak
function buildSincPhaseKernel(frac: number): Float64Array {
  const taps = 8; // k in -3..4
  const kernel = new Float64Array(taps);
  let sum = 0;
  for (let idx = 0; idx < taps; idx++) {
    const k = idx - 3;
    const x = k - frac;
    const sinc = Math.abs(x) < 1e-8 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * (idx + 0.5)) / taps);
    const val = sinc * win;
    kernel[idx] = val;
    sum += val;
  }
  for (let idx = 0; idx < taps; idx++) {
    kernel[idx] /= sum;
  }
  return kernel;
}

const SINC_4X_P1 = buildSincPhaseKernel(0.25);
const SINC_4X_P2 = buildSincPhaseKernel(0.5);
const SINC_4X_P3 = buildSincPhaseKernel(0.75);

function measureChannelTruePeak(samples: Float32Array): number {
  const len = samples.length;
  let maxPeak = 0;
  for (let i = 0; i < len; i++) {
    const a0 = Math.abs(samples[i]);
    if (a0 > maxPeak) maxPeak = a0;

    if (i >= 3 && i + 4 < len) {
      let y1 = 0;
      let y2 = 0;
      let y3 = 0;
      for (let t = 0; t < 8; t++) {
        const s = samples[i - 3 + t];
        y1 += s * SINC_4X_P1[t];
        y2 += s * SINC_4X_P2[t];
        y3 += s * SINC_4X_P3[t];
      }
      const p1 = Math.abs(y1);
      const p2 = Math.abs(y2);
      const p3 = Math.abs(y3);
      if (p1 > maxPeak) maxPeak = p1;
      if (p2 > maxPeak) maxPeak = p2;
      if (p3 > maxPeak) maxPeak = p3;
    } else if (i + 1 < len) {
      const mid = Math.abs(0.5 * (samples[i] + samples[i + 1]));
      if (mid > maxPeak) maxPeak = mid;
    }
  }
  return maxPeak;
}

function measureItuBs1770Loudness(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number
): { integratedLufs: number; shortTermLufs: number; momentaryLufs: number } {
  const len = Math.min(left.length, right.length || left.length);
  if (len === 0) {
    return { integratedLufs: -70, shortTermLufs: -70, momentaryLufs: -70 };
  }

  const sr = Math.max(8000, sampleRate || 44100);
  const c1 = buildKWeightStage1Coeffs(sr);
  const c2 = buildKWeightStage2Coeffs(sr);

  // Run K-weighting cascade per channel and accumulate 100ms sub-block mean-square powers
  const hopSamples = Math.max(64, Math.round(sr * 0.1)); // 100 ms step
  const numHops = Math.max(1, Math.ceil(len / hopSamples));
  const hopPowers = new Float64Array(numHops);
  const hopCounts = new Uint32Array(numHops);

  let l1x1 = 0;
  let l1x2 = 0;
  let l1y1 = 0;
  let l1y2 = 0;
  let l2x1 = 0;
  let l2x2 = 0;
  let l2y1 = 0;
  let l2y2 = 0;

  let r1x1 = 0;
  let r1x2 = 0;
  let r1y1 = 0;
  let r1y2 = 0;
  let r2x1 = 0;
  let r2x2 = 0;
  let r2y1 = 0;
  let r2y2 = 0;

  for (let i = 0; i < len; i++) {
    const xl0 = left[i];
    const xr0 = right.length > i ? right[i] : xl0;

    // Left K-weighting
    const yl1 = c1.b0 * xl0 + c1.b1 * l1x1 + c1.b2 * l1x2 - c1.a1 * l1y1 - c1.a2 * l1y2;
    l1x2 = l1x1;
    l1x1 = xl0;
    l1y2 = l1y1;
    l1y1 = yl1;

    const yl2 = c2.b0 * yl1 + c2.b1 * l2x1 + c2.b2 * l2x2 - c2.a1 * l2y1 - c2.a2 * l2y2;
    l2x2 = l2x1;
    l2x1 = yl1;
    l2y2 = l2y1;
    l2y1 = yl2;

    // Right K-weighting
    const yr1 = c1.b0 * xr0 + c1.b1 * r1x1 + c1.b2 * r1x2 - c1.a1 * r1y1 - c1.a2 * r1y2;
    r1x2 = r1x1;
    r1x1 = xr0;
    r1y2 = r1y1;
    r1y1 = yr1;

    const yr2 = c2.b0 * yr1 + c2.b1 * r2x1 + c2.b2 * r2x2 - c2.a1 * r2y1 - c2.a2 * r2y2;
    r2x2 = r2x1;
    r2x1 = yr1;
    r2y2 = r2y1;
    r2y1 = yr2;

    const hIdx = Math.min(numHops - 1, Math.floor(i / hopSamples));
    hopPowers[hIdx] += yl2 * yl2 + yr2 * yr2;
    hopCounts[hIdx] += 1;
  }

  // Build 400ms (4-hop) overlapping momentary blocks
  const blockHops = Math.min(4, numHops);
  const blockPowers: number[] = [];
  let maxMomentary = -70;

  for (let start = 0; start + blockHops <= numHops; start++) {
    let pwr = 0;
    let cnt = 0;
    for (let j = 0; j < blockHops; j++) {
      pwr += hopPowers[start + j];
      cnt += hopCounts[start + j];
    }
    const z = cnt > 0 ? pwr / cnt : 0;
    blockPowers.push(z);
    if (z > 1e-12) {
      const m = -0.691 + 10 * Math.log10(z);
      if (m > maxMomentary) maxMomentary = m;
    }
  }

  // Build 3.0s (30-hop) short-term loudness max
  const shortHops = Math.min(30, numHops);
  let maxShortTerm = -70;
  for (let start = 0; start + shortHops <= numHops; start++) {
    let pwr = 0;
    let cnt = 0;
    for (let j = 0; j < shortHops; j++) {
      pwr += hopPowers[start + j];
      cnt += hopCounts[start + j];
    }
    const z = cnt > 0 ? pwr / cnt : 0;
    if (z > 1e-12) {
      const st = -0.691 + 10 * Math.log10(z);
      if (st > maxShortTerm) maxShortTerm = st;
    }
  }

  // Gated Integrated LUFS: Stage 1 absolute gate (-70 LUFS)
  const absThresholdZ = Math.pow(10, (-70 + 0.691) / 10);
  const aboveAbs = blockPowers.filter((z) => z > absThresholdZ);
  if (aboveAbs.length === 0) {
    return {
      integratedLufs: -70,
      shortTermLufs: Number(Math.max(-70, maxShortTerm).toFixed(1)),
      momentaryLufs: Number(Math.max(-70, maxMomentary).toFixed(1)),
    };
  }

  const meanAbs = aboveAbs.reduce((a, b) => a + b, 0) / aboveAbs.length;
  const gammaR = -0.691 + 10 * Math.log10(meanAbs) - 10;
  const relThresholdZ = Math.pow(10, (gammaR + 0.691) / 10);
  const aboveRel = aboveAbs.filter((z) => z > relThresholdZ);
  const finalZ =
    aboveRel.length > 0
      ? aboveRel.reduce((a, b) => a + b, 0) / aboveRel.length
      : meanAbs;

  const integratedLufs = Math.max(-70, -0.691 + 10 * Math.log10(Math.max(1e-12, finalZ)));
  return {
    integratedLufs: Number(integratedLufs.toFixed(1)),
    shortTermLufs: Number(Math.max(-70, maxShortTerm).toFixed(1)),
    momentaryLufs: Number(Math.max(-70, maxMomentary).toFixed(1)),
  };
}

export function measureStereoMetrics(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number
): AIMixMetrics {
  const len = Math.min(left.length, right.length || left.length);
  if (len === 0) {
    return {
      lufs: -70,
      shortTermLufs: -70,
      momentaryLufs: -70,
      peakDb: -96,
      truePeakDb: -96,
      dcOffset: 0,
      clippedSamples: 0,
      rmsDb: -96,
      crestFactorDb: 0,
      subDb: -96,
      lowBassDb: -96,
      midDb: -96,
      highDb: -96,
      stereoWidthPct: 0,
      stereoCorrelation: 1,
    };
  }

  const safeRight = right.length >= len ? right : left;

  let peak = 0;
  let sumSq = 0;
  let sumL = 0;
  let sumR = 0;
  let clippedSamples = 0;
  let midSq = 0;
  let sideSq = 0;

  // 1-pole multi-band energy estimators (Sub <90Hz, Bass <260Hz, Mid <3.5kHz, High >3.5kHz)
  const sr = Math.max(8000, sampleRate || 44100);
  const dt = 1 / sr;
  const alphaSub = dt / (1 / (2 * Math.PI * 90) + dt);
  const alphaBass = dt / (1 / (2 * Math.PI * 260) + dt);
  const alphaMid = dt / (1 / (2 * Math.PI * 3500) + dt);

  let lpSub = 0;
  let lpBass = 0;
  let lpMid = 0;

  let subE = 0;
  let bassE = 0;
  let midE = 0;
  let highE = 0;

  for (let i = 0; i < len; i++) {
    const l = left[i];
    const r = safeRight[i];
    const al = Math.abs(l);
    const ar = Math.abs(r);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
    if (al >= 0.999) clippedSamples++;
    if (ar >= 0.999) clippedSamples++;

    sumL += l;
    sumR += r;
    sumSq += (l * l + r * r) * 0.5;

    const mono = 0.5 * (l + r);
    const side = 0.5 * (l - r);
    midSq += mono * mono;
    sideSq += side * side;

    lpSub += alphaSub * (mono - lpSub);
    lpBass += alphaBass * (mono - lpBass);
    lpMid += alphaMid * (mono - lpMid);

    const bandSub = lpSub;
    const bandBass = lpBass - lpSub;
    const bandMid = lpMid - lpBass;
    const bandHigh = mono - lpMid;

    subE += bandSub * bandSub;
    bassE += bandBass * bandBass;
    midE += bandMid * bandMid;
    highE += bandHigh * bandHigh;
  }

  const rms = Math.sqrt(sumSq / len);
  const peakDb = Number(Math.max(-96, peak > 1e-6 ? gainToDb(peak) : -96).toFixed(1));
  const rmsDb = Number(Math.max(-96, rms > 1e-6 ? gainToDb(rms) : -96).toFixed(1));
  const truePeakLin = Math.max(
    measureChannelTruePeak(left.subarray(0, len)),
    measureChannelTruePeak(safeRight.subarray(0, len))
  );
  const truePeakDb = Number(
    Math.max(-96, truePeakLin > 1e-6 ? gainToDb(truePeakLin) : -96).toFixed(2)
  );

  const meanL = sumL / len;
  const meanR = sumR / len;
  const dominantDc = Math.abs(meanL) >= Math.abs(meanR) ? meanL : meanR;
  const dcOffset = Number(dominantDc.toFixed(4));

  const itu = measureItuBs1770Loudness(left.subarray(0, len), safeRight.subarray(0, len), sr);
  const crestFactorDb = Number(Math.max(0, peakDb - rmsDb).toFixed(1));

  const subDb = Number(Math.max(-96, gainToDb(Math.sqrt(subE / len))).toFixed(1));
  const lowBassDb = Number(Math.max(-96, gainToDb(Math.sqrt(bassE / len))).toFixed(1));
  const midDb = Number(Math.max(-96, gainToDb(Math.sqrt(midE / len))).toFixed(1));
  const highDb = Number(Math.max(-96, gainToDb(Math.sqrt(highE / len))).toFixed(1));

  const stereoCorrelation = Number(computeStereoCorrelation(left, safeRight).toFixed(2));
  const widthRatio = midSq > 1e-12 ? Math.sqrt(sideSq / midSq) : 0;
  const stereoWidthPct = Math.round(Math.max(0, Math.min(200, widthRatio * 140)));

  return {
    lufs: itu.integratedLufs,
    shortTermLufs: itu.shortTermLufs,
    momentaryLufs: itu.momentaryLufs,
    peakDb,
    truePeakDb,
    dcOffset,
    clippedSamples,
    rmsDb,
    crestFactorDb,
    subDb,
    lowBassDb,
    midDb,
    highDb,
    stereoWidthPct,
    stereoCorrelation,
  };
}

export function buildMixDiagnosticReport(
  project: ProjectState,
  master: { left: Float32Array; right: Float32Array; sampleRate: number },
  trackAudios: Record<string, { left: Float32Array; right: Float32Array; sampleRate: number }>
): AIMixReport {
  const masterMetrics = measureStereoMetrics(master.left, master.right, master.sampleRate);

  let vocalRmsSum = 0;
  let vocalCount = 0;
  let beatRmsSum = 0;
  let beatCount = 0;

  const issues: AIMixIssue[] = [];
  const adjustments: AIMixTrackAdjustment[] = [];

  for (const tr of project.tracks) {
    const audio = trackAudios[tr.id];
    if (!audio) continue;
    const m = measureStereoMetrics(audio.left, audio.right, audio.sampleRate);
    if (m.rmsDb <= -58) continue;

    if (tr.busTarget === 'vocals' || tr.type === 'audio') {
      vocalRmsSum += m.rmsDb;
      vocalCount++;
    } else {
      beatRmsSum += m.rmsDb;
      beatCount++;
    }

    if (m.peakDb > -0.8 || (m.clippedSamples ?? 0) > 0) {
      issues.push({
        id: `iss-clip-${tr.id}`,
        severity: 'critical',
        issue: `Channel "${tr.name}" is clipping (${m.peakDb} dB peak, ${m.clippedSamples ?? 0} clipped)`,
        issueAr: `القناة "${tr.name}" تتجاوز الحد (${m.peakDb} dB، ${m.clippedSamples ?? 0} عينة مشوهة)`,
        cause: 'Track output gain or instrument transients hit digital 0 dBFS ceiling.',
        causeAr: 'مستوى القناة أو الهجمات الصوتية يلامس سقف 0 dBFS مما يسبب تشويشاً.',
        solution: 'Trim channel fader by -2.5 dB and engage dynamic compressor.',
        solutionAr: 'خفض فيدر القناة بمقدار -2.5 dB مع تفعيل ضاغط ديناميكي.',
        trackId: tr.id,
      });
      adjustments.push({
        trackId: tr.id,
        volume: Number(Math.max(0.4, tr.volume * 0.78).toFixed(2)),
        addCompressor: true,
      });
    }
  }

  const vocalLevelDb = vocalCount > 0 ? Number((vocalRmsSum / vocalCount).toFixed(1)) : null;
  const beatLevelDb = beatCount > 0 ? Number((beatRmsSum / beatCount).toFixed(1)) : null;

  if (vocalLevelDb !== null && beatLevelDb !== null && vocalLevelDb < beatLevelDb - 4) {
    const vocalTrack = project.tracks.find((t) => t.busTarget === 'vocals' || t.type === 'audio');
    issues.push({
      id: 'iss-vocal-buried',
      severity: 'warn',
      issue: 'Vocals sit below the instrumental bed',
      issueAr: 'الفوكال منخفض مقارنة بالموسيقى والإيقاع',
      cause: `Vocal average (${vocalLevelDb} dB) trails beat stems (${beatLevelDb} dB).`,
      causeAr: `متوسط الفوكال (${vocalLevelDb} dB) أقل من خلفية الموسيقى (${beatLevelDb} dB).`,
      solution: 'Boost vocal presence around 3 kHz (+2.5 dB) and gently carve 280 Hz mud.',
      solutionAr: 'تعزيز وضوح الفوكال حول 3 kHz (+2.5 dB) وتخفيف التراكم حول 280 Hz.',
      trackId: vocalTrack?.id,
    });
    if (vocalTrack) {
      adjustments.push({
        trackId: vocalTrack.id,
        volume: Number(Math.min(1.05, vocalTrack.volume * 1.15).toFixed(2)),
        eqPatch: { b4Freq: 280, b4Gain: -2.2, b5Freq: 3100, b5Gain: 2.5 },
        addCompressor: true,
      });
    }
  }

  const subHeavy = masterMetrics.subDb > masterMetrics.midDb + 5;
  if (subHeavy) {
    issues.push({
      id: 'iss-sub-heavy',
      severity: 'warn',
      issue: 'Sub & low-bass buildup detected',
      issueAr: 'تراكم زائد في الترددات المنخفضة (Sub / Bass)',
      cause: `Sub energy (${masterMetrics.subDb} dB) outweighs midrange clarity (${masterMetrics.midDb} dB).`,
      causeAr: `طاقة الـ Sub (${masterMetrics.subDb} dB) أعلى من اللازم مقارنة بالـ Midrange.`,
      solution: 'Apply high-pass cleanup at 32 Hz and carve 220 Hz low-mid buildup on master EQ.',
      solutionAr: 'تطبيق High-Pass عند 32 Hz وتنظيف التداخل حول 220 Hz في الماستر.',
    });
  }

  const dullHighs = masterMetrics.midDb > -65 && masterMetrics.highDb < masterMetrics.midDb - 9;
  if (dullHighs) {
    issues.push({
      id: 'iss-dull-highs',
      severity: 'warn',
      issue: 'Top-end air & presence are recessed',
      issueAr: 'نطاق الترددات العالية (Air / Presence) خافت قليلاً',
      cause: `High energy (${masterMetrics.highDb} dB) trails midrange (${masterMetrics.midDb} dB).`,
      causeAr: `طاقة العالي (${masterMetrics.highDb} dB) أقل من الوسط (${masterMetrics.midDb} dB).`,
      solution: 'Add a gentle +2 dB high-shelf lift above 9.5 kHz.',
      solutionAr: 'رفع خفيف +2 dB فوق 9.5 kHz لإبراز الوضوح واللمعة.',
    });
  }

  const widePhaseRisk = masterMetrics.stereoCorrelation < 0.2;
  if (widePhaseRisk) {
    issues.push({
      id: 'iss-phase-wide',
      severity: 'warn',
      issue: `Low stereo phase correlation (${masterMetrics.stereoCorrelation})`,
      issueAr: `توافق الستيريو منخفض (${masterMetrics.stereoCorrelation})`,
      cause: 'Wide L/R phase differences may thin out on mono phone speakers.',
      causeAr: 'اتساع الستيريو المفرط قد يضعف الصوت عند التشغيل Mono.',
      solution: 'Tighten stereo imager width slightly and anchor bass/kick to center.',
      solutionAr: 'ضبط عرض الستيريو وتثبيت الـ Kick والـ Bass في المنتصف.',
    });
  }

  const masterPeakOver =
    (masterMetrics.truePeakDb ?? masterMetrics.peakDb) > -0.8 ||
    (masterMetrics.clippedSamples ?? 0) > 0;
  if (masterPeakOver) {
    issues.push({
      id: 'iss-master-truepeak',
      severity: 'critical',
      issue: `Master True Peak exceeds safe ceiling (${masterMetrics.truePeakDb ?? masterMetrics.peakDb} dBTP, ${masterMetrics.clippedSamples ?? 0} clipped)`,
      issueAr: `قمة True Peak للماستر تتجاوز السقف الآمن (${masterMetrics.truePeakDb ?? masterMetrics.peakDb} dBTP، ${masterMetrics.clippedSamples ?? 0} عينة)`,
      cause: 'Master bus peaks cross -0.8 dBTP, risking codec distortion on streaming/phones.',
      causeAr: 'تجاوز سقف -0.8 dBTP قد يسبب تشوهاً عند الضغط أو السماعات.',
      solution: 'Engage protective True-Peak limiter (-1.0 dBTP ceiling) on Master Bus.',
      solutionAr: 'تفعيل Limiter مع سقف حماية -1.0 dBTP على قناة الماستر.',
    });
  }

  if (Math.abs(masterMetrics.dcOffset ?? 0) > 0.015) {
    issues.push({
      id: 'iss-dc-offset',
      severity: 'warn',
      issue: `Noticeable DC offset detected (${masterMetrics.dcOffset})`,
      issueAr: `تم رصد إزاحة تيار مستمر DC Offset (${masterMetrics.dcOffset})`,
      cause: 'Asymmetric waveform bias wastes digital headroom and causes edit clicks.',
      causeAr: 'انحياز الموجة يستهلك الهيدروم ويسبب طقطقة عند القص.',
      solution: 'Enable 28–32 Hz high-pass filter on Master EQ to eliminate subsonic DC.',
      solutionAr: 'تفعيل مرشح High-Pass عند 28–32 Hz لإزالة الـ DC وتنظيف الهيدروم.',
    });
  }

  if (issues.length === 0) {
    issues.push({
      id: 'iss-clean-mix',
      severity: 'good',
      issue: 'Mix headroom & tonal balance look solid',
      issueAr: 'توازن المكس والمساحة الديناميكية بحالة ممتازة',
      cause: `Integrated ${masterMetrics.lufs} LUFS, True Peak ${masterMetrics.truePeakDb ?? masterMetrics.peakDb} dBTP, correlation ${masterMetrics.stereoCorrelation}.`,
      causeAr: `الشدة ${masterMetrics.lufs} LUFS مع True Peak ${masterMetrics.truePeakDb ?? masterMetrics.peakDb} dBTP وتوافق ${masterMetrics.stereoCorrelation}.`,
      solution: 'Apply gentle bus glue + protective -1.0 dBTP limiter.',
      solutionAr: 'تطبيق ضغط تجميعي خفيف مع Limiter حماية عند -1.0 dBTP.',
    });
  }

  // Always build real corrective masterEffects chain (merging/preserving user effects cleanly)
  const masterEffects: EffectInstance[] = project.masterEffects.map((fx) => ({
    ...fx,
    params: { ...fx.params },
  }));

  const upsertMasterFx = (fx: EffectInstance) => {
    const idx = masterEffects.findIndex((existing) => existing.type === fx.type);
    if (idx >= 0) {
      masterEffects[idx] = {
        ...masterEffects[idx],
        enabled: true,
        params: { ...masterEffects[idx].params, ...fx.params },
      };
    } else {
      masterEffects.push(fx);
    }
  };

  if (subHeavy || dullHighs || Math.abs(masterMetrics.dcOffset ?? 0) > 0.015) {
    const eq = createEffectInstance('parametric-eq', 'aimix-master-eq');
    eq.params = {
      ...eq.params,
      b1On: 1,
      b1Freq: 32,
      b2Freq: 70,
      b2Gain: subHeavy ? -2.2 : 0,
      b4Freq: 220,
      b4Gain: subHeavy ? -1.8 : 0,
      b7Freq: 10000,
      b7Gain: dullHighs ? 2.0 : 0.4,
    };
    upsertMasterFx(eq);
  }

  if (widePhaseRisk) {
    const widener = createEffectInstance('stereo-widener', 'aimix-master-widener');
    widener.params = { ...widener.params, width: 88 };
    upsertMasterFx(widener);
  }

  const limiter = createEffectInstance('limiter', 'aimix-master-lim');
  limiter.params = {
    ...limiter.params,
    inputGain: 0,
    threshold: -1.8,
    ceiling: masterPeakOver ? -1.0 : -0.8,
    release: 65,
    lookahead: 3,
    truePeak: 1,
  };
  upsertMasterFx(limiter);

  return {
    masterMetrics,
    vocalLevelDb,
    beatLevelDb,
    issues,
    adjustments,
    masterEffects,
  };
}

export function buildMasterAnalysisReport(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  genre?: string,
  options?: { targetLufs?: number; targetCeilingDb?: number }
): AIMasterReport {
  const currentMetrics = measureStereoMetrics(left, right, sampleRate);
  const isClubGenre = /trap|drill|shaabi|house|mahraganat|reggaeton|afrobeat/i.test(genre ?? '');
  const defaultTargetLufs = isClubGenre ? -9.5 : -14.0;
  const targetLufs =
    typeof options?.targetLufs === 'number' && Number.isFinite(options.targetLufs)
      ? Math.max(-24, Math.min(-6, Number(options.targetLufs.toFixed(1))))
      : defaultTargetLufs;
  const targetCeilingDb =
    typeof options?.targetCeilingDb === 'number' && Number.isFinite(options.targetCeilingDb)
      ? Math.max(-3.0, Math.min(-0.1, Number(options.targetCeilingDb.toFixed(1))))
      : targetLufs >= -11
      ? -0.5
      : -1.0;

  // Compute realistic limiter input drive within canonical catalog range (-6..16 dB)
  const rawDelta = targetLufs - Math.max(-36, currentMetrics.lufs);
  const neededDrive = Math.max(-4, Math.min(16, Number(rawDelta.toFixed(1))));

  const subVsMid = currentMetrics.subDb - currentMetrics.midDb;
  const bassVsMid = currentMetrics.lowBassDb - currentMetrics.midDb;
  const highVsMid = currentMetrics.highDb - currentMetrics.midDb;

  const lowShelfGain =
    subVsMid > 4 ? -2.2 : subVsMid < -5 ? 1.8 : 0.4;
  const lowMidCut = bassVsMid > 2.5 ? -2.5 : -1.0;
  const highShelfGain =
    highVsMid < -7 ? 2.4 : highVsMid > 1.5 ? -1.6 : 0.8;

  const eq = createEffectInstance('parametric-eq', 'aimast-eq');
  eq.params = {
    ...eq.params,
    b1On: 1,
    b1Freq: 28,
    b2Freq: 65,
    b2Gain: Number(lowShelfGain.toFixed(1)),
    b4Freq: 260,
    b4Gain: Number(lowMidCut.toFixed(1)),
    b7Freq: 10000,
    b7Gain: Number(highShelfGain.toFixed(1)),
  };

  const glueThresh = Math.max(-26, Math.min(-10, Math.round(currentMetrics.rmsDb + 4)));
  const comp = createEffectInstance('compressor', 'aimast-glue');
  comp.params = {
    ...comp.params,
    threshold: glueThresh,
    ratio: isClubGenre ? 2.8 : 2.2,
    attack: 22,
    release: 150,
    knee: 6,
    makeup: 1.5,
  };

  const widener = createEffectInstance('stereo-widener', 'aimast-wide');
  const widthTarget =
    currentMetrics.stereoCorrelation < 0.2
      ? 88
      : currentMetrics.stereoWidthPct < 55
      ? 118
      : 104;
  widener.params = {
    ...widener.params,
    width: widthTarget,
  };

  const limiter = createEffectInstance('limiter', 'aimast-lim');
  limiter.params = {
    ...limiter.params,
    inputGain: neededDrive,
    threshold: Math.min(-1.2, targetCeilingDb - 0.8),
    ceiling: targetCeilingDb,
    release: 55,
    lookahead: 3,
    truePeak: 1,
  };

  const warningsEn: string[] = [];
  const warningsAr: string[] = [];
  if ((currentMetrics.clippedSamples ?? 0) > 0) {
    warningsEn.push(`${currentMetrics.clippedSamples} clipped samples detected`);
    warningsAr.push(`تم رصد ${currentMetrics.clippedSamples} عينة clipped`);
  }
  if (Math.abs(currentMetrics.dcOffset ?? 0) > 0.015) {
    warningsEn.push(`DC offset ${currentMetrics.dcOffset}`);
    warningsAr.push(`DC offset بقيمة ${currentMetrics.dcOffset}`);
  }
  const extraEn = warningsEn.length > 0 ? ` Alerts: ${warningsEn.join('; ')}.` : '';
  const extraAr = warningsAr.length > 0 ? ` تنبيهات: ${warningsAr.join('، ')}.` : '';

  return {
    summary: `Measured ${currentMetrics.lufs} LUFS (short-term ${currentMetrics.shortTermLufs ?? currentMetrics.lufs} LUFS, True Peak ${currentMetrics.truePeakDb ?? currentMetrics.peakDb} dBTP). Chain targets ${targetLufs} LUFS with ceiling ${targetCeilingDb} dBTP.${extraEn}`,
    summaryAr: `الشدة المقاسة ${currentMetrics.lufs} LUFS (قصيرة المدى ${currentMetrics.shortTermLufs ?? currentMetrics.lufs}، True Peak ${currentMetrics.truePeakDb ?? currentMetrics.peakDb} dBTP). السلسلة تستهدف ${targetLufs} LUFS بسقف ${targetCeilingDb} dBTP.${extraAr}`,
    currentMetrics,
    targetLufs,
    targetCeilingDb,
    recommendedExport: {
      sampleRate: 48000,
      bitDepth: 24,
    },
    masterEffects: [eq, comp, widener, limiter],
    masterVolume: 0.94,
  };
}

function applyOfflineCompressorStereo(
  inL: Float32Array,
  inR: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sampleRate: number,
  params: Record<string, number>
): void {
  const sr = Math.max(8000, sampleRate || 44100);
  const inputGain = dbToGain(params.inputGain ?? 0);
  const thresholdDb = params.threshold ?? -18;
  const ratio = Math.max(1, params.ratio ?? 2.4);
  const kneeDb = Math.max(0, params.knee ?? 6);
  const makeupDb = params.makeup ?? 0;
  const atkCoeff = Math.exp(-1 / (Math.max(0.0005, (params.attack ?? 18) / 1000) * sr));
  const relCoeff = Math.exp(-1 / (Math.max(0.01, (params.release ?? 150) / 1000) * sr));

  let env = 0;
  for (let i = 0; i < inL.length; i++) {
    const xL = inL[i] * inputGain;
    const xR = (inR[i] ?? inL[i]) * inputGain;
    const det = Math.max(Math.abs(xL), Math.abs(xR));
    if (det > env) {
      env = atkCoeff * env + (1 - atkCoeff) * det;
    } else {
      env = relCoeff * env + (1 - relCoeff) * det;
    }
    const envDb = env > 1e-6 ? gainToDb(env) : -96;
    const targetOutDb = computeCompressorTransferDb(envDb, thresholdDb, ratio, kneeDb, makeupDb);
    const totalGain = dbToGain(targetOutDb - envDb);
    outL[i] = xL * totalGain;
    outR[i] = xR * totalGain;
  }
}

export function renderMasteredPreviewBuffers(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  report: AIMasterReport
): {
  afterLeft: Float32Array;
  afterRight: Float32Array;
  afterMetrics: AIMixMetrics;
} {
  const len = Math.min(left.length, right.length || left.length);
  const workL = new Float32Array(len);
  const workR = new Float32Array(len);
  workL.set(left.subarray(0, len));
  workR.set((right.length >= len ? right : left).subarray(0, len));

  let curL = workL;
  let curR = workR;

  for (const fx of report.masterEffects) {
    if (!fx.enabled) continue;
    if (fx.type === 'parametric-eq') {
      const bands = extractEq8Bands(fx.params);
      for (const band of bands) {
        const coeffs = buildEqBandCoeffs(band, sampleRate);
        if (!coeffs) continue;
        applyBiquadInPlace(curL, coeffs);
        applyBiquadInPlace(curR, coeffs);
      }
    } else if (fx.type === 'compressor') {
      const compL = new Float32Array(len);
      const compR = new Float32Array(len);
      applyOfflineCompressorStereo(curL, curR, compL, compR, sampleRate, fx.params);
      curL = compL;
      curR = compR;
    } else if (fx.type === 'stereo-widener') {
      const widened = applyMidSideWidth(curL, curR, fx.params.width ?? 100, 0, false);
      curL = widened.left;
      curR = widened.right;
    } else if (fx.type === 'limiter') {
      const limL = new Float32Array(len);
      const limR = new Float32Array(len);
      processLimiterLookaheadStereo(
        curL,
        curR,
        limL,
        limR,
        sampleRate,
        fx.params.inputGain ?? 0,
        fx.params.threshold ?? -1.8,
        fx.params.ceiling ?? report.targetCeilingDb ?? -0.5,
        fx.params.release ?? 55,
        fx.params.lookahead ?? 3,
        (fx.params.truePeak ?? 1) >= 0.5,
        fx.params.outputGain ?? 0,
        createLimiterState(1024)
      );
      curL = limL;
      curR = limR;
    }
  }

  return {
    afterLeft: curL,
    afterRight: curR,
    afterMetrics: measureStereoMetrics(curL, curR, sampleRate),
  };
}

function validateExplainResponse(raw: unknown): ValidationResult<{
  summary: string;
  actions: string[];
  warnings: string[];
}> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['Response must be an object'] };
  }
  const obj = raw as Record<string, unknown>;
  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  if (!summary) {
    return { ok: false, errors: ['summary is required'] };
  }
  const actions = Array.isArray(obj.actions)
    ? obj.actions.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 6)
    : [];
  const warnings = Array.isArray(obj.warnings)
    ? obj.warnings.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 4)
    : [];
  return { ok: true, data: { summary, actions, warnings } };
}

function buildOfflineAudioMetricsExplanation(opts: {
  toolType: 'mix' | 'master' | 'audio-tools';
  metrics: Partial<AIMixMetrics> & { bpm?: number; keyLabel?: string; dynamicRangeDb?: number };
  issues?: string[];
  targetLufs?: number;
  targetCeilingDb?: number;
  lang: Language;
  source: 'offline-generator' | 'offline-fallback';
  fallbackReason?: string;
}): AIAudioExplainResult {
  const isAr = opts.lang === 'ar';
  const m = opts.metrics;
  const actions: string[] = [];
  const warnings: string[] = [];

  if (typeof m.truePeakDb === 'number' && m.truePeakDb > -1.0) {
    warnings.push(
      isAr
        ? `قيمة True Peak (${m.truePeakDb} dBTP) قريبة جداً من الصفر؛ يفضل -1.0 dBTP.`
        : `True Peak (${m.truePeakDb} dBTP) exceeds -1.0 dBTP streaming safety margin.`
    );
    actions.push(
      isAr ? 'اخفض السقف عبر Limiter إلى -1.0 dBTP.' : 'Set True-Peak Limiter ceiling to -1.0 dBTP.'
    );
  }
  if ((m.clippedSamples ?? 0) > 0) {
    warnings.push(
      isAr
        ? `تم رصد ${m.clippedSamples} عينة مشوهة (Clipped).`
        : `${m.clippedSamples} clipped digital samples detected.`
    );
  }
  if (typeof m.dcOffset === 'number' && Math.abs(m.dcOffset) > 0.015) {
    warnings.push(
      isAr
        ? `إزاحة DC Offset مرتفعة (${m.dcOffset})؛ فعّل High-Pass عند 30 Hz.`
        : `DC offset (${m.dcOffset}) wastes headroom; engage a 30 Hz high-pass filter.`
    );
  }
  if (typeof m.subDb === 'number' && typeof m.midDb === 'number' && m.subDb > m.midDb + 5) {
    actions.push(
      isAr
        ? 'خفف الترددات المنخفضة تحت 90 Hz بمقدار 2 dB لزيادة الوضوح.'
        : 'Cut excess sub energy (<90 Hz) by ~2 dB so mids punch through.'
    );
  }
  if (actions.length === 0) {
    actions.push(
      isAr
        ? `حافظ على الشدة قرب ${opts.targetLufs ?? -14} LUFS وتأكد من بقاء True Peak تحت ${opts.targetCeilingDb ?? -1.0} dBTP.`
        : `Target ${opts.targetLufs ?? -14} LUFS integrated while keeping True Peak below ${opts.targetCeilingDb ?? -1.0} dBTP.`
    );
  }

  const lufsText = typeof m.lufs === 'number' ? `${m.lufs} LUFS` : 'measured dynamics';
  const tpText =
    typeof m.truePeakDb === 'number'
      ? `${m.truePeakDb} dBTP`
      : typeof m.peakDb === 'number'
      ? `${m.peakDb} dBFS`
      : '';
  const summary = isAr
    ? `ملخص القياس المحلي: الشدة ${lufsText}${tpText ? ` · القمة ${tpText}` : ''}${m.keyLabel ? ` · المقام ${m.keyLabel}` : ''}.`
    : `Measured metrics summary: ${lufsText}${tpText ? ` · Peak ${tpText}` : ''}${m.keyLabel ? ` · Key ${m.keyLabel}` : ''}.`;

  return {
    summary,
    actions,
    warnings,
    source: opts.source,
    sourceLabel: isAr ? OFFLINE_GENERATOR_LABEL_AR : OFFLINE_GENERATOR_LABEL_EN,
    fallbackReason: opts.fallbackReason,
  };
}

export async function requestAudioMetricsExplanation(opts: {
  toolType: 'mix' | 'master' | 'audio-tools';
  metrics: Partial<AIMixMetrics> & { bpm?: number; keyLabel?: string; dynamicRangeDb?: number };
  issues?: string[];
  targetLufs?: number;
  targetCeilingDb?: number;
  genre?: string;
  lang: Language;
  signal?: AbortSignal;
}): Promise<AIAudioExplainResult> {
  const uiLang = resolveAiLanguage(opts.lang);

  // Build strictly compact numeric summary — zero audio buffers ever sent
  const compactMetrics = {
    lufs: opts.metrics.lufs,
    shortTermLufs: opts.metrics.shortTermLufs,
    momentaryLufs: opts.metrics.momentaryLufs,
    peakDb: opts.metrics.peakDb,
    truePeakDb: opts.metrics.truePeakDb,
    dcOffset: opts.metrics.dcOffset,
    clippedSamples: opts.metrics.clippedSamples,
    rmsDb: opts.metrics.rmsDb,
    crestFactorDb: opts.metrics.crestFactorDb,
    subDb: opts.metrics.subDb,
    lowBassDb: opts.metrics.lowBassDb,
    midDb: opts.metrics.midDb,
    highDb: opts.metrics.highDb,
    stereoWidthPct: opts.metrics.stereoWidthPct,
    stereoCorrelation: opts.metrics.stereoCorrelation,
    bpm: opts.metrics.bpm,
    keyLabel: opts.metrics.keyLabel,
    dynamicRangeDb: opts.metrics.dynamicRangeDb,
  };

  const outcome = await requestStructuredAi<{
    summary: string;
    actions: string[];
    warnings: string[];
  }>({
    tool: 'audio',
    endpoint: '/api/ai/audio/explain',
    body: {
      toolType: opts.toolType,
      metrics: compactMetrics,
      issues: (opts.issues ?? []).slice(0, 8),
      targetLufs: opts.targetLufs,
      targetCeilingDb: opts.targetCeilingDb,
      genre: opts.genre,
    },
    extractPayload: (json) => json.explanation ?? json,
    validate: validateExplainResponse,
    lang: uiLang,
    signal: opts.signal,
    bypassDebounce: true,
  });

  if (outcome.ok) {
    return {
      ...outcome.data,
      source: 'online-ai',
      sourceLabel: `Gemini AI · ${outcome.modelId}`,
      modelId: outcome.modelId,
    };
  }

  if (outcome.shouldFallback) {
    return buildOfflineAudioMetricsExplanation({
      ...opts,
      lang: uiLang,
      source: outcome.code === 'offline' ? 'offline-generator' : 'offline-fallback',
      fallbackReason: outcome.error,
    });
  }

  throw new Error(outcome.error);
}
