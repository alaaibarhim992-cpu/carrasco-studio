import {
  applyMidSideWidth,
  createDeEsserState,
  createGateState,
  createPitchShifterState,
  detectPitchHz,
  nearestChromaticTargetRatio,
  processDeEsserStereo,
  processGateStereo,
  processGranularPitchShiftStereo,
} from '../dsp';
import { isMidiInScale, ScaleId, SCALES } from '../musicTheory';
import { createEffectInstance } from '../presets';
import { AudioAssetRecord, EffectInstance } from '../types';
import { computeWaveformPeaks } from '../wavEncoder';
import { AIVocalOptions, AIVocalPitchStats } from '../types';

function getAllowedPitchClasses(scaleRoot: number, scaleId: ScaleId): number[] {
  const sc = SCALES.find((s) => s.id === scaleId);
  if (!sc || scaleId === 'chromatic') {
    return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  }
  return sc.intervals.map((iv) => (((scaleRoot + iv) % 12) + 12) % 12);
}

export function analyzeVocalPitch(
  channels: Float32Array[],
  sampleRate: number,
  scaleRoot: number,
  scaleId: ScaleId
): AIVocalPitchStats {
  const mono = channels[0] ?? new Float32Array(0);
  const frameSize = 1024;
  const hop = 1024;
  const pitches: number[] = [];
  let inScaleCount = 0;

  for (let i = 0; i + frameSize <= mono.length; i += hop) {
    const slice = mono.subarray(i, i + frameSize);
    const hz = detectPitchHz(slice, sampleRate);
    if (hz && hz >= 70 && hz <= 950) {
      pitches.push(hz);
      const midi = Math.round(69 + 12 * Math.log2(hz / 440));
      if (isMidiInScale(midi, scaleRoot, scaleId)) {
        inScaleCount++;
      }
    }
  }

  if (pitches.length === 0) {
    return {
      averageHz: 0,
      minHz: 0,
      maxHz: 0,
      stabilityPct: 0,
      inScalePct: 0,
      detected: false,
    };
  }

  const sum = pitches.reduce((a, b) => a + b, 0);
  const avg = sum / pitches.length;
  const minHz = Math.min(...pitches);
  const maxHz = Math.max(...pitches);

  let stepDiffSum = 0;
  for (let i = 1; i < pitches.length; i++) {
    const semiDiff = Math.abs(12 * Math.log2(pitches[i] / pitches[i - 1]));
    stepDiffSum += Math.min(12, semiDiff);
  }
  const avgJump = pitches.length > 1 ? stepDiffSum / (pitches.length - 1) : 0;
  const stabilityPct = Math.round(Math.max(35, Math.min(99, 100 - avgJump * 18)));
  const inScalePct = Math.round((inScaleCount / pitches.length) * 100);

  return {
    averageHz: Math.round(avg),
    minHz: Math.round(minHz),
    maxHz: Math.round(maxHz),
    stabilityPct,
    inScalePct,
    detected: true,
  };
}

export async function processVocalAssetAi(
  sourceAsset: AudioAssetRecord,
  options: AIVocalOptions,
  bpm: number
): Promise<{
  processedAsset: AudioAssetRecord;
  harmonyAsset?: AudioAssetRecord;
  adlibsAsset?: AudioAssetRecord;
  recommendedEffects: EffectInstance[];
  pitchStats: AIVocalPitchStats;
}> {
  const sr = sourceAsset.sampleRate || 48000;
  const rawL = sourceAsset.channels[0] ?? new Float32Array(0);
  const rawR = sourceAsset.channels[1] ?? rawL;
  const len = rawL.length;

  let workL: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(len * 4));
  workL.set(rawL);
  let workR: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(len * 4));
  workR.set(rawR);

  // 1. Noise Gate
  if (options.noiseRemovalEnabled && len > 0) {
    const outL = new Float32Array(len);
    const outR = new Float32Array(len);
    processGateStereo(
      workL,
      workR,
      outL,
      outR,
      sr,
      options.noiseThresholdDb,
      0.78,
      createGateState()
    );
    workL = outL;
    workR = outR;
  }

  // 2. Vocal Cleaner (gentle high-pass around 90 Hz to remove rumble)
  if (options.vocalCleanEnabled && len > 0) {
    const rc = 1 / (2 * Math.PI * 92);
    const alpha = rc / (rc + 1 / sr);
    let prevInL = 0;
    let prevOutL = 0;
    let prevInR = 0;
    let prevOutR = 0;
    for (let i = 0; i < len; i++) {
      const hpL = alpha * (prevOutL + workL[i] - prevInL);
      prevInL = workL[i];
      prevOutL = hpL;
      workL[i] = hpL;

      const hpR = alpha * (prevOutR + workR[i] - prevInR);
      prevInR = workR[i];
      prevOutR = hpR;
      workR[i] = hpR;
    }
  }

  // 3. De-Esser
  if (options.deEsserEnabled && len > 0) {
    const outL = new Float32Array(len);
    const outR = new Float32Array(len);
    processDeEsserStereo(
      workL,
      workR,
      outL,
      outR,
      sr,
      6400,
      -26,
      Math.max(2, (options.deEssAmount / 100) * 14),
      2,
      55,
      createDeEsserState()
    );
    workL = outL;
    workR = outR;
  }

  // 4. Pitch Correction / Auto-Tune
  if (options.autoTuneEnabled && options.autoTuneAmount > 0 && len >= 1024) {
    const allowedPcs = getAllowedPitchClasses(options.scaleRoot, options.scaleId);
    const tightness = Math.max(0.1, Math.min(1, options.autoTuneAmount / 100));
    const shifter = createPitchShifterState(4096);
    const tunedL = new Float32Array(len);
    const tunedR = new Float32Array(len);
    const blockSize = 1024;

    for (let pos = 0; pos < len; pos += blockSize) {
      const end = Math.min(len, pos + blockSize);
      const blkL = workL.subarray(pos, end);
      const blkR = workR.subarray(pos, end);
      const detected = blkL.length >= 256 ? detectPitchHz(blkL, sr) : null;
      const ratio = detected
        ? nearestChromaticTargetRatio(detected, tightness, 0.08, allowedPcs)
        : 1;
      const outBlkL = tunedL.subarray(pos, end);
      const outBlkR = tunedR.subarray(pos, end);
      processGranularPitchShiftStereo(blkL, blkR, outBlkL, outBlkR, ratio, 0.85, shifter);
    }
    workL = tunedL;
    workR = tunedR;
  }

  // 5. Enhance / Warmth & Presence + Soft Saturation
  if (options.enhanceEnabled && options.enhanceAmount > 0 && len > 0) {
    const drive = 1 + (options.enhanceAmount / 100) * 0.8;
    const norm = Math.tanh(drive);
    for (let i = 0; i < len; i++) {
      workL[i] = Math.tanh(workL[i] * drive) / norm;
      workR[i] = Math.tanh(workR[i] * drive) / norm;
    }
  }

  // 6. Doubler (Micro Haas + Stereo Widener)
  if (options.doublerEnabled && len > 0) {
    const delaySamples = Math.min(len - 1, Math.round(sr * 0.016));
    const dblL = new Float32Array(len);
    const dblR = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const del = i >= delaySamples ? workR[i - delaySamples] : 0;
      dblL[i] = workL[i] * 0.85 + del * 0.35;
      dblR[i] = workR[i] * 0.85 - del * 0.35;
    }
    const widened = applyMidSideWidth(dblL, dblR, 100 + options.doublerWidth * 0.5, 0, false);
    workL = widened.left;
    workR = widened.right;
  }

  const ts = Date.now();
  const processedAsset: AudioAssetRecord = {
    id: `ai-voc-${ts.toString(36)}`,
    name: `${sourceAsset.name} [AI Tuned]`,
    sampleRate: sr,
    channels: [workL, workR],
    durationSec: sourceAsset.durationSec,
    peaks: computeWaveformPeaks(workL, 140),
    createdAt: ts,
  };

  // Optional Harmony Stem (+4 semitones / +7 semitones)
  let harmonyAsset: AudioAssetRecord | undefined;
  if (options.harmonyEnabled && len > 0) {
    const harmL = new Float32Array(len);
    const harmR = new Float32Array(len);
    const ratio =
      options.harmonyInterval === 'fifth'
        ? Math.pow(2, 7 / 12)
        : Math.pow(2, 4 / 12);
    processGranularPitchShiftStereo(
      workL,
      workR,
      harmL,
      harmR,
      ratio,
      1,
      createPitchShifterState(4096)
    );
    if (options.harmonyInterval === 'third-and-fifth') {
      const fifthL = new Float32Array(len);
      const fifthR = new Float32Array(len);
      processGranularPitchShiftStereo(
        workL,
        workR,
        fifthL,
        fifthR,
        Math.pow(2, 7 / 12),
        1,
        createPitchShifterState(4096)
      );
      for (let i = 0; i < len; i++) {
        harmL[i] = (harmL[i] + fifthL[i]) * 0.48;
        harmR[i] = (harmR[i] + fifthR[i]) * 0.48;
      }
    }
    const widenedHarm = applyMidSideWidth(harmL, harmR, 145, 0, false);
    harmonyAsset = {
      id: `ai-harm-${ts.toString(36)}`,
      name: `${sourceAsset.name} [AI Harmony]`,
      sampleRate: sr,
      channels: [widenedHarm.left, widenedHarm.right],
      durationSec: sourceAsset.durationSec,
      peaks: computeWaveformPeaks(widenedHarm.left, 140),
      createdAt: ts + 1,
    };
  }

  // Optional Ad-libs Echo Throw Stem
  let adlibsAsset: AudioAssetRecord | undefined;
  if (options.adlibsEnabled && len > 0) {
    const delayBeatsSamples = Math.max(256, Math.round((60 / Math.max(60, bpm || 120)) * 0.5 * sr));
    const adL = new Float32Array(len);
    const adR = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const tap1 = i >= delayBeatsSamples ? workL[i - delayBeatsSamples] * 0.45 : 0;
      const tap2 = i >= delayBeatsSamples * 2 ? workR[i - delayBeatsSamples * 2] * 0.25 : 0;
      adL[i] = tap1 + tap2 * 0.4;
      adR[i] = tap2 + tap1 * 0.4;
    }
    adlibsAsset = {
      id: `ai-adlib-${ts.toString(36)}`,
      name: `${sourceAsset.name} [AI Ad-Libs]`,
      sampleRate: sr,
      channels: [adL, adR],
      durationSec: sourceAsset.durationSec,
      peaks: computeWaveformPeaks(adL, 140),
      createdAt: ts + 2,
    };
  }

  const recommendedEffects: EffectInstance[] = [];
  if (options.vocalCleanEnabled) {
    const eq = createEffectInstance('parametric-eq', 'aivoc-eq');
    eq.params = { ...eq.params, b1On: 1, b1Freq: 95, b4Freq: 320, b4Gain: -2.5, b7Gain: 2.5 };
    recommendedEffects.push(eq);
  }
  if (options.deEsserEnabled) {
    const de = createEffectInstance('de-esser', 'aivoc-de');
    de.params = { ...de.params, amount: Math.max(4, Math.round((options.deEssAmount / 100) * 14)) };
    recommendedEffects.push(de);
  }
  if (options.enhanceEnabled) {
    const comp = createEffectInstance('compressor', 'aivoc-comp');
    comp.params = { ...comp.params, threshold: -19, ratio: 3.8, attack: 8, release: 120, makeup: 3.5 };
    recommendedEffects.push(comp);
  }
  if (options.autoTuneEnabled) {
    const ap = createEffectInstance('auto-pitch', 'aivoc-ap');
    ap.params = { ...ap.params, amount: options.autoTuneAmount };
    recommendedEffects.push(ap);
  }

  const pitchStats = analyzeVocalPitch(
    processedAsset.channels,
    sr,
    options.scaleRoot,
    options.scaleId
  );

  return {
    processedAsset,
    harmonyAsset,
    adlibsAsset,
    recommendedEffects,
    pitchStats,
  };
}
