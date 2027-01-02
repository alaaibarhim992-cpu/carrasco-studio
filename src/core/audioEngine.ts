import { renderInSegments, renderScheduled, type SegmentEvent, type TimedEvent } from './offlineScheduler';
import {
  applyMidSideWidth,
  computeFormantShiftFreqs,
  computeStereoCorrelation,
  createDeEsserState,
  createGateState,
  createLimiterState,
  createPitchShifterState,
  createTransientState,
  dbToGain,
  detectPitchHz,
  extractEq8Bands,
  gainToDb,
  makeSaturationTransferCurve,
  nearestChromaticTargetRatio,
  normalizeProjectState,
  processDeEsserStereo,
  processExpanderStereo,
  processGateStereo,
  processGranularPitchShiftStereo,
  processLimiterLookaheadStereo,
  processTransientStereo,
  sampleAutomationValue,
} from './dsp';
import { clearAutoTuneTelemetry, createAutoTuneState, processAutoTuneStereo, readAutoTuneParams } from './autotuneDsp';
import { computeAudioNodePoolDiff, getEffectPoolKey } from './effectChainLogic';
import {
  isWorkletRegistered,
  LIMITER_WORKLET_NAME,
  MIC_CAPTURE_WORKLET_NAME,
  registerCarrascoWorklets,
} from './fxWorklets';
import { getStepTimeWithSwing } from './musicTheory';
import { computeWaveformPeaks } from './wavEncoder';
import {
  AudioAssetRecord,
  BusId,
  Clip,
  DrumLane,
  DrumLaneVoiceSpec,
  DrumSampleType,
  EffectInstance,
  InstrumentControlSettings,
  InstrumentId,
  MidiNote,
  ProjectState,
  Track,
} from './types';
import { isBusAudibleInMix, isTrackAudibleInMix, MIXER_BUS_ORDER, MIXER_CLIP_THRESHOLD } from './mixerLogic';
import { validateAudioFile } from './waveformCache';
import { resolveInstrumentId } from './instruments/registry';
import {
  computeAudioClipScheduleDecision,
  computeLoopSchedulerWindows,
  computeScheduledEventTiming,
  getAdaptiveSchedulerConfig,
  hasOfflineJsProcessorEffects,
  makeAudioClipInstanceKey,
  MeterSnapshotDetailMode,
  MeterSnapshotOptions,
  ScheduledEventRegistry,
  trimLatencyCompensationFrames,
} from './schedulerLogic';
import { buildProFilter } from './proFilters';
import { beatClock } from './rhythmDsp';
import {
  ScheduledAudioHandle,
  scheduleDrumHit,
  scheduleDrumKitPreviewHits,
  scheduleInstrumentNote,
  startLiveInstrumentNote,
  SynthEngineTrackParams,
  voiceManager,
} from './instruments/synthEngine';
import { audioDiagnostics, AudioDiagnosticsSnapshot, RecordingDiagnosticInfo } from './audioDiagnostics';
import { computeAssetMemoryBytes, inferAudioMimeType } from './storage';
import {
  buildMicrophoneConstraints,
  clampManualLatencyOffsetMs,
  computeRecordingLatencyCompensationFrames,
  generateLoopbackCalibrationBurst,
  measureLoopbackLatencyMs,
  readManualLatencyOffsetMs,
  readVoiceProcessingPref,
  saveManualLatencyOffsetMs,
  saveVoiceProcessingPref,
} from './audioInputLogic';

export interface LimiterTelemetrySample {
  inDb: number;
  outDb: number;
  grDb: number;
}

export interface StereoScopeData {
  l: number[];
  r: number[];
  correlation: number;
}

export interface MeterSnapshot {
  peakL: number;
  peakR: number;
  rmsDb: number;
  lufs: number;
  clipping: boolean;
  spectrum: Uint8Array;
  micLevel: number;
  trackPeaks: Record<string, number>;
  trackSpectra: Record<string, Uint8Array>;
  trackInputPeaks: Record<string, number>;
  masterInputPeak: number;
  fxGainReduction: Record<string, number>;
  fxReductionHistory: Record<string, number[]>;
  fxLevels: Record<string, { inDb: number; outDb: number }>;
  limiterHistory: Record<string, LimiterTelemetrySample[]>;
  limiterEngineMode: 'audioworklet-4x-os' | 'scriptprocessor-4x-os' | 'native-fallback';
  trackStereoScope: Record<string, StereoScopeData>;
  masterStereoScope: StereoScopeData;
  recordingWavePeaks: number[];
  busPeaks: Record<BusId, number>;
  busSpectra: Record<BusId, Uint8Array>;
  sendPeaks: {
    reverb: number;
    delay: number;
  };
}

const EMPTY_SPECTRUM_64 = new Uint8Array(64);
const EMPTY_STEREO_SCOPE: StereoScopeData = { l: [], r: [], correlation: 0 };

export const EMPTY_METER_SNAPSHOT: MeterSnapshot = {
  peakL: 0,
  peakR: 0,
  rmsDb: -96,
  lufs: -96,
  clipping: false,
  spectrum: EMPTY_SPECTRUM_64,
  micLevel: 0,
  trackPeaks: {},
  trackSpectra: {},
  trackInputPeaks: {},
  masterInputPeak: 0,
  fxGainReduction: {},
  fxReductionHistory: {},
  fxLevels: {},
  limiterHistory: {},
  limiterEngineMode: 'scriptprocessor-4x-os',
  trackStereoScope: {},
  masterStereoScope: EMPTY_STEREO_SCOPE,
  recordingWavePeaks: [],
  busPeaks: { drums: 0, vocals: 0, guitars: 0, fx: 0, music: 0 },
  busSpectra: {
    drums: EMPTY_SPECTRUM_64,
    vocals: EMPTY_SPECTRUM_64,
    guitars: EMPTY_SPECTRUM_64,
    fx: EMPTY_SPECTRUM_64,
    music: EMPTY_SPECTRUM_64,
  },
  sendPeaks: { reverb: 0, delay: 0 },
};

export interface EffectChainHandle {
  cleanup: () => void;
  updateParams: (effects: EffectInstance[], bpm?: number) => boolean;
}

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const k = Math.max(0, amount);
  const nSamples = 1024;
  const curve = new Float32Array(new ArrayBuffer(nSamples * 4));
  const deg = Math.PI / 180;
  for (let i = 0; i < nSamples; ++i) {
    const x = (i * 2) / nSamples - 1;
    curve[i] = k === 0 ? x : ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function makeClipperCurve(driveDb: number, ceilingDb: number): Float32Array<ArrayBuffer> {
  const drive = Math.pow(10, driveDb / 20);
  const ceil = Math.pow(10, ceilingDb / 20);
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = ((i * 2) / n - 1) * drive;
    curve[i] = Math.tanh(x) * ceil;
  }
  return curve;
}

function createImpulseResponse(ctx: BaseAudioContext, decaySec: number, dampingHz: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1024, Math.floor(rate * Math.max(0.2, Math.min(5, decaySec))));
  const impulse = ctx.createBuffer(2, length, rate);
  const lpFactor = Math.min(0.98, Math.max(0.08, dampingHz / (rate * 0.5)));

  // Deterministic LCG noise so IR builds predictably without click spikes
  let seedL = 1337;
  let seedR = 7331;
  const rand = (isR: boolean) => {
    if (isR) {
      seedR = (seedR * 1664525 + 1013904223) >>> 0;
      return (seedR / 0xffffffff) * 2 - 1;
    }
    seedL = (seedL * 1664525 + 1013904223) >>> 0;
    return (seedL / 0xffffffff) * 2 - 1;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, 2.25);
      const white = rand(ch === 1);
      last = last + lpFactor * (white - last);
      data[i] = last * env * 0.62;
    }
  }
  return impulse;
}

function createNoiseBuffer(ctx: BaseAudioContext, durationSec = 0.6): AudioBuffer {
  const len = Math.max(256, Math.floor(ctx.sampleRate * durationSec));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function buildMidSideMatrix(
  ctx: BaseAudioContext,
  input: AudioNode,
  initialWidthPct: number,
  initialBalance = 0,
  initialMonoCheck = false
): { output: AudioNode; setParams: (widthPct: number, balance?: number, monoCheck?: boolean) => void } {
  const splitter = ctx.createChannelSplitter(2);
  const merger = ctx.createChannelMerger(2);

  const midSum = ctx.createGain();
  const lToMid = ctx.createGain();
  const rToMid = ctx.createGain();
  lToMid.gain.value = 0.5;
  rToMid.gain.value = 0.5;

  const sideSum = ctx.createGain();
  const lToSide = ctx.createGain();
  const rToSide = ctx.createGain();
  lToSide.gain.value = 0.5;
  rToSide.gain.value = -0.5;

  const sideScale = ctx.createGain();
  sideScale.gain.value = initialMonoCheck ? 0 : Math.max(0, Math.min(2.5, initialWidthPct / 100));

  const invertSide = ctx.createGain();
  invertSide.gain.value = -1;

  const lBalGain = ctx.createGain();
  const rBalGain = ctx.createGain();
  const bal0 = Math.max(-1, Math.min(1, initialBalance / 100));
  lBalGain.gain.value = bal0 > 0 ? 1 - bal0 * 0.65 : 1;
  rBalGain.gain.value = bal0 < 0 ? 1 + bal0 * 0.65 : 1;

  input.connect(splitter);
  splitter.connect(lToMid, 0);
  splitter.connect(rToMid, 1);
  lToMid.connect(midSum);
  rToMid.connect(midSum);

  splitter.connect(lToSide, 0);
  splitter.connect(rToSide, 1);
  lToSide.connect(sideSum);
  rToSide.connect(sideSum);
  sideSum.connect(sideScale);

  const lSum = ctx.createGain();
  const rSum = ctx.createGain();
  midSum.connect(lSum);
  sideScale.connect(lSum);
  midSum.connect(rSum);
  sideScale.connect(invertSide);
  invertSide.connect(rSum);

  lSum.connect(lBalGain);
  rSum.connect(rBalGain);
  lBalGain.connect(merger, 0, 0);
  rBalGain.connect(merger, 0, 1);

  return {
    output: merger,
    setParams: (widthPct: number, balance = 0, monoCheck = false) => {
      const val = monoCheck ? 0 : Math.max(0, Math.min(2.5, widthPct / 100));
      sideScale.gain.setTargetAtTime(val, ctx.currentTime, 0.015);
      const b = Math.max(-1, Math.min(1, balance / 100));
      lBalGain.gain.setTargetAtTime(b > 0 ? 1 - b * 0.65 : 1, ctx.currentTime, 0.015);
      rBalGain.gain.setTargetAtTime(b < 0 ? 1 + b * 0.65 : 1, ctx.currentTime, 0.015);
    },
  };
}

const PROCESSOR_EFFECT_TYPES = new Set([
  'gate',
  'expander',
  'transient-shaper',
  'de-esser',
  'limiter',
  'pitch-shifter',
  'auto-pitch',
  'pitch-correction',
  'autotune',
]);

function computeEffectiveDelaySec(params: Record<string, number>, bpm: number, fallbackMs: number): number {
  if ((params.syncBpm ?? 0) >= 0.5) {
    const safeBpm = Math.max(40, Math.min(300, bpm || 120));
    const beats = Math.max(0.125, Math.min(2, params.syncDiv ?? 0.5));
    return Math.max(0.02, Math.min(1.8, (60 / safeBpm) * beats));
  }
  return Math.max(0.02, Math.min(1.5, (params.timeMs ?? fallbackMs) / 1000));
}

let sharedSyncPeakBuf = new Float32Array(256);

function readAnalyserPeakDbSync(an: AnalyserNode): number {
  const len = an.fftSize;
  if (sharedSyncPeakBuf.length < len) {
    sharedSyncPeakBuf = new Float32Array(len);
  }
  const data = sharedSyncPeakBuf.length === len ? sharedSyncPeakBuf : sharedSyncPeakBuf.subarray(0, len);
  an.getFloatTimeDomainData(data);
  let pk = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(data[i]);
    if (a > pk) pk = a;
  }
  return pk > 0.0001 ? Math.max(-60, Math.min(6, gainToDb(pk))) : -60;
}

const finiteOr = (v: number | undefined, d: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, Number.isFinite(v) ? (v as number) : d));

export const clipSpeed = (clip: Clip) => finiteOr(clip.speed, 1, 0.5, 2);

/** Routes an audio clip source through its own volume, fades and pan. */
function connectClipSound(
  ctx: BaseAudioContext,
  source: AudioBufferSourceNode,
  dest: AudioNode,
  clip: Clip,
  whenSec: number,
  elapsedSec: number,
  lengthSec: number
): void {
  const speed = clipSpeed(clip);
  if (speed !== 1) source.playbackRate.value = speed;
  const volume = finiteOr(clip.gain, 1, 0, 2);
  const pan = finiteOr(clip.pan, 0, -1, 1);
  const fadeIn = finiteOr(clip.fadeInSec, 0, 0, lengthSec);
  const fadeOut = finiteOr(clip.fadeOutSec, 0, 0, lengthSec);
  let node: AudioNode = source;
  if (volume !== 1 || fadeIn > 0 || fadeOut > 0) {
    const g = ctx.createGain();
    const level = (t: number) =>
      volume *
      Math.max(0, Math.min(1, fadeIn > 0 ? t / fadeIn : 1, fadeOut > 0 ? (lengthSec - t) / fadeOut : 1));
    g.gain.setValueAtTime(level(elapsedSec), whenSec);
    // With overlapping fades, the peak sits where the two ramps cross.
    const cross = fadeIn + fadeOut > lengthSec ? (lengthSec * fadeIn) / (fadeIn + fadeOut) : null;
    const points = cross === null ? [fadeIn, lengthSec - fadeOut, lengthSec] : [cross, lengthSec];
    for (const t of points) {
      if (t > elapsedSec) g.gain.linearRampToValueAtTime(level(t), whenSec + (t - elapsedSec));
    }
    node.connect(g);
    node = g;
  }
  if (pan !== 0) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    node.connect(p);
    node = p;
  }
  node.connect(dest);
}

export function buildEffectChain(
  ctx: BaseAudioContext,
  effects: EffectInstance[],
  inputNode: AudioNode,
  outputNode: AudioNode,
  allowRealtimeProcessors = true,
  initialBpm = 120,
  reductionReaders?: Map<string, () => number>,
  levelReaders?: Map<string, () => { inDb: number; outDb: number }>,
  limiterModeOut?: { mode: 'audioworklet-4x-os' | 'scriptprocessor-4x-os' | 'native-fallback' }
): EffectChainHandle {
  let current: AudioNode = inputNode;
  const cleanups: (() => void)[] = [];
  const updaters: Map<string, (fx: EffectInstance, bpm: number) => boolean> = new Map();
  const isRealtime =
    allowRealtimeProcessors &&
    typeof (ctx as AudioContext).createScriptProcessor === 'function' &&
    !('startRendering' in ctx);

  for (const fx of effects) {
    if (!fx.enabled) continue;
    const p = fx.params;

    switch (fx.type) {
      case 'pro-clipper':
      case 'pro-comp':
      case 'ott':
      case 'sidechain':
      case 'exciter':
      case 'guitar-amp':
      case 'megaphone':
      case 'overdrive':
      case 'wave-shaper':
      case 'bitcrusher':
      case 'decimator':
      case 'degrade':
      case 'dither':
      case 'hx-bitcrusher':
      case 'vinyl':
      case 'auto-pan':
      case 'freq-mod':
      case 'freq-shifter':
      case 'hx-dimension':
      case 'leslie':
      case 'ring-mod':
      case 'tz-flanger':
      case 'tremolo':
      case 'ambience':
      case 'dub-delay':
      case 'dc-offset':
      case 'simple-amp':
      case 'splitter':
      case 'utility':
      case 'detune':
      case 'harmonizer':
      case 'repsycho':
      case 'shepard':
      case 'sub-bass':
      case 'pitch-tracker':
      case 'aura-dc':
      case 'aura-amp':
      case 'aura-splitter':
      case 'aura-utility':
      case 'beat-repeat':
      case 'trance-gate':
      case 'volume-shaper':
      case 'eq-5':
      case 'eq-8':
      case 'biquad-filter':
      case 'multi-filter':
      case 'formant-filter':
      case 'lp-hp':
      case 'resonant-filter': {
        // tempo-synced effects read the song position from the engine
        beatClock.bpm = () => audioEngine['projectGetter']?.().bpm ?? 120;
        beatClock.beat = () => (audioEngine['isPlaying'] ? audioEngine.getPlayheadBeat() : null);
        const pro = buildProFilter(ctx, current, fx, (amount) => makeSaturationTransferCurve(0, amount));
        current = pro.out;
        cleanups.push(pro.stop);
        updaters.set(fx.id, (nextFx) => {
          pro.update(nextFx.params);
          return true;
        });
        break;
      }

      case 'auto-filter':
      case 'wahwah': {
        const type = fx.type as string;
        const drive = ctx.createWaveShaper();
        const filter = ctx.createBiquadFilter();
        const dry = ctx.createGain();
        const wet = ctx.createGain();
        const merge = ctx.createGain();
        const lfo = ctx.createOscillator();
        const lfoDepth = ctx.createGain();
        const apply = (v: Record<string, number>) => {
          const auto = type === 'auto-filter';
          const wah = type === 'wahwah';
          filter.type = auto
            ? (['lowshelf', 'lowpass', 'highpass', 'bandpass'] as const)[Math.round(v.filterType ?? 0)]
            : 'bandpass';
          filter.frequency.value = v.freq ?? (auto ? 120 : wah ? 1200 : 1020);
          filter.gain.value = v.gain ?? 6;
          filter.Q.value = wah ? 4 : auto ? (v.q ?? 0.71) + (v.res ?? 18) / 10 : 0.7 + (v.res ?? 42) / 8;
          const amount = auto ? v.drive ?? 12 : type === 'resonant-filter' ? (v.drive ?? 3.2) * 5 : 0;
          drive.curve = amount > 0 ? makeSaturationTransferCurve(0, amount) : null;
          const mix = auto ? 1 : (v.mix ?? (wah ? 100 : 80)) / 100;
          dry.gain.value = 1 - mix;
          wet.gain.value = mix;
          lfo.frequency.value = v.rate ?? (wah ? 0.4 : 0.5);
          lfoDepth.gain.value = type === 'resonant-filter' ? 0 : ((v.depth ?? (wah ? 65 : 30)) / 100) * 2400;
        };
        apply(p);
        lfo.connect(lfoDepth);
        lfoDepth.connect(filter.detune);
        lfo.start();
        current.connect(dry);
        dry.connect(merge);
        current.connect(drive);
        drive.connect(filter);
        filter.connect(wet);
        wet.connect(merge);
        current = merge;
        cleanups.push(() => lfo.stop());
        updaters.set(fx.id, (nextFx) => {
          apply(nextFx.params);
          return true;
        });
        break;
      }

      case 'mb-distortion': {
        const input = current;
        const merge = ctx.createGain();
        const keys = ['lowGain', 'lowMidGain', 'highMidGain', 'highGain'];
        const edges = [0, 150, 800, 4000, 0];
        const bands = keys.map((_, i) => {
          let node: AudioNode = input;
          const pass = (type: BiquadFilterType, freq: number) => {
            for (let n = 0; n < 2; n++) {
              const f = ctx.createBiquadFilter();
              f.type = type;
              f.frequency.value = freq;
              f.Q.value = -3;
              node.connect(f);
              node = f;
            }
          };
          if (edges[i]) pass('highpass', edges[i]);
          if (edges[i + 1]) pass('lowpass', edges[i + 1]);
          const shaper = ctx.createWaveShaper();
          shaper.oversample = '2x';
          const gain = ctx.createGain();
          node.connect(shaper);
          shaper.connect(gain);
          gain.connect(merge);
          return { shaper, gain };
        });
        const apply = (v: Record<string, number>) => {
          const curve = makeSaturationTransferCurve(2, v.drive ?? 35);
          bands.forEach((band, i) => {
            band.shaper.curve = curve;
            band.gain.gain.value = dbToGain(v[keys[i]] ?? [-2.4, 1.8, 4.2, 2.7][i]);
          });
        };
        apply(p);
        current = merge;
        updaters.set(fx.id, (nextFx) => {
          apply(nextFx.params);
          return true;
        });
        break;
      }

      case 'parametric-eq': {
        const bands = extractEq8Bands(p);
        const nodes = bands.map((band) => {
          const f = ctx.createBiquadFilter();
          f.type = band.enabled ? band.type : 'peaking';
          f.frequency.value = band.freq;
          f.Q.value = band.q;
          f.gain.value = band.enabled ? band.gain : 0;
          current.connect(f);
          current = f;
          return f;
        });

        updaters.set(fx.id, (nextFx) => {
          const nextBands = extractEq8Bands(nextFx.params);
          nextBands.forEach((b, idx) => {
            const node = nodes[idx];
            if (!node) return;
            const targetType: BiquadFilterType = b.enabled ? b.type : 'peaking';
            if (node.type !== targetType) node.type = targetType;
            node.frequency.setTargetAtTime(b.freq, ctx.currentTime, 0.015);
            node.Q.setTargetAtTime(b.q, ctx.currentTime, 0.015);
            node.gain.setTargetAtTime(b.enabled ? b.gain : 0, ctx.currentTime, 0.015);
          });
          return true;
        });
        break;
      }

      case 'graphic-eq': {
        const specs = [
          { key: 'b60', freq: 60 },
          { key: 'b250', freq: 250 },
          { key: 'b1k', freq: 1000 },
          { key: 'b4k', freq: 4000 },
          { key: 'b12k', freq: 12000 },
        ];
        const nodes = specs.map((b) => {
          const f = ctx.createBiquadFilter();
          f.type = 'peaking';
          f.frequency.value = b.freq;
          f.Q.value = 1.4;
          f.gain.value = p[b.key] ?? 0;
          current.connect(f);
          current = f;
          return { key: b.key, node: f };
        });

        updaters.set(fx.id, (nextFx) => {
          for (const item of nodes) {
            item.node.gain.setTargetAtTime(nextFx.params[item.key] ?? 0, ctx.currentTime, 0.015);
          }
          return true;
        });
        break;
      }

      case 'compressor': {
        const inGain = ctx.createGain();
        inGain.gain.value = dbToGain(p.inputGain ?? 0);
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = p.threshold ?? -18;
        comp.ratio.value = Math.max(1, Math.min(20, p.ratio ?? 4));
        comp.attack.value = (p.attack ?? 12) / 1000;
        comp.release.value = (p.release ?? 160) / 1000;
        comp.knee.value = Math.max(0, Math.min(40, p.knee ?? 6));
        const outGain = ctx.createGain();
        outGain.gain.value = dbToGain((p.makeup ?? 0) + (p.outputGain ?? 0));

        if (isRealtime && levelReaders) {
          const inAn = ctx.createAnalyser();
          inAn.fftSize = 128;
          const outAn = ctx.createAnalyser();
          outAn.fftSize = 128;
          current.connect(inGain);
          inGain.connect(inAn);
          inAn.connect(comp);
          comp.connect(outGain);
          outGain.connect(outAn);
          current = outAn;
          levelReaders.set(fx.id, () => ({
            inDb: readAnalyserPeakDbSync(inAn),
            outDb: readAnalyserPeakDbSync(outAn),
          }));
          cleanups.push(() => {
            try {
              inAn.disconnect();
              outAn.disconnect();
            } catch {
              // ignore
            }
          });
        } else {
          current.connect(inGain);
          inGain.connect(comp);
          comp.connect(outGain);
          current = outGain;
        }

        reductionReaders?.set(fx.id, () => Math.abs(comp.reduction));
        updaters.set(fx.id, (nextFx) => {
          const np = nextFx.params;
          inGain.gain.setTargetAtTime(dbToGain(np.inputGain ?? 0), ctx.currentTime, 0.015);
          comp.threshold.setTargetAtTime(np.threshold ?? -18, ctx.currentTime, 0.015);
          comp.ratio.setTargetAtTime(Math.max(1, Math.min(20, np.ratio ?? 4)), ctx.currentTime, 0.015);
          comp.attack.setTargetAtTime((np.attack ?? 12) / 1000, ctx.currentTime, 0.015);
          comp.release.setTargetAtTime((np.release ?? 160) / 1000, ctx.currentTime, 0.015);
          comp.knee.setTargetAtTime(Math.max(0, Math.min(40, np.knee ?? 6)), ctx.currentTime, 0.015);
          outGain.gain.setTargetAtTime(dbToGain((np.makeup ?? 0) + (np.outputGain ?? 0)), ctx.currentTime, 0.015);
          return true;
        });
        break;
      }

      case 'multiband-comp': {
        // True 3-band crossover: Low (<250Hz), Mid (250Hz..3500Hz), High (>3500Hz)
        const lowLP = ctx.createBiquadFilter();
        lowLP.type = 'lowpass';
        lowLP.frequency.value = 250;
        lowLP.Q.value = 0.707;

        const midHP = ctx.createBiquadFilter();
        midHP.type = 'highpass';
        midHP.frequency.value = 250;
        midHP.Q.value = 0.707;
        const midLP = ctx.createBiquadFilter();
        midLP.type = 'lowpass';
        midLP.frequency.value = 3500;
        midLP.Q.value = 0.707;

        const highHP = ctx.createBiquadFilter();
        highHP.type = 'highpass';
        highHP.frequency.value = 3500;
        highHP.Q.value = 0.707;

        const lowComp = ctx.createDynamicsCompressor();
        lowComp.threshold.value = p.lowThresh ?? -20;
        lowComp.ratio.value = p.ratio ?? 3.5;
        lowComp.attack.value = 0.015;
        lowComp.release.value = 0.16;

        const midComp = ctx.createDynamicsCompressor();
        midComp.threshold.value = p.midThresh ?? -18;
        midComp.ratio.value = p.ratio ?? 3.5;
        midComp.attack.value = 0.01;
        midComp.release.value = 0.13;

        const highComp = ctx.createDynamicsCompressor();
        highComp.threshold.value = p.highThresh ?? -16;
        highComp.ratio.value = p.ratio ?? 3.5;
        highComp.attack.value = 0.005;
        highComp.release.value = 0.09;

        const sum = ctx.createGain();
        current.connect(lowLP);
        lowLP.connect(lowComp);
        lowComp.connect(sum);

        current.connect(midHP);
        midHP.connect(midLP);
        midLP.connect(midComp);
        midComp.connect(sum);

        current.connect(highHP);
        highHP.connect(highComp);
        highComp.connect(sum);

        current = sum;

        reductionReaders?.set(fx.id, () =>
          Math.max(Math.abs(lowComp.reduction), Math.abs(midComp.reduction), Math.abs(highComp.reduction))
        );
        updaters.set(fx.id, (nextFx) => {
          const np = nextFx.params;
          lowComp.threshold.setTargetAtTime(np.lowThresh ?? -20, ctx.currentTime, 0.015);
          midComp.threshold.setTargetAtTime(np.midThresh ?? -18, ctx.currentTime, 0.015);
          highComp.threshold.setTargetAtTime(np.highThresh ?? -16, ctx.currentTime, 0.015);
          const ratio = np.ratio ?? 3.5;
          lowComp.ratio.setTargetAtTime(ratio, ctx.currentTime, 0.015);
          midComp.ratio.setTargetAtTime(ratio, ctx.currentTime, 0.015);
          highComp.ratio.setTargetAtTime(ratio, ctx.currentTime, 0.015);
          return true;
        });
        break;
      }

      case 'limiter': {
        if (isRealtime && isWorkletRegistered(ctx) && typeof AudioWorkletNode !== 'undefined') {
          const inAn = ctx.createAnalyser();
          inAn.fftSize = 128;
          const outAn = ctx.createAnalyser();
          outAn.fftSize = 128;
          const worklet = new AudioWorkletNode(ctx, LIMITER_WORKLET_NAME, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });

          const applyWorkletParams = (np: Record<string, number>, immediate: boolean) => {
            const setP = (name: string, val: number) => {
              const param = worklet.parameters.get(name);
              if (!param) return;
              if (immediate) param.setValueAtTime(val, ctx.currentTime);
              else param.setTargetAtTime(val, ctx.currentTime, 0.012);
            };
            setP('inputGainDb', np.inputGain ?? np.gain ?? 2.5);
            setP('thresholdDb', np.threshold ?? -3);
            setP('ceilingDb', np.ceiling ?? -0.3);
            setP('releaseMs', np.release ?? 60);
            setP('lookaheadMs', np.lookahead ?? 3);
            setP('truePeak', (np.truePeak ?? 1) >= 0.5 ? 1 : 0);
            setP('outputGainDb', np.outputGain ?? 0);
          };

          applyWorkletParams(p, true);
          let latestReductionDb = 0;
          worklet.port.onmessage = (ev) => {
            if (ev.data && typeof ev.data.reductionDb === 'number') {
              latestReductionDb = ev.data.reductionDb;
            }
          };

          current.connect(inAn);
          inAn.connect(worklet);
          worklet.connect(outAn);
          current = outAn;

          if (limiterModeOut) limiterModeOut.mode = 'audioworklet-4x-os';
          reductionReaders?.set(fx.id, () => latestReductionDb);
          levelReaders?.set(fx.id, () => ({
            inDb: readAnalyserPeakDbSync(inAn),
            outDb: readAnalyserPeakDbSync(outAn),
          }));

          cleanups.push(() => {
            try {
              worklet.port.onmessage = null;
              worklet.disconnect();
              inAn.disconnect();
              outAn.disconnect();
            } catch {
              // ignore
            }
          });
          updaters.set(fx.id, (nextFx) => {
            applyWorkletParams(nextFx.params, false);
            return true;
          });
        } else if (isRealtime) {
          const inAn = ctx.createAnalyser();
          inAn.fftSize = 128;
          const outAn = ctx.createAnalyser();
          outAn.fftSize = 128;
          const proc = (ctx as AudioContext).createScriptProcessor(512, 2, 2);
          let liveParams = { ...p };
          const limState = createLimiterState(1024);

          proc.onaudioprocess = (ev) => {
            const inL = ev.inputBuffer.getChannelData(0);
            const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
            const outL = ev.outputBuffer.getChannelData(0);
            const outR = ev.outputBuffer.getChannelData(1);
            processLimiterLookaheadStereo(
              inL,
              inR,
              outL,
              outR,
              ctx.sampleRate,
              liveParams.inputGain ?? liveParams.gain ?? 2.5,
              liveParams.threshold ?? -3,
              liveParams.ceiling ?? -0.3,
              liveParams.release ?? 60,
              liveParams.lookahead ?? 3,
              (liveParams.truePeak ?? 1) >= 0.5,
              liveParams.outputGain ?? 0,
              limState
            );
          };

          current.connect(inAn);
          inAn.connect(proc);
          proc.connect(outAn);
          current = outAn;

          if (limiterModeOut) limiterModeOut.mode = 'scriptprocessor-4x-os';
          reductionReaders?.set(fx.id, () => limState.lastReductionDb);
          levelReaders?.set(fx.id, () => ({
            inDb: readAnalyserPeakDbSync(inAn),
            outDb: readAnalyserPeakDbSync(outAn),
          }));

          cleanups.push(() => {
            try {
              proc.disconnect();
              proc.onaudioprocess = null;
              inAn.disconnect();
              outAn.disconnect();
            } catch {
              // ignore
            }
          });
          updaters.set(fx.id, (nextFx) => {
            liveParams = { ...nextFx.params };
            return true;
          });
        } else {
          const inGain = ctx.createGain();
          inGain.gain.value = dbToGain(p.inputGain ?? p.gain ?? 2.5);
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = Math.min(p.threshold ?? -3, p.ceiling ?? -0.3);
          comp.knee.value = 0;
          comp.ratio.value = 20;
          comp.attack.value = 0.001;
          comp.release.value = (p.release ?? 60) / 1000;
          const outGain = ctx.createGain();
          outGain.gain.value = dbToGain(p.outputGain ?? 0);
          current.connect(inGain);
          inGain.connect(comp);
          comp.connect(outGain);
          current = outGain;
          if (limiterModeOut) limiterModeOut.mode = 'native-fallback';
          reductionReaders?.set(fx.id, () => Math.abs(comp.reduction));
        }
        break;
      }

      case 'gate':
      case 'expander':
      case 'transient-shaper': {
        if (isRealtime) {
          const proc = (ctx as AudioContext).createScriptProcessor(1024, 2, 2);
          let liveParams = { ...p };
          const gateState = createGateState();
          const expState = { env: 0 };
          const trState = createTransientState();

          proc.onaudioprocess = (ev) => {
            const inL = ev.inputBuffer.getChannelData(0);
            const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
            const outL = ev.outputBuffer.getChannelData(0);
            const outR = ev.outputBuffer.getChannelData(1);

            if (fx.type === 'gate') {
              processGateStereo(
                inL,
                inR,
                outL,
                outR,
                ctx.sampleRate,
                liveParams.threshold ?? -45,
                liveParams.reduction ?? 0.85,
                gateState
              );
            } else if (fx.type === 'expander') {
              processExpanderStereo(
                inL,
                inR,
                outL,
                outR,
                ctx.sampleRate,
                liveParams.threshold ?? -30,
                liveParams.range ?? 0.45,
                expState
              );
            } else {
              processTransientStereo(
                inL,
                inR,
                outL,
                outR,
                ctx.sampleRate,
                liveParams.attack ?? 4,
                liveParams.sustain ?? 0,
                trState
              );
            }
          };

          current.connect(proc);
          current = proc;
          cleanups.push(() => {
            try {
              proc.disconnect();
              proc.onaudioprocess = null;
            } catch {
              // ignore
            }
          });
          updaters.set(fx.id, (nextFx) => {
            liveParams = { ...nextFx.params };
            return true;
          });
        } else {
          const pass = ctx.createGain();
          current.connect(pass);
          current = pass;
        }
        break;
      }

      case 'de-esser': {
        if (isRealtime) {
          const proc = (ctx as AudioContext).createScriptProcessor(1024, 2, 2);
          let liveParams = { ...p };
          const deState = createDeEsserState();
          proc.onaudioprocess = (ev) => {
            const inL = ev.inputBuffer.getChannelData(0);
            const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
            const outL = ev.outputBuffer.getChannelData(0);
            const outR = ev.outputBuffer.getChannelData(1);
            processDeEsserStereo(
              inL,
              inR,
              outL,
              outR,
              ctx.sampleRate,
              liveParams.freq ?? 6500,
              liveParams.threshold ?? -24,
              liveParams.amount ?? 6,
              liveParams.attack ?? 4,
              liveParams.release ?? 75,
              deState
            );
          };
          current.connect(proc);
          current = proc;
          reductionReaders?.set(fx.id, () => deState.lastReductionDb);
          cleanups.push(() => {
            try {
              proc.disconnect();
              proc.onaudioprocess = null;
            } catch {
              // ignore
            }
          });
          updaters.set(fx.id, (nextFx) => {
            liveParams = { ...nextFx.params };
            return true;
          });
        } else {
          const notch = ctx.createBiquadFilter();
          notch.type = 'peaking';
          notch.frequency.value = p.freq ?? 6500;
          notch.Q.value = 3.2;
          notch.gain.value = -Math.abs(p.amount ?? 6);
          current.connect(notch);
          current = notch;
          updaters.set(fx.id, (nextFx) => {
            notch.frequency.setTargetAtTime(nextFx.params.freq ?? 6500, ctx.currentTime, 0.015);
            notch.gain.setTargetAtTime(-Math.abs(nextFx.params.amount ?? 6), ctx.currentTime, 0.015);
            return true;
          });
        }
        break;
      }

      case 'saturation':
      case 'distortion':
      case 'clipper': {
        const ws = ctx.createWaveShaper();
        ws.oversample = '2x';
        if (fx.type === 'clipper') {
          ws.curve = makeClipperCurve(p.drive ?? 3, p.ceiling ?? -0.5);
          current.connect(ws);
          current = ws;

          updaters.set(fx.id, (nextFx) => {
            ws.curve = makeClipperCurve(nextFx.params.drive ?? 3, nextFx.params.ceiling ?? -0.5);
            return true;
          });
        } else {
          const defType = fx.type === 'saturation' ? 0 : 2;
          ws.curve = makeSaturationTransferCurve(p.distType ?? defType, p.drive ?? (fx.type === 'saturation' ? 28 : 45));
          const dry = ctx.createGain();
          const wet = ctx.createGain();
          const mix = Math.max(0, Math.min(1, (p.mix ?? 60) / 100));
          dry.gain.value = 1 - mix;
          wet.gain.value = mix;
          const merge = ctx.createGain();
          const outGain = ctx.createGain();
          outGain.gain.value = dbToGain(p.outputGain ?? 0);

          const toneFilter = ctx.createBiquadFilter();
          toneFilter.type = 'lowpass';
          toneFilter.frequency.value = p.tone ?? (fx.type === 'saturation' ? 9500 : 5500);

          current.connect(dry);
          dry.connect(merge);
          current.connect(ws);
          ws.connect(toneFilter);
          toneFilter.connect(wet);
          wet.connect(merge);
          merge.connect(outGain);
          current = outGain;

          updaters.set(fx.id, (nextFx) => {
            const np = nextFx.params;
            ws.curve = makeSaturationTransferCurve(
              np.distType ?? defType,
              np.drive ?? (fx.type === 'saturation' ? 28 : 45)
            );
            const m = Math.max(0, Math.min(1, (np.mix ?? 60) / 100));
            dry.gain.setTargetAtTime(1 - m, ctx.currentTime, 0.015);
            wet.gain.setTargetAtTime(m, ctx.currentTime, 0.015);
            toneFilter.frequency.setTargetAtTime(
              np.tone ?? (fx.type === 'saturation' ? 9500 : 5500),
              ctx.currentTime,
              0.015
            );
            outGain.gain.setTargetAtTime(dbToGain(np.outputGain ?? 0), ctx.currentTime, 0.015);
            return true;
          });
        }
        break;
      }

      case 'reverb': {
        const dry = ctx.createGain();
        const wet = ctx.createGain();
        const mix = Math.max(0, Math.min(1, (p.mix ?? 28) / 100));
        dry.gain.value = 1 - mix * 0.45;
        wet.gain.value = mix;

        const preDelay = ctx.createDelay(0.25);
        preDelay.delayTime.value = Math.max(0, Math.min(0.15, (p.preDelay ?? 16) / 1000));

        const earlyTap = ctx.createDelay(0.08);
        earlyTap.delayTime.value = 0.022;
        const earlyGain = ctx.createGain();
        earlyGain.gain.value = Math.max(0, Math.min(0.8, (p.earlyRef ?? 45) / 150));

        const conv = ctx.createConvolver();
        let lastRoom = p.roomSize ?? 55;
        let lastDecay = p.decay ?? 1.8;
        let lastDamping = p.damping ?? 6500;
        const effectiveDecay = lastDecay * (0.65 + (lastRoom / 100) * 0.7);
        conv.buffer = createImpulseResponse(ctx, effectiveDecay, lastDamping);

        const wetSum = ctx.createGain();
        const ms = buildMidSideMatrix(ctx, wetSum, p.width ?? 110);
        const merge = ctx.createGain();

        current.connect(dry);
        dry.connect(merge);
        current.connect(preDelay);
        preDelay.connect(conv);
        conv.connect(wetSum);
        preDelay.connect(earlyTap);
        earlyTap.connect(earlyGain);
        earlyGain.connect(wetSum);
        ms.output.connect(wet);
        wet.connect(merge);
        current = merge;

        updaters.set(fx.id, (nextFx) => {
          const np = nextFx.params;
          const m = Math.max(0, Math.min(1, (np.mix ?? 28) / 100));
          dry.gain.setTargetAtTime(1 - m * 0.45, ctx.currentTime, 0.015);
          wet.gain.setTargetAtTime(m, ctx.currentTime, 0.015);
          preDelay.delayTime.setTargetAtTime(
            Math.max(0, Math.min(0.15, (np.preDelay ?? 16) / 1000)),
            ctx.currentTime,
            0.015
          );
          earlyGain.gain.setTargetAtTime(
            Math.max(0, Math.min(0.8, (np.earlyRef ?? 45) / 150)),
            ctx.currentTime,
            0.015
          );
          ms.setParams(np.width ?? 110);

          const nextRoom = np.roomSize ?? 55;
          const nextDecay = np.decay ?? 1.8;
          const nextDamp = np.damping ?? 6500;
          if (
            Math.abs(nextDecay - lastDecay) > 0.02 ||
            Math.abs(nextDamp - lastDamping) > 20 ||
            Math.abs(nextRoom - lastRoom) > 2
          ) {
            lastRoom = nextRoom;
            lastDecay = nextDecay;
            lastDamping = nextDamp;
            conv.buffer = createImpulseResponse(
              ctx,
              nextDecay * (0.65 + (nextRoom / 100) * 0.7),
              nextDamp
            );
          }
          return true;
        });
        break;
      }

      case 'delay':
      case 'ping-pong-delay': {
        const dry = ctx.createGain();
        const wet = ctx.createGain();
        const defMix = fx.type === 'ping-pong-delay' ? 30 : 25;
        const mix = Math.max(0, Math.min(1, (p.mix ?? defMix) / 100));
        dry.gain.value = 1;
        wet.gain.value = mix;
        const merge = ctx.createGain();

        const dt = computeEffectiveDelaySec(p, initialBpm, fx.type === 'ping-pong-delay' ? 280 : 320);
        const fbAmt = Math.min(0.85, (p.feedback ?? (fx.type === 'ping-pong-delay' ? 42 : 35)) / 100);
        const isPP = fx.type === 'ping-pong-delay' || (p.pingPong ?? 0) >= 0.5;
        const lpFreq = p.filterHz ?? (fx.type === 'ping-pong-delay' ? 4400 : 4800);

        const delayL = ctx.createDelay(2.0);
        const delayR = ctx.createDelay(2.0);
        delayL.delayTime.value = dt;
        delayR.delayTime.value = dt;

        const lpL = ctx.createBiquadFilter();
        lpL.type = 'lowpass';
        lpL.frequency.value = lpFreq;
        const lpR = ctx.createBiquadFilter();
        lpR.type = 'lowpass';
        lpR.frequency.value = lpFreq;

        const fbL = ctx.createGain();
        const fbR = ctx.createGain();
        fbL.gain.value = fbAmt;
        fbR.gain.value = fbAmt;

        const panL = ctx.createStereoPanner();
        panL.pan.value = isPP ? -0.88 : 0;
        const panR = ctx.createStereoPanner();
        panR.pan.value = isPP ? 0.88 : 0;

        current.connect(dry);
        dry.connect(merge);

        current.connect(delayL);
        delayL.connect(lpL);
        lpL.connect(panL);
        panL.connect(wet);

        lpL.connect(fbL);
        fbL.connect(delayR);
        delayR.connect(lpR);
        lpR.connect(panR);
        panR.connect(wet);

        lpR.connect(fbR);
        fbR.connect(delayL);

        wet.connect(merge);
        current = merge;

        updaters.set(fx.id, (nextFx, curBpm) => {
          const np = nextFx.params;
          const nextDt = computeEffectiveDelaySec(np, curBpm, fx.type === 'ping-pong-delay' ? 280 : 320);
          const nextFb = Math.min(0.85, (np.feedback ?? 35) / 100);
          const pp = fx.type === 'ping-pong-delay' || (np.pingPong ?? 0) >= 0.5;
          const nextLp = np.filterHz ?? 4800;
          wet.gain.setTargetAtTime(Math.max(0, Math.min(1, (np.mix ?? defMix) / 100)), ctx.currentTime, 0.015);
          delayL.delayTime.setTargetAtTime(nextDt, ctx.currentTime, 0.03);
          delayR.delayTime.setTargetAtTime(nextDt, ctx.currentTime, 0.03);
          fbL.gain.setTargetAtTime(nextFb, ctx.currentTime, 0.015);
          fbR.gain.setTargetAtTime(nextFb, ctx.currentTime, 0.015);
          lpL.frequency.setTargetAtTime(nextLp, ctx.currentTime, 0.02);
          lpR.frequency.setTargetAtTime(nextLp, ctx.currentTime, 0.02);
          panL.pan.setTargetAtTime(pp ? -0.88 : 0, ctx.currentTime, 0.02);
          panR.pan.setTargetAtTime(pp ? 0.88 : 0, ctx.currentTime, 0.02);
          return true;
        });
        break;
      }

      case 'chorus':
      case 'flanger':
      case 'doubler': {
        const dry = ctx.createGain();
        const wet = ctx.createGain();
        const mix = Math.max(0, Math.min(1, (p.mix ?? 35) / 100));
        dry.gain.value = 1 - mix * 0.35;
        wet.gain.value = mix;
        const merge = ctx.createGain();

        const delay = ctx.createDelay(0.1);
        delay.delayTime.value =
          fx.type === 'doubler' ? (p.spread ?? 22) / 1000 : fx.type === 'flanger' ? 0.005 : 0.018;

        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = p.rate ?? 1.2;
        const depthScale = Math.max(0.05, Math.min(1.2, (p.depth ?? 50) / 100));
        lfoGain.gain.value = (fx.type === 'flanger' ? 0.003 : 0.0045) * depthScale;
        lfo.connect(lfoGain);
        lfoGain.connect(delay.delayTime);
        lfo.start();
        cleanups.push(() => {
          try {
            lfo.stop();
            lfo.disconnect();
          } catch {
            // ignore
          }
        });

        let flangerFb: GainNode | null = null;
        if (fx.type === 'flanger') {
          flangerFb = ctx.createGain();
          flangerFb.gain.value = Math.min(0.8, (p.feedback ?? 40) / 100);
          delay.connect(flangerFb);
          flangerFb.connect(delay);
        }

        current.connect(dry);
        if (fx.type === 'doubler') {
          const panDry = ctx.createStereoPanner();
          panDry.pan.value = -0.25;
          const panWet = ctx.createStereoPanner();
          panWet.pan.value = 0.58;
          dry.connect(panDry);
          panDry.connect(merge);
          current.connect(delay);
          delay.connect(wet);
          wet.connect(panWet);
          panWet.connect(merge);
        } else {
          dry.connect(merge);
          current.connect(delay);
          delay.connect(wet);
          wet.connect(merge);
        }
        current = merge;

        updaters.set(fx.id, (nextFx) => {
          const np = nextFx.params;
          const m = Math.max(0, Math.min(1, (np.mix ?? 35) / 100));
          dry.gain.setTargetAtTime(1 - m * 0.35, ctx.currentTime, 0.015);
          wet.gain.setTargetAtTime(m, ctx.currentTime, 0.015);
          lfo.frequency.setTargetAtTime(np.rate ?? 1.2, ctx.currentTime, 0.02);
          const ds = Math.max(0.05, Math.min(1.2, (np.depth ?? 50) / 100));
          lfoGain.gain.setTargetAtTime((fx.type === 'flanger' ? 0.003 : 0.0045) * ds, ctx.currentTime, 0.02);
          if (fx.type === 'doubler') {
            delay.delayTime.setTargetAtTime((np.spread ?? 22) / 1000, ctx.currentTime, 0.02);
          }
          if (flangerFb) {
            flangerFb.gain.setTargetAtTime(Math.min(0.8, (np.feedback ?? 40) / 100), ctx.currentTime, 0.02);
          }
          return true;
        });
        break;
      }

      case 'phaser': {
        const stages: BiquadFilterNode[] = [];
        for (let i = 0; i < 4; i++) {
          const ap = ctx.createBiquadFilter();
          ap.type = 'allpass';
          ap.frequency.value = p.freq ?? 900;
          ap.Q.value = 0.9;
          stages.push(ap);
        }
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = p.rate ?? 0.8;
        lfoGain.gain.value = (p.depth ?? 60) * 8;
        lfo.connect(lfoGain);
        for (const ap of stages) {
          lfoGain.connect(ap.frequency);
        }
        lfo.start();
        cleanups.push(() => {
          try {
            lfo.stop();
            lfo.disconnect();
          } catch {
            // ignore
          }
        });

        const dry = ctx.createGain();
        const wet = ctx.createGain();
        dry.gain.value = 0.65;
        wet.gain.value = 0.65;
        const merge = ctx.createGain();
        const fbDelay = ctx.createDelay(0.05);
        fbDelay.delayTime.value = 0.002;
        const fbGain = ctx.createGain();
        fbGain.gain.value = 0.32;

        current.connect(dry);
        dry.connect(merge);
        let stageHead: AudioNode = current;
        for (const ap of stages) {
          stageHead.connect(ap);
          stageHead = ap;
        }
        stageHead.connect(fbDelay);
        fbDelay.connect(fbGain);
        fbGain.connect(stages[0]);
        stageHead.connect(wet);
        wet.connect(merge);
        current = merge;

        updaters.set(fx.id, (nextFx) => {
          const np = nextFx.params;
          lfo.frequency.setTargetAtTime(np.rate ?? 0.8, ctx.currentTime, 0.02);
          lfoGain.gain.setTargetAtTime((np.depth ?? 60) * 8, ctx.currentTime, 0.02);
          for (const ap of stages) {
            ap.frequency.setTargetAtTime(np.freq ?? 900, ctx.currentTime, 0.02);
          }
          return true;
        });
        break;
      }

      case 'stereo-widener': {
        const ms = buildMidSideMatrix(
          ctx,
          current,
          p.width ?? 135,
          p.balance ?? 0,
          (p.monoCheck ?? 0) >= 0.5
        );
        current = ms.output;
        updaters.set(fx.id, (nextFx) => {
          ms.setParams(
            nextFx.params.width ?? 135,
            nextFx.params.balance ?? 0,
            (nextFx.params.monoCheck ?? 0) >= 0.5
          );
          return true;
        });
        break;
      }

      case 'stereo-imager': {
        const lowLp = ctx.createBiquadFilter();
        lowLp.type = 'lowpass';
        lowLp.frequency.value = 250;
        lowLp.Q.value = 0.707;

        const highHp = ctx.createBiquadFilter();
        highHp.type = 'highpass';
        highHp.frequency.value = 250;
        highHp.Q.value = 0.707;

        current.connect(lowLp);
        current.connect(highHp);

        const globalScale = (p.width ?? 100) / 100;
        const lowMs = buildMidSideMatrix(
          ctx,
          lowLp,
          (p.lowWidth ?? 50) * globalScale,
          p.balance ?? 0,
          (p.monoCheck ?? 0) >= 0.5
        );
        const highMs = buildMidSideMatrix(
          ctx,
          highHp,
          (p.highWidth ?? 145) * globalScale,
          p.balance ?? 0,
          (p.monoCheck ?? 0) >= 0.5
        );

        const sum = ctx.createGain();
        lowMs.output.connect(sum);
        highMs.output.connect(sum);
        current = sum;

        updaters.set(fx.id, (nextFx) => {
          const np = nextFx.params;
          const gs = (np.width ?? 100) / 100;
          const mono = (np.monoCheck ?? 0) >= 0.5;
          lowMs.setParams((np.lowWidth ?? 50) * gs, np.balance ?? 0, mono);
          highMs.setParams((np.highWidth ?? 145) * gs, np.balance ?? 0, mono);
          return true;
        });
        break;
      }

      case 'formant-shifter': {
        // 3-band resonant vocal tract formant bank + body shelf
        const [f1, f2, f3] = computeFormantShiftFreqs(p.shift ?? 0);
        const body = ctx.createBiquadFilter();
        body.type = 'lowshelf';
        body.frequency.value = 220;
        body.gain.value = p.body ?? 1.5;

        const b1 = ctx.createBiquadFilter();
        b1.type = 'peaking';
        b1.frequency.value = f1;
        b1.Q.value = 2.4;
        b1.gain.value = Math.abs(p.shift ?? 0) > 0.2 ? 6.5 : 1.5;

        const b2 = ctx.createBiquadFilter();
        b2.type = 'peaking';
        b2.frequency.value = f2;
        b2.Q.value = 2.8;
        b2.gain.value = Math.abs(p.shift ?? 0) > 0.2 ? 5.5 : 1.0;

        const b3 = ctx.createBiquadFilter();
        b3.type = 'peaking';
        b3.frequency.value = f3;
        b3.Q.value = 3.0;
        b3.gain.value = Math.abs(p.shift ?? 0) > 0.2 ? 4.5 : 0.5;

        current.connect(body);
        body.connect(b1);
        b1.connect(b2);
        b2.connect(b3);
        current = b3;

        updaters.set(fx.id, (nextFx) => {
          const np = nextFx.params;
          const shift = np.shift ?? 0;
          const [nf1, nf2, nf3] = computeFormantShiftFreqs(shift);
          body.gain.setTargetAtTime(np.body ?? 1.5, ctx.currentTime, 0.015);
          b1.frequency.setTargetAtTime(nf1, ctx.currentTime, 0.015);
          b2.frequency.setTargetAtTime(nf2, ctx.currentTime, 0.015);
          b3.frequency.setTargetAtTime(nf3, ctx.currentTime, 0.015);
          const g = Math.abs(shift) > 0.2 ? 6.5 : 1.5;
          b1.gain.setTargetAtTime(g, ctx.currentTime, 0.015);
          b2.gain.setTargetAtTime(Math.abs(shift) > 0.2 ? 5.5 : 1.0, ctx.currentTime, 0.015);
          b3.gain.setTargetAtTime(Math.abs(shift) > 0.2 ? 4.5 : 0.5, ctx.currentTime, 0.015);
          return true;
        });
        break;
      }

      case 'pitch-shifter':
      case 'auto-pitch':
      case 'pitch-correction': {
        let head: AudioNode = current;
        let airFilter: BiquadFilterNode | null = null;
        if (fx.type === 'auto-pitch') {
          airFilter = ctx.createBiquadFilter();
          airFilter.type = 'highshelf';
          airFilter.frequency.value = 8500;
          airFilter.gain.value = p.bright ?? 3;
          head.connect(airFilter);
          head = airFilter;
        }

        if (isRealtime) {
          const proc = (ctx as AudioContext).createScriptProcessor(1024, 2, 2);
          let liveParams = { ...p };
          const pitchState = createPitchShifterState(4096);

          proc.onaudioprocess = (ev) => {
            const inL = ev.inputBuffer.getChannelData(0);
            const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
            const outL = ev.outputBuffer.getChannelData(0);
            const outR = ev.outputBuffer.getChannelData(1);

            if (fx.type === 'pitch-shifter') {
              const st = liveParams.semitones ?? 0;
              const ratio = Math.pow(2, st / 12);
              const mix = (liveParams.mix ?? 100) / 100;
              processGranularPitchShiftStereo(inL, inR, outL, outR, ratio, mix, pitchState);
            } else {
              const detected = detectPitchHz(inL, ctx.sampleRate);
              const tightness =
                fx.type === 'auto-pitch'
                  ? (liveParams.amount ?? 82) / 100
                  : (liveParams.retune ?? 65) / 100;
              const humanize = fx.type === 'pitch-correction' ? (liveParams.humanize ?? 25) / 100 : 0.1;
              const ratio = detected ? nearestChromaticTargetRatio(detected, tightness, humanize) : 1;
              processGranularPitchShiftStereo(inL, inR, outL, outR, ratio, 1, pitchState);
            }
          };

          head.connect(proc);
          current = proc;
          cleanups.push(() => {
            try {
              proc.disconnect();
              proc.onaudioprocess = null;
            } catch {
              // ignore
            }
          });

          updaters.set(fx.id, (nextFx) => {
            liveParams = { ...nextFx.params };
            if (airFilter) {
              airFilter.gain.setTargetAtTime(nextFx.params.bright ?? 3, ctx.currentTime, 0.015);
            }
            return true;
          });
        } else {
          current = head;
        }
        break;
      }

      case 'autotune': {
        if (isRealtime) {
          const proc = (ctx as AudioContext).createScriptProcessor(1024, 2, 2);
          let liveParams = readAutoTuneParams(p);
          const atState = createAutoTuneState(ctx.sampleRate);
          const atId = fx.id;
          let liveBpm = initialBpm;
          proc.onaudioprocess = (ev) => {
            const inL = ev.inputBuffer.getChannelData(0);
            const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
            const outL = ev.outputBuffer.getChannelData(0);
            const outR = ev.outputBuffer.getChannelData(1);
            processAutoTuneStereo(inL, inR, outL, outR, liveParams, atState, atId, liveBpm);
          };
          current.connect(proc);
          current = proc;
          cleanups.push(() => {
            try {
              proc.onaudioprocess = null;
              proc.disconnect();
            } catch {
              /* already disconnected */
            }
            clearAutoTuneTelemetry(atId);
          });
          updaters.set(fx.id, (nextFx, nextBpm) => {
            liveBpm = nextBpm;
            liveParams = readAutoTuneParams(nextFx.params);
            return true;
          });
        }
        break;
      }

      case 'vocal-enhancer': {
        const warmth = ctx.createBiquadFilter();
        warmth.type = 'lowshelf';
        warmth.frequency.value = 180;
        warmth.gain.value = p.warmth ?? 2.5;

        const clarity = ctx.createBiquadFilter();
        clarity.type = 'peaking';
        clarity.frequency.value = 3200;
        clarity.Q.value = 1.1;
        clarity.gain.value = p.clarity ?? 4;

        const air = ctx.createBiquadFilter();
        air.type = 'highshelf';
        air.frequency.value = 10000;
        air.gain.value = p.air ?? 3.5;

        current.connect(warmth);
        warmth.connect(clarity);
        clarity.connect(air);
        current = air;

        updaters.set(fx.id, (nextFx) => {
          const np = nextFx.params;
          warmth.gain.setTargetAtTime(np.warmth ?? 2.5, ctx.currentTime, 0.015);
          clarity.gain.setTargetAtTime(np.clarity ?? 4, ctx.currentTime, 0.015);
          air.gain.setTargetAtTime(np.air ?? 3.5, ctx.currentTime, 0.015);
          return true;
        });
        break;
      }
    }
  }

  current.connect(outputNode);

  return {
    cleanup: () => {
      for (const fn of cleanups) fn();
    },
    updateParams: (nextEffects: EffectInstance[], bpm = initialBpm) => {
      for (const fx of nextEffects) {
        if (!fx.enabled) continue;
        const fn = updaters.get(fx.id);
        if (!fn || !fn(fx, bpm)) return false;
      }
      return true;
    },
  };
}

interface PooledChannelFxSlot {
  key: string;
  fxId: string;
  slotIn: GainNode;
  slotOut: GainNode;
  dryGain: GainNode;
  wetPre: GainNode;
  wetGain: GainNode;
  fxHandle: EffectChainHandle;
  enabled: boolean;
}

export interface FxPoolDebugCounters {
  created: number;
  disposed: number;
  reusedSyncs: number;
}

class DynamicChannelFxPool {
  private slots = new Map<string, PooledChannelFxSlot>();
  private orderedKeys: string[] = [];
  private transitionGain: GainNode;

  constructor(
    private ctx: AudioContext,
    private inputNode: AudioNode,
    private outputNode: AudioNode,
    private bpm: number,
    private reductionReaders: Map<string, () => number>,
    private levelReaders: Map<string, () => { inDb: number; outDb: number }>,
    private limiterModeRef: { mode: 'audioworklet-4x-os' | 'scriptprocessor-4x-os' | 'native-fallback' },
    private stats: FxPoolDebugCounters
  ) {
    this.transitionGain = ctx.createGain();
    this.transitionGain.gain.value = 1;
    this.inputNode.connect(this.transitionGain);
    this.transitionGain.connect(this.outputNode);
  }

  public getActiveKeys(): string[] {
    return this.orderedKeys.slice();
  }

  private createSlot(fx: EffectInstance, bpm: number): PooledChannelFxSlot {
    const key = getEffectPoolKey(fx);
    const slotIn = this.ctx.createGain();
    const slotOut = this.ctx.createGain();
    const dryGain = this.ctx.createGain();
    const wetPre = this.ctx.createGain();
    const wetGain = this.ctx.createGain();

    dryGain.gain.value = fx.enabled ? 0 : 1;
    wetGain.gain.value = fx.enabled ? 1 : 0;

    slotIn.connect(dryGain);
    dryGain.connect(slotOut);
    slotIn.connect(wetPre);
    wetGain.connect(slotOut);

    const localReduction = new Map<string, () => number>();
    const localLevels = new Map<string, () => { inDb: number; outDb: number }>();

    const fxHandle = buildEffectChain(
      this.ctx,
      [{ ...fx, enabled: true }],
      wetPre,
      wetGain,
      true,
      bpm,
      localReduction,
      localLevels,
      this.limiterModeRef
    );

    const slot: PooledChannelFxSlot = {
      key,
      fxId: fx.id,
      slotIn,
      slotOut,
      dryGain,
      wetPre,
      wetGain,
      fxHandle,
      enabled: fx.enabled,
    };

    const redReader = localReduction.get(fx.id);
    if (redReader) {
      this.reductionReaders.set(fx.id, () => (slot.enabled ? redReader() : 0));
    }
    const lvlReader = localLevels.get(fx.id);
    if (lvlReader) {
      this.levelReaders.set(fx.id, () => lvlReader());
    }

    this.stats.created++;
    return slot;
  }

  private disposeSlot(slot: PooledChannelFxSlot): void {
    slot.fxHandle.cleanup();
    try {
      slot.slotIn.disconnect();
      slot.dryGain.disconnect();
      slot.wetPre.disconnect();
      slot.wetGain.disconnect();
      slot.slotOut.disconnect();
    } catch {
      // ignore
    }
    this.reductionReaders.delete(slot.fxId);
    this.levelReaders.delete(slot.fxId);
    this.stats.disposed++;
  }

  private setSlotBypass(slot: PooledChannelFxSlot, enabled: boolean): void {
    if (slot.enabled === enabled) return;
    slot.enabled = enabled;
    const now = this.ctx.currentTime;
    slot.dryGain.gain.cancelScheduledValues(now);
    slot.wetGain.gain.cancelScheduledValues(now);
    slot.dryGain.gain.setValueAtTime(slot.dryGain.gain.value, now);
    slot.wetGain.gain.setValueAtTime(slot.wetGain.gain.value, now);
    slot.dryGain.gain.linearRampToValueAtTime(enabled ? 0 : 1, now + 0.015);
    slot.wetGain.gain.linearRampToValueAtTime(enabled ? 1 : 0, now + 0.015);
  }

  public sync(effects: EffectInstance[], bpm: number): void {
    this.bpm = bpm;
    const diff = computeAudioNodePoolDiff(this.slots.keys(), effects);

    for (const key of diff.disposedKeys) {
      const old = this.slots.get(key);
      if (old) {
        this.disposeSlot(old);
        this.slots.delete(key);
      }
    }

    const orderChanged =
      diff.desiredKeys.length !== this.orderedKeys.length ||
      diff.desiredKeys.some((k, idx) => this.orderedKeys[idx] !== k);

    for (const fx of effects) {
      const key = getEffectPoolKey(fx);
      let slot = this.slots.get(key);
      if (!slot) {
        slot = this.createSlot(fx, bpm);
        this.slots.set(key, slot);
      } else {
        if (orderChanged) {
          this.stats.reusedSyncs++;
        }
        this.setSlotBypass(slot, fx.enabled);
        slot.fxHandle.updateParams([{ ...fx, enabled: true }], bpm);
      }
    }

    if (orderChanged) {
      const now = this.ctx.currentTime;
      const hadActiveChain = this.orderedKeys.length > 0 && diff.desiredKeys.length > 0;
      if (hadActiveChain) {
        this.transitionGain.gain.cancelScheduledValues(now);
        this.transitionGain.gain.setValueAtTime(Math.max(0.0001, this.transitionGain.gain.value), now);
        this.transitionGain.gain.linearRampToValueAtTime(1, now + 0.008);
      }

      try {
        this.inputNode.disconnect();
      } catch {
        // ignore
      }
      for (const s of this.slots.values()) {
        try {
          s.slotOut.disconnect();
        } catch {
          // ignore
        }
      }

      const activeSlots = diff.desiredKeys
        .map((k) => this.slots.get(k))
        .filter((s): s is PooledChannelFxSlot => Boolean(s));

      if (activeSlots.length === 0) {
        this.inputNode.connect(this.transitionGain);
      } else {
        this.inputNode.connect(activeSlots[0].slotIn);
        for (let i = 0; i < activeSlots.length - 1; i++) {
          activeSlots[i].slotOut.connect(activeSlots[i + 1].slotIn);
        }
        activeSlots[activeSlots.length - 1].slotOut.connect(this.transitionGain);
      }
      this.orderedKeys = diff.desiredKeys.slice();
    }
  }

  public cleanup(): void {
    try {
      this.inputNode.disconnect();
      this.transitionGain.disconnect();
    } catch {
      // ignore
    }
    for (const slot of this.slots.values()) {
      this.disposeSlot(slot);
    }
    this.slots.clear();
    this.orderedKeys = [];
  }
}

/**
 * Sequential hybrid offline FX processor so both Web Audio native effects AND
 * sample-accurate dynamic/pitch DSP effects execute in exact chain order during WAV/MP3 export.
 */
export async function processTrackBufferThroughEffectsOffline(
  leftIn: Float32Array,
  rightIn: Float32Array,
  sampleRate: number,
  effects: EffectInstance[],
  bpm = 120
): Promise<{ left: Float32Array; right: Float32Array }> {
  let curL = leftIn;
  let curR = rightIn;

  const active = effects.filter((e) => e.enabled);
  if (active.length === 0) return { left: curL, right: curR };

  let i = 0;
  while (i < active.length) {
    const fx = active[i];
    if (PROCESSOR_EFFECT_TYPES.has(fx.type)) {
      const p = fx.params;
      const outL = new Float32Array(curL.length);
      const outR = new Float32Array(curR.length);

      if (fx.type === 'gate') {
        const st = createGateState();
        processGateStereo(curL, curR, outL, outR, sampleRate, p.threshold ?? -45, p.reduction ?? 0.85, st);
      } else if (fx.type === 'expander') {
        const st = { env: 0 };
        processExpanderStereo(curL, curR, outL, outR, sampleRate, p.threshold ?? -30, p.range ?? 0.45, st);
      } else if (fx.type === 'transient-shaper') {
        const st = createTransientState();
        processTransientStereo(curL, curR, outL, outR, sampleRate, p.attack ?? 4, p.sustain ?? 0, st);
      } else if (fx.type === 'de-esser') {
        const st = createDeEsserState();
        processDeEsserStereo(
          curL,
          curR,
          outL,
          outR,
          sampleRate,
          p.freq ?? 6500,
          p.threshold ?? -24,
          p.amount ?? 6,
          p.attack ?? 4,
          p.release ?? 75,
          st
        );
      } else if (fx.type === 'limiter') {
        const st = createLimiterState(1024);
        processLimiterLookaheadStereo(
          curL,
          curR,
          outL,
          outR,
          sampleRate,
          p.inputGain ?? p.gain ?? 2.5,
          p.threshold ?? -3,
          p.ceiling ?? -0.3,
          p.release ?? 60,
          p.lookahead ?? 3,
          (p.truePeak ?? 1) >= 0.5,
          p.outputGain ?? 0,
          st
        );
      } else if (fx.type === 'pitch-shifter') {
        const st = createPitchShifterState(4096);
        const ratio = Math.pow(2, (p.semitones ?? 0) / 12);
        const mix = (p.mix ?? 100) / 100;
        processGranularPitchShiftStereo(curL, curR, outL, outR, ratio, mix, st);
      } else if (fx.type === 'auto-pitch' || fx.type === 'pitch-correction') {
        const st = createPitchShifterState(4096);
        const blockSize = 1024;
        const tightness = fx.type === 'auto-pitch' ? (p.amount ?? 82) / 100 : (p.retune ?? 65) / 100;
        const humanize = fx.type === 'pitch-correction' ? (p.humanize ?? 25) / 100 : 0.1;
        for (let pos = 0; pos < curL.length; pos += blockSize) {
          const end = Math.min(curL.length, pos + blockSize);
          const sliceL = curL.subarray(pos, end);
          const sliceR = curR.subarray(pos, end);
          const outSliceL = outL.subarray(pos, end);
          const outSliceR = outR.subarray(pos, end);
          const detected = detectPitchHz(sliceL, sampleRate);
          const ratio = detected ? nearestChromaticTargetRatio(detected, tightness, humanize) : 1;
          processGranularPitchShiftStereo(sliceL, sliceR, outSliceL, outSliceR, ratio, 1, st);
        }
      } else if (fx.type === 'autotune') {
        const atParams = readAutoTuneParams(p);
        const atState = createAutoTuneState(sampleRate);
        const atBlock = 1024;
        for (let pos = 0; pos < curL.length; pos += atBlock) {
          const end = Math.min(curL.length, pos + atBlock);
          processAutoTuneStereo(
            curL.subarray(pos, end),
            curR.subarray(pos, end),
            outL.subarray(pos, end),
            outR.subarray(pos, end),
            atParams,
            atState,
            undefined,
            bpm
          );
        }
      }
      curL = outL;
      curR = outR;
      i++;
    } else if (fx.type === 'stereo-widener') {
      const res = applyMidSideWidth(
        curL,
        curR,
        fx.params.width ?? 135,
        fx.params.balance ?? 0,
        (fx.params.monoCheck ?? 0) >= 0.5
      );
      curL = res.left;
      curR = res.right;
      i++;
    } else {
      const batch: EffectInstance[] = [];
      while (i < active.length && !PROCESSOR_EFFECT_TYPES.has(active[i].type) && active[i].type !== 'stereo-widener') {
        batch.push(active[i]);
        i++;
      }
      const off = new OfflineAudioContext(2, Math.max(1, curL.length), sampleRate);
      const buf = off.createBuffer(2, Math.max(1, curL.length), sampleRate);
      const copyL = new Float32Array(curL.length);
      copyL.set(curL);
      const copyR = new Float32Array(curR.length);
      copyR.set(curR);
      buf.copyToChannel(copyL, 0);
      buf.copyToChannel(copyR, 1);

      const src = off.createBufferSource();
      src.buffer = buf;
      const handle = buildEffectChain(off, batch, src, off.destination, false, bpm);
      src.start(0);
      const rendered = await off.startRendering();
      handle.cleanup();
      curL = new Float32Array(rendered.getChannelData(0));
      curR = rendered.numberOfChannels > 1 ? new Float32Array(rendered.getChannelData(1)) : new Float32Array(curL);
    }
  }

  return { left: curL, right: curR };
}

export type TrackSynthParams = SynthEngineTrackParams;

export function resolveEffectiveSynthParams(
  project: ProjectState | undefined,
  track: Track | undefined,
  instrumentOverride?: InstrumentId | string,
  explicitOverride?: InstrumentControlSettings
): SynthEngineTrackParams {
  const canonicalId = resolveInstrumentId(instrumentOverride ?? track?.instrument);
  const inst = explicitOverride ?? project?.instrumentSettings?.[canonicalId];

  const cutoffHz = inst?.cutoff;
  const legacyCutoff =
    cutoffHz === undefined && track?.synthCutoff !== undefined && track.synthCutoff !== 4800
      ? track.synthCutoff
      : undefined;

  const attack =
    inst?.attack !== undefined
      ? inst.attack
      : track?.synthAttack !== undefined && Math.abs(track.synthAttack - 0.012) > 0.0005
      ? track.synthAttack
      : undefined;

  const release =
    inst?.release !== undefined
      ? inst.release
      : track?.synthRelease !== undefined && Math.abs(track.synthRelease - 0.18) > 0.0005
      ? track.synthRelease
      : undefined;

  return {
    volume: inst?.volume,
    cutoffHz,
    cutoff: legacyCutoff,
    attack,
    release,
    detune: track?.synthDetune,
    reverbSend: inst?.reverbSend ?? 0,
    toneA: inst?.toneA,
    toneB: inst?.toneB,
  };
}

export async function renderInstrumentAuditionOffline(
  instrumentId: InstrumentId | string,
  midiPitch = 60,
  noteDurationSec = 0.45,
  totalDurationSec = 0.9,
  settings?: InstrumentControlSettings,
  sampleRate = 48000
): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number }> {
  const safeSr = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : 48000;
  const safeNoteSec = Number.isFinite(noteDurationSec) && noteDurationSec > 0.02 ? noteDurationSec : 0.45;
  const safeTotalSec =
    Number.isFinite(totalDurationSec) && totalDurationSec > 0.05
      ? totalDurationSec
      : safeNoteSec + 0.35;
  const lengthSamples = Math.max(1024, Math.ceil(safeTotalSec * safeSr));
  const off = new OfflineAudioContext(2, lengthSamples, safeSr);
  const params = resolveEffectiveSynthParams(undefined, undefined, instrumentId, settings);

  let wetDest: AudioNode | undefined;
  if (params.reverbSend && params.reverbSend > 0.001) {
    const revIn = off.createGain();
    const conv = off.createConvolver();
    conv.buffer = createImpulseResponse(off, 1.8, 6800);
    const revRet = off.createGain();
    revRet.gain.value = 1.0;
    revIn.connect(conv);
    conv.connect(revRet);
    revRet.connect(off.destination);
    wetDest = revIn;
  }

  const canonical = resolveInstrumentId(instrumentId);
  if (canonical === 'drum-kit') {
    const padMap: Record<number, DrumSampleType> = {
      36: 'kick',
      38: 'snare',
      39: 'clap',
      42: 'hihat',
      46: 'openhat',
      45: 'tom',
      37: 'rim',
      49: 'crash',
    };
    const st = padMap[midiPitch] ?? 'kick';
    const g = off.createGain();
    g.gain.value = params.volume ?? 1.0;
    g.connect(off.destination);
    if (wetDest) {
      const wg = off.createGain();
      wg.gain.value = params.reverbSend ?? 0;
      g.connect(wg);
      wg.connect(wetDest);
    }
    scheduleDrumHit(off, g, st, 108, 0, 0, 0.02);
  } else {
    scheduleInstrumentNote(
      off,
      off.destination,
      canonical,
      midiPitch,
      108,
      0.02,
      safeNoteSec,
      params,
      wetDest
    );
  }

  const buf = await off.startRendering();
  const left = new Float32Array(buf.getChannelData(0));
  const right =
    buf.numberOfChannels > 1 ? new Float32Array(buf.getChannelData(1)) : new Float32Array(left);
  return { left, right, sampleRate: safeSr };
}

export function triggerInstrumentNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  instrument: InstrumentId,
  midiPitch: number,
  velocity: number,
  when: number,
  durationSec: number,
  timbre?: TrackSynthParams,
  wetDestination?: AudioNode,
  onHandle?: (handle: ScheduledAudioHandle) => void
): void {
  scheduleInstrumentNote(
    ctx,
    destination,
    instrument,
    midiPitch,
    velocity,
    when,
    durationSec,
    timbre,
    wetDestination,
    onHandle
  );
}

export function triggerDrumHit(
  ctx: BaseAudioContext,
  destination: AudioNode,
  sampleType: DrumSampleType,
  velocity: number,
  pitchSemitones: number,
  pan: number,
  when: number,
  customBuffer?: AudioBuffer,
  onHandle?: (handle: ScheduledAudioHandle) => void,
  drumVoice?: DrumLaneVoiceSpec
): void {
  scheduleDrumHit(
    ctx,
    destination,
    sampleType,
    velocity,
    pitchSemitones,
    pan,
    when,
    customBuffer,
    onHandle,
    drumVoice
  );
}

interface TrackGraphSlot {
  input: GainNode;
  inputAnalyser: AnalyserNode;
  fader: GainNode;
  pan: StereoPannerNode;
  analyser: AnalyserNode;
  splitter: ChannelSplitterNode;
  analyserL: AnalyserNode;
  analyserR: AnalyserNode;
  sendRev: GainNode;
  sendDly: GainNode;
  fxPool: DynamicChannelFxPool;
  busTarget: BusId | 'master';
}

export class CarrascoAudioEngine {
  private readonly engineId: string;
  private ctx: AudioContext | null = null;
  private contextPromise: Promise<AudioContext> | null = null;
  private masterGain: GainNode | null = null;
  private preMaster: GainNode | null = null;
  private preMasterAnalyser: AnalyserNode | null = null;
  private masterFxPool: DynamicChannelFxPool | null = null;
  private analyser: AnalyserNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;

  constructor() {
    const g = globalThis as unknown as { __CARRASCO_ENGINE_SEQ__?: number };
    const nextSeq = (g.__CARRASCO_ENGINE_SEQ__ ?? 0) + 1;
    g.__CARRASCO_ENGINE_SEQ__ = nextSeq;
    this.engineId = `engine-${nextSeq}`;
    audioDiagnostics.recordEngineCreated(this.engineId);
  }

  private trackBusNodes = new Map<string, TrackGraphSlot>();
  private groupBuses: Record<
    BusId,
    { input: GainNode; fader: GainNode; analyser: AnalyserNode; fxPool: DynamicChannelFxPool }
  > | null = null;
  private fxPoolStats: FxPoolDebugCounters = { created: 0, disposed: 0, reusedSyncs: 0 };

  // Shared Send Buses
  private sendReverbInput: GainNode | null = null;
  private sendReverbConv: ConvolverNode | null = null;
  private sendReverbReturn: GainNode | null = null;
  private sendReverbAnalyser: AnalyserNode | null = null;
  private instReverbInput: GainNode | null = null;
  private instReverbConv: ConvolverNode | null = null;
  private instReverbReturn: GainNode | null = null;
  private previewStopTimer: number | null = null;
  private previewSeq = 0;
  private libraryPreviewSeq = 0;
  private libraryPreviewHandles = new Set<ScheduledAudioHandle>();
  private libraryPreviewCleanupTimer: number | null = null;
  private sendDelayInput: GainNode | null = null;
  private sendDelayNode: DelayNode | null = null;
  private sendDelayFeedback: GainNode | null = null;
  private sendDelayReturn: GainNode | null = null;
  private sendDelayAnalyser: AnalyserNode | null = null;
  private lastSendReverbDecay = -1;

  private audioBuffers = new Map<string, AudioBuffer>();
  private assetHydrator: ((project: ProjectState) => Promise<void>) | null = null;
  private projectGetter: (() => ProjectState) | null = null;
  private onBeatChange: ((beat: number) => void) | null = null;

  private isPlaying = false;
  private playheadBeat = 0;
  private nextScheduleTime = 0;
  private schedulerTimer: number | null = null;
  private schedulerWorker: Worker | null = null;
  private schedulerWorkerUrl: string | null = null;
  private activeSchedulerMode: 'worker' | 'interval' | null = null;
  private isTouchDeviceCached: boolean | null = null;
  private scheduledUntilBeat = 0;
  private wrappedPreScheduledUntilBeat: number | null = null;
  private activeAudioClipSources = new Map<
    string,
    {
      source: AudioBufferSourceNode;
      clipId: string;
      trackId: string;
      iteration: number;
      epoch: number;
      stopAndDisconnect: () => void;
    }
  >();
  private scheduledHandles = new Set<ScheduledAudioHandle>();
  private eventRegistry = new ScheduledEventRegistry();
  private lastStructureSignature = '';
  private lastSyncedProjectRef: ProjectState | null = null;
  private normalizedProjectCache = new WeakMap<ProjectState, ProjectState>();
  private tmpPeakBuf = new Float32Array(256);
  private tmpScopeBufL = new Float32Array(256);
  private tmpScopeBufR = new Float32Array(256);
  private masterTimeBufL = new Float32Array(256);
  private masterTimeBufR = new Float32Array(256);
  private cachedMasterSpectrum: Uint8Array<ArrayBuffer> | null = null;
  private cachedTrackSpectra = new Map<string, Uint8Array<ArrayBuffer>>();
  private cachedBusSpectra = new Map<BusId, Uint8Array<ArrayBuffer>>();

  // Recording state
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micGainNode: GainNode | null = null;
  private micMonitorNode: GainNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private recorderNode: ScriptProcessorNode | null = null;
  private recorderWorkletNode: AudioWorkletNode | null = null;
  private recorderSilenceGain: GainNode | null = null;
  private recordingStateChangeHandler: (() => void) | null = null;
  private recordedChunksL: Float32Array[] = [];
  private recordedChunksR: Float32Array[] = [];
  private liveRecordingPeaks: number[] = [];
  private isRecording = false;
  private recordStartBeat = 0;
  private activeMicDeviceId: string | null = null;
  private activeMicVoiceProcessing: boolean | null = null;
  private micVoiceProcessing = readVoiceProcessingPref();
  private manualLatencyOffsetMs = readManualLatencyOffsetMs();
  private recordCalledCtxTime = 0;
  private recordFirstSampleCtxTime: number | null = null;
  private recordHadPlayback = false;
  private playbackAnchorCtxTime: number | null = null;
  private recordingWhilePlaying = false;
  private recordingLatencyFrames = 0;
  private reductionReaders = new Map<string, () => number>();
  private levelReaders = new Map<string, () => { inDb: number; outDb: number }>();
  private fxReductionHist = new Map<string, number[]>();
  private limiterHist = new Map<string, LimiterTelemetrySample[]>();
  private limiterModeRef: { mode: 'audioworklet-4x-os' | 'scriptprocessor-4x-os' | 'native-fallback' } = {
    mode: 'scriptprocessor-4x-os',
  };
  private monitorFxTrackId: string | null = null;
  private auditionPatternId: string | null = null;
  private loopWrapCount = 0;
  private masterTapNode: ScriptProcessorNode | null = null;
  private masterTapSilence: GainNode | null = null;
  private masterTapChunksL: Float32Array[] = [];
  private masterTapChunksR: Float32Array[] = [];
  private masterTapStartCtxTime = 0;

  public setPatternAudition(patternId: string | null): void {
    const normalized = patternId || null;
    if (this.auditionPatternId === normalized) return;
    this.auditionPatternId = normalized;
    if (this.isPlaying) {
      const now = this.ctx?.currentTime ?? 0;
      this.cancelAllScheduledAudio();
      this.eventRegistry.advanceEpoch();
      this.playheadBeat = 0;
      this.loopWrapCount = 0;
      this.scheduledUntilBeat = 0;
      this.wrappedPreScheduledUntilBeat = null;
      this.nextScheduleTime = now + 0.04;
      this.playbackAnchorCtxTime = this.nextScheduleTime;
      this.onBeatChange?.(0);
      audioDiagnostics.setEventRegistrySize(this.eventRegistry.size);
      this.tickScheduler();
    }
  }

  public getPatternAudition(): string | null {
    return this.auditionPatternId;
  }

  public getEngineId(): string {
    return this.engineId;
  }

  public setActiveScreen(screen: string): void {
    audioDiagnostics.setActiveScreen(screen);
  }

  public setDiagnosticsEnabled(enabled: boolean): void {
    audioDiagnostics.setEnabled(enabled);
    if (this.ctx) audioDiagnostics.updateContextTelemetry(this.ctx);
  }

  public getDiagnosticsSnapshot(): AudioDiagnosticsSnapshot {
    if (this.ctx) {
      audioDiagnostics.updateContextTelemetry(this.ctx);
      audioDiagnostics.setGraphConnectionPathsCount(
        this.trackBusNodes.size > 0 ? this.trackBusNodes.size : this.analyser ? 1 : 0
      );
    }
    this.syncClipSourceDiagnostics();
    audioDiagnostics.setEventRegistrySize(this.eventRegistry.size);
    return audioDiagnostics.getSnapshot(this.getActiveVoiceCount());
  }

  public async startMasterTap(): Promise<{ ok: boolean; sampleRate: number; startCtxTime: number }> {
    const ctx = await this.ensureContext();
    this.stopMasterTap();
    if (!this.masterGain) {
      return { ok: false, sampleRate: ctx.sampleRate, startCtxTime: ctx.currentTime };
    }
    this.masterTapChunksL = [];
    this.masterTapChunksR = [];
    this.masterTapStartCtxTime = ctx.currentTime;
    const tap = ctx.createScriptProcessor(2048, 2, 2);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    tap.onaudioprocess = (ev) => {
      const l = ev.inputBuffer.getChannelData(0);
      const r = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : l;
      this.masterTapChunksL.push(new Float32Array(l));
      this.masterTapChunksR.push(new Float32Array(r));
    };
    this.masterGain.connect(tap);
    tap.connect(mute);
    mute.connect(ctx.destination);
    this.masterTapNode = tap;
    this.masterTapSilence = mute;
    return { ok: true, sampleRate: ctx.sampleRate, startCtxTime: this.masterTapStartCtxTime };
  }

  public stopMasterTap(): {
    left: Float32Array;
    right: Float32Array;
    sampleRate: number;
    startCtxTime: number;
  } {
    const sr = this.ctx?.sampleRate ?? 48000;
    if (this.masterTapNode) {
      try {
        this.masterGain?.disconnect(this.masterTapNode);
      } catch {
        // ignore
      }
      try {
        this.masterTapNode.disconnect();
      } catch {
        // ignore
      }
      this.masterTapNode.onaudioprocess = null;
      this.masterTapNode = null;
    }
    if (this.masterTapSilence) {
      try {
        this.masterTapSilence.disconnect();
      } catch {
        // ignore
      }
      this.masterTapSilence = null;
    }
    const len = this.masterTapChunksL.reduce((acc, c) => acc + c.length, 0);
    const left = new Float32Array(len);
    const right = new Float32Array(len);
    let pos = 0;
    for (let i = 0; i < this.masterTapChunksL.length; i++) {
      left.set(this.masterTapChunksL[i], pos);
      right.set(this.masterTapChunksR[i], pos);
      pos += this.masterTapChunksL[i].length;
    }
    this.masterTapChunksL = [];
    this.masterTapChunksR = [];
    return { left, right, sampleRate: sr, startCtxTime: this.masterTapStartCtxTime };
  }

  public async ensureContext(sampleRate?: number): Promise<AudioContext> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      await registerCarrascoWorklets(this.ctx);
      audioDiagnostics.updateContextTelemetry(this.ctx);
      return this.ctx;
    }
    if (this.contextPromise) {
      return this.contextPromise;
    }

    this.contextPromise = (async () => {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      // phones need a larger output buffer or playback crackles under load
      const hint: AudioContextLatencyCategory = this.isTouchDevice() ? 'playback' : 'interactive';
      const opts: AudioContextOptions = sampleRate
        ? { sampleRate, latencyHint: hint }
        : { latencyHint: hint };
      const ctx = new AC(opts);
      this.ctx = ctx;
      audioDiagnostics.recordContextCreated(ctx, 'interactive');

      this.masterGain = ctx.createGain();
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.splitter = ctx.createChannelSplitter(2);
      this.analyserL = ctx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR = ctx.createAnalyser();
      this.analyserR.fftSize = 256;

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.splitter);
      this.splitter.connect(this.analyserL, 0);
      this.splitter.connect(this.analyserR, 1);
      this.analyser.connect(ctx.destination);

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const workletOk = await registerCarrascoWorklets(ctx);
      if (workletOk && this.projectGetter && this.masterFxPool) {
        // Sync only effect pools incrementally without tearing down tracks or reverb IRs
        this.rebuildGraph(this.projectGetter());
      }
      audioDiagnostics.updateContextTelemetry(ctx);
      return ctx;
    })();

    try {
      return await this.contextPromise;
    } finally {
      this.contextPromise = null;
    }
  }

  public registerProjectGetter(getter: () => ProjectState, onBeat: (beat: number) => void): void {
    this.projectGetter = getter;
    this.onBeatChange = onBeat;
  }

  public registerAssetHydrator(hydrator: (project: ProjectState) => Promise<void>): void {
    this.assetHydrator = hydrator;
  }

  public hasAudioAsset(assetId: string): boolean {
    return this.audioBuffers.has(assetId);
  }

  private async decodeBytesSafely(
    arrayBuffer: ArrayBuffer,
    sampleRateHint = 48000
  ): Promise<AudioBuffer> {
    if (this.ctx) {
      return this.ctx.decodeAudioData(arrayBuffer.slice(0));
    }
    const decoderCtx = new OfflineAudioContext(2, 1, Math.max(8000, sampleRateHint || 48000));
    return decoderCtx.decodeAudioData(arrayBuffer.slice(0));
  }

  private createBufferFromChannels(channels: Float32Array[], sampleRate: number): AudioBuffer {
    const channelCount = Math.max(1, channels.length);
    const length = channels[0]?.length ?? 1;
    const sr = sampleRate || this.ctx?.sampleRate || 48000;
    let buf: AudioBuffer;
    if (this.ctx) {
      buf = this.ctx.createBuffer(channelCount, length, sr);
    } else if (typeof AudioBuffer !== 'undefined') {
      buf = new AudioBuffer({ numberOfChannels: channelCount, length, sampleRate: sr });
    } else {
      const off = new OfflineAudioContext(channelCount, 1, sr);
      buf = off.createBuffer(channelCount, length, sr);
    }
    channels.forEach((ch, idx) => {
      const copy = new Float32Array(ch.length);
      copy.set(ch);
      buf.copyToChannel(copy, idx);
    });
    return buf;
  }

  public async decodeStoredAudioAsset(asset: AudioAssetRecord): Promise<AudioAssetRecord> {
    const fileName = asset.fileName || asset.name || asset.id;
    if (asset.channels && asset.channels.length > 0 && asset.channels[0].length > 0) {
      if (!this.audioBuffers.has(asset.id)) {
        const buf = this.createBufferFromChannels(asset.channels, asset.sampleRate || 48000);
        this.audioBuffers.set(asset.id, buf);
      }
      return { ...asset, status: 'ready', errorMessage: undefined };
    }

    if (!asset.encodedBytes || asset.encodedBytes.byteLength === 0) {
      const err = new Error(`Audio asset "${fileName}" has no encoded bytes to decode.`);
      err.name = 'MissingEncodedBytesError';
      audioDiagnostics.upsertAudioAssetDiagnostic(asset.id, {
        fileName,
        status: 'error',
        errorName: err.name,
      });
      audioDiagnostics.recordAssetEvent('decode-error', asset.id, err.message);
      throw err;
    }

    let decoded: AudioBuffer;
    try {
      decoded = await this.decodeBytesSafely(asset.encodedBytes, asset.sampleRate || 48000);
    } catch (rawErr) {
      const errName = rawErr instanceof Error ? rawErr.name || 'EncodingError' : 'EncodingError';
      const msg = `Could not decode stored audio "${fileName}".`;
      audioDiagnostics.upsertAudioAssetDiagnostic(asset.id, {
        fileName,
        status: 'error',
        errorName: errName,
      });
      audioDiagnostics.recordAssetEvent('decode-error', asset.id, `${errName}: ${msg}`);
      const err = new Error(msg);
      err.name = errName;
      throw err;
    }

    if (!decoded || decoded.length === 0 || decoded.duration <= 0) {
      const err = new Error(`Decoded audio "${fileName}" has 0 frames.`);
      err.name = 'EmptyAudioError';
      audioDiagnostics.upsertAudioAssetDiagnostic(asset.id, {
        fileName,
        status: 'error',
        errorName: err.name,
      });
      audioDiagnostics.recordAssetEvent('decode-error', asset.id, err.message);
      throw err;
    }

    const channels: Float32Array[] = [];
    for (let i = 0; i < Math.min(2, decoded.numberOfChannels); i++) {
      channels.push(new Float32Array(decoded.getChannelData(i)));
    }
    if (channels.length === 1) {
      channels.push(new Float32Array(channels[0]));
    }
    this.audioBuffers.set(asset.id, decoded);

    const peaks =
      asset.peaks && asset.peaks.length > 0 ? asset.peaks : computeWaveformPeaks(channels[0], 140);
    const hydrated: AudioAssetRecord = {
      ...asset,
      fileName,
      mimeType: inferAudioMimeType(fileName, asset.mimeType),
      sampleRate: decoded.sampleRate,
      channelCount: decoded.numberOfChannels,
      channels,
      durationSec: decoded.duration,
      peaks,
      storageVersion: asset.storageVersion ?? 2,
      encodedByteLength: asset.encodedByteLength ?? asset.encodedBytes.byteLength,
      status: 'ready',
      errorMessage: undefined,
    };

    audioDiagnostics.upsertAudioAssetDiagnostic(asset.id, {
      fileName,
      bytesInMemory: computeAssetMemoryBytes(hydrated),
      bytesPersisted: hydrated.encodedByteLength ?? 0,
      status: 'ready',
      errorName: null,
    });
    audioDiagnostics.recordAssetEvent(
      'decode-ok',
      asset.id,
      `"${fileName}" ${decoded.duration.toFixed(2)}s @ ${decoded.sampleRate}Hz`
    );
    return hydrated;
  }

  public async loadAudioAsset(asset: AudioAssetRecord): Promise<void> {
    if (this.audioBuffers.has(asset.id)) {
      return;
    }
    if ((!asset.channels || asset.channels.length === 0 || !asset.channels[0]?.length) && asset.encodedBytes && asset.encodedBytes.byteLength > 0) {
      await this.decodeStoredAudioAsset(asset);
      return;
    }
    if (!asset.channels || asset.channels.length === 0 || !asset.channels[0]?.length) {
      return;
    }
    const buf = this.createBufferFromChannels(asset.channels, asset.sampleRate || 48000);
    this.audioBuffers.set(asset.id, buf);
  }

  public async decodeUploadedFile(file: File): Promise<AudioAssetRecord> {
    const check = validateAudioFile(file);
    if (!check.valid) {
      throw new Error(check.error || 'Unsupported audio file format.');
    }
    const arrayBuffer = await file.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      throw new Error(`Audio file "${file.name}" is empty (0 bytes).`);
    }
    let decoded: AudioBuffer;
    try {
      decoded = await this.decodeBytesSafely(arrayBuffer, 48000);
    } catch {
      throw new Error(
        `Could not decode "${file.name}". The file may be corrupted or use an unsupported codec.`
      );
    }
    if (!decoded || decoded.length === 0 || decoded.duration <= 0) {
      throw new Error(`Audio file "${file.name}" contains no audio frames.`);
    }
    const channels: Float32Array[] = [];
    for (let i = 0; i < Math.min(2, decoded.numberOfChannels); i++) {
      channels.push(new Float32Array(decoded.getChannelData(i)));
    }
    if (channels.length === 1) {
      channels.push(new Float32Array(channels[0]));
    }
    const id = `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const asset: AudioAssetRecord = {
      id,
      name: file.name.replace(/\.[^.]+$/, ''),
      fileName: file.name,
      mimeType: inferAudioMimeType(file.name, file.type),
      sampleRate: decoded.sampleRate,
      channelCount: decoded.numberOfChannels,
      channels,
      durationSec: decoded.duration,
      peaks: computeWaveformPeaks(channels[0], 140),
      createdAt: Date.now(),
      storageVersion: 2,
      encodedBytes: arrayBuffer,
      encodedByteLength: arrayBuffer.byteLength,
      status: 'ready',
    };
    this.audioBuffers.set(id, decoded);
    audioDiagnostics.upsertAudioAssetDiagnostic(id, {
      fileName: file.name,
      bytesInMemory: computeAssetMemoryBytes(asset),
      bytesPersisted: 0,
      status: 'ready',
      lastSaveResult: 'pending',
      errorName: null,
    });
    audioDiagnostics.recordAssetEvent(
      'import',
      id,
      `"${file.name}" (${arrayBuffer.byteLength} B, ${decoded.duration.toFixed(2)}s)`
    );
    return asset;
  }

  public getFxPoolStats(): {
    created: number;
    disposed: number;
    reusedSyncs: number;
    activeNodeCount: number;
    channels: Record<string, string[]>;
  } {
    const channels: Record<string, string[]> = {};
    let activeNodeCount = 0;
    if (this.masterFxPool) {
      const keys = this.masterFxPool.getActiveKeys();
      channels.master = keys;
      activeNodeCount += keys.length;
    }
    this.trackBusNodes.forEach((slot, trackId) => {
      const keys = slot.fxPool.getActiveKeys();
      channels[`track:${trackId}`] = keys;
      activeNodeCount += keys.length;
    });
    if (this.groupBuses) {
      for (const bid of MIXER_BUS_ORDER) {
        const keys = this.groupBuses[bid].fxPool.getActiveKeys();
        channels[`bus:${bid}`] = keys;
        activeNodeCount += keys.length;
      }
    }
    return {
      created: this.fxPoolStats.created,
      disposed: this.fxPoolStats.disposed,
      reusedSyncs: this.fxPoolStats.reusedSyncs,
      activeNodeCount,
      channels,
    };
  }

  private getNormalizedProject(rawProject: ProjectState): ProjectState {
    const cached = this.normalizedProjectCache.get(rawProject);
    if (cached) return cached;
    const normalized = normalizeProjectState(rawProject);
    this.normalizedProjectCache.set(rawProject, normalized);
    return normalized;
  }

  private createTrackSlot(track: Track, bpm: number): TrackGraphSlot {
    const ctx = this.ctx!;
    const input = ctx.createGain();
    const inputAnalyser = ctx.createAnalyser();
    inputAnalyser.fftSize = 128;
    input.connect(inputAnalyser);

    const fader = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    analyserL.fftSize = 128;
    const analyserR = ctx.createAnalyser();
    analyserR.fftSize = 128;
    const sendRev = ctx.createGain();
    const sendDly = ctx.createGain();

    const fxPool = new DynamicChannelFxPool(
      ctx,
      inputAnalyser,
      fader,
      bpm,
      this.reductionReaders,
      this.levelReaders,
      this.limiterModeRef,
      this.fxPoolStats
    );
    fxPool.sync(track.effects, bpm);
    fader.connect(pan);
    pan.connect(analyser);
    analyser.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);

    const targetBus =
      track.busTarget !== 'master' && this.groupBuses?.[track.busTarget]
        ? this.groupBuses[track.busTarget].input
        : this.preMaster!;
    analyser.connect(targetBus);

    // Post-fader sends
    pan.connect(sendRev);
    sendRev.connect(this.sendReverbInput!);
    pan.connect(sendDly);
    sendDly.connect(this.sendDelayInput!);

    return {
      input,
      inputAnalyser,
      fader,
      pan,
      analyser,
      splitter,
      analyserL,
      analyserR,
      sendRev,
      sendDly,
      fxPool,
      busTarget: track.busTarget,
    };
  }

  private disposeTrackSlot(slot: TrackGraphSlot): void {
    slot.fxPool.cleanup();
    try {
      slot.input.disconnect();
      slot.inputAnalyser.disconnect();
      slot.fader.disconnect();
      slot.pan.disconnect();
      slot.analyser.disconnect();
      slot.splitter.disconnect();
      slot.analyserL.disconnect();
      slot.analyserR.disconnect();
      slot.sendRev.disconnect();
      slot.sendDly.disconnect();
    } catch {
      // ignore
    }
  }

  public rebuildGraph(rawProject: ProjectState): void {
    if (!this.ctx || !this.masterGain) return;
    const project = this.getNormalizedProject(rawProject);

    let routingSig = '';
    for (let i = 0; i < project.tracks.length; i++) {
      const t = project.tracks[i];
      routingSig += `${t.id}:${t.busTarget}|`;
    }

    // Initialize shared Master, Group Buses, Send Reverb & Delay ONCE without tearing down live nodes later
    const needsBaseInit =
      !this.preMaster ||
      !this.preMasterAnalyser ||
      !this.masterFxPool ||
      !this.groupBuses ||
      !this.sendReverbInput ||
      !this.instReverbInput ||
      !this.sendDelayInput;

    if (needsBaseInit) {
      audioDiagnostics.recordGraphRebuild('full-rebuild', project.tracks.length, 'init-base');

      const preMaster = this.ctx.createGain();
      const preMasterAnalyser = this.ctx.createAnalyser();
      preMasterAnalyser.fftSize = 128;
      preMaster.connect(preMasterAnalyser);
      this.preMaster = preMaster;
      this.preMasterAnalyser = preMasterAnalyser;
      this.masterFxPool = new DynamicChannelFxPool(
        this.ctx,
        preMasterAnalyser,
        this.masterGain,
        project.bpm,
        this.reductionReaders,
        this.levelReaders,
        this.limiterModeRef,
        this.fxPoolStats
      );
      this.masterFxPool.sync(project.masterEffects, project.bpm);

      const mkBus = (busId: BusId) => {
        const input = this.ctx!.createGain();
        const fader = this.ctx!.createGain();
        const analyser = this.ctx!.createAnalyser();
        analyser.fftSize = 128;
        const fxPool = new DynamicChannelFxPool(
          this.ctx!,
          input,
          fader,
          project.bpm,
          this.reductionReaders,
          this.levelReaders,
          this.limiterModeRef,
          this.fxPoolStats
        );
        fxPool.sync(project.busEffects?.[busId] ?? [], project.bpm);
        fader.connect(analyser);
        analyser.connect(preMaster);
        return { input, fader, analyser, fxPool };
      };
      this.groupBuses = {
        drums: mkBus('drums'),
        vocals: mkBus('vocals'),
        guitars: mkBus('guitars'),
        fx: mkBus('fx'),
        music: mkBus('music'),
      };

      this.sendReverbInput = this.ctx.createGain();
      this.sendReverbConv = this.ctx.createConvolver();
      this.lastSendReverbDecay = project.sendReverbDecay;
      const irBuffer = createImpulseResponse(this.ctx, Math.max(1.2, project.sendReverbDecay), 6800);
      this.sendReverbConv.buffer = irBuffer;
      this.sendReverbReturn = this.ctx.createGain();
      this.sendReverbReturn.gain.value = project.sendReverbVolume ?? 0.85;
      this.sendReverbAnalyser = this.ctx.createAnalyser();
      this.sendReverbAnalyser.fftSize = 128;
      this.sendReverbInput.connect(this.sendReverbConv);
      this.sendReverbConv.connect(this.sendReverbReturn);
      this.sendReverbReturn.connect(this.sendReverbAnalyser);
      this.sendReverbAnalyser.connect(preMaster);

      this.instReverbInput = this.ctx.createGain();
      this.instReverbConv = this.ctx.createConvolver();
      this.instReverbConv.buffer = irBuffer;
      this.instReverbReturn = this.ctx.createGain();
      this.instReverbReturn.gain.value = 1.0;
      this.instReverbInput.connect(this.instReverbConv);
      this.instReverbConv.connect(this.instReverbReturn);
      this.instReverbReturn.connect(preMaster);

      this.sendDelayInput = this.ctx.createGain();
      this.sendDelayNode = this.ctx.createDelay(2.0);
      const delayLp = this.ctx.createBiquadFilter();
      delayLp.type = 'lowpass';
      delayLp.frequency.value = 4400;
      this.sendDelayFeedback = this.ctx.createGain();
      this.sendDelayReturn = this.ctx.createGain();
      this.sendDelayReturn.gain.value = project.sendDelayVolume ?? 0.8;
      this.sendDelayAnalyser = this.ctx.createAnalyser();
      this.sendDelayAnalyser.fftSize = 128;

      this.sendDelayInput.connect(this.sendDelayNode);
      this.sendDelayNode.connect(delayLp);
      delayLp.connect(this.sendDelayFeedback);
      this.sendDelayFeedback.connect(this.sendDelayNode);
      delayLp.connect(this.sendDelayReturn);
      this.sendDelayReturn.connect(this.sendDelayAnalyser);
      this.sendDelayAnalyser.connect(preMaster);
    } else {
      audioDiagnostics.recordGraphRebuild('incremental-sync', project.tracks.length, routingSig);
      this.masterFxPool!.sync(project.masterEffects, project.bpm);
      for (const bid of MIXER_BUS_ORDER) {
        this.groupBuses![bid].fxPool.sync(project.busEffects?.[bid] ?? [], project.bpm);
      }
    }

    // Surgical track reconciliation: remove deleted tracks, re-route only changed busTarget, add only new tracks!
    const desiredIds = new Set(project.tracks.map((t) => t.id));
    for (const [existingId, slot] of Array.from(this.trackBusNodes.entries())) {
      if (!desiredIds.has(existingId)) {
        this.disposeTrackSlot(slot);
        this.trackBusNodes.delete(existingId);
        this.cachedTrackSpectra.delete(existingId);
      }
    }

    for (const track of project.tracks) {
      const existing = this.trackBusNodes.get(track.id);
      if (!existing) {
        this.trackBusNodes.set(track.id, this.createTrackSlot(track, project.bpm));
      } else {
        existing.fxPool.sync(track.effects, project.bpm);
        if (existing.busTarget !== track.busTarget) {
          try {
            existing.analyser.disconnect();
            existing.analyser.connect(existing.splitter);
            const targetBus =
              track.busTarget !== 'master' && this.groupBuses?.[track.busTarget]
                ? this.groupBuses[track.busTarget].input
                : this.preMaster!;
            existing.analyser.connect(targetBus);
            existing.busTarget = track.busTarget;
          } catch {
            // ignore disconnect race
          }
        }
      }
    }

    this.lastStructureSignature = routingSig;
    this.updateMixerLevelsNormalized(project);
    this.lastSyncedProjectRef = rawProject;
  }

  public updateMixerLevels(rawProject: ProjectState): void {
    if (!this.masterGain || !this.ctx) return;
    this.updateMixerLevelsNormalized(this.getNormalizedProject(rawProject));
  }

  private updateMixerLevelsNormalized(project: ProjectState): void {
    if (!this.masterGain || !this.ctx) return;
    const now = this.ctx.currentTime;

    this.masterGain.gain.setTargetAtTime(project.masterVolume, now, 0.015);

    if (this.groupBuses) {
      const bv = project.busVolumes!;
      for (const bid of MIXER_BUS_ORDER) {
        const busAudible = isBusAudibleInMix(bid, project.tracks, project.busMutes, project.busSolos);
        this.groupBuses[bid].fader.gain.setTargetAtTime(busAudible ? bv[bid] : 0, now, 0.015);
      }
    }

    if (this.sendReverbReturn) {
      this.sendReverbReturn.gain.setTargetAtTime(project.sendReverbVolume ?? 0.85, now, 0.015);
    }
    if (this.sendDelayReturn) {
      this.sendDelayReturn.gain.setTargetAtTime(project.sendDelayVolume ?? 0.8, now, 0.015);
    }

    if (this.sendDelayNode && this.sendDelayFeedback) {
      const secPerBeat = 60 / Math.max(40, Math.min(300, project.bpm));
      const dlyTime = Math.max(0.03, Math.min(1.8, project.sendDelayTimeBeats * secPerBeat));
      this.sendDelayNode.delayTime.setTargetAtTime(dlyTime, now, 0.02);
      this.sendDelayFeedback.gain.setTargetAtTime(Math.min(0.85, project.sendDelayFeedback), now, 0.015);
    }
    if (this.sendReverbConv && Math.abs(project.sendReverbDecay - this.lastSendReverbDecay) > 0.05) {
      this.lastSendReverbDecay = project.sendReverbDecay;
      this.sendReverbConv.buffer = createImpulseResponse(this.ctx, project.sendReverbDecay, 6800);
    }

    for (const t of project.tracks) {
      const node = this.trackBusNodes.get(t.id);
      if (!node) continue;
      const audible = isTrackAudibleInMix(t, project.tracks, project.busMutes, project.busSolos);
      const autoClip = project.clips.find(
        (c) =>
          c.trackId === t.id &&
          c.type === 'automation' &&
          this.playheadBeat >= c.startBeat &&
          this.playheadBeat <= c.startBeat + c.durationBeats
      );
      let volMul = 1;
      let panOffset = 0;
      if (autoClip && this.isPlaying) {
        const val = sampleAutomationValue(autoClip.automationPoints, this.playheadBeat - autoClip.startBeat, 1);
        if (autoClip.automationTarget === 'pan') {
          panOffset = val * 2 - 1;
        } else {
          volMul = val;
        }
      }
      node.fader.gain.setTargetAtTime(audible ? t.volume * volMul : 0, now, 0.015);
      node.pan.pan.setTargetAtTime(
        Math.max(-1, Math.min(1, autoClip?.automationTarget === 'pan' && this.isPlaying ? panOffset : t.pan)),
        now,
        0.015
      );
      node.sendRev.gain.setTargetAtTime(audible ? t.sendReverb : 0, now, 0.015);
      node.sendDly.gain.setTargetAtTime(audible ? t.sendDelay : 0, now, 0.015);
    }
  }

  public async previewNote(track: Track, midiPitch: number, velocity = 105, durationSec = 0.35): Promise<void> {
    const project = this.projectGetter?.();
    const ctx = await this.ensureContext();
    if (project) this.rebuildGraph(project);
    const dest = this.trackBusNodes.get(track.id)?.input ?? this.masterGain!;
    const params = resolveEffectiveSynthParams(project, track);
    triggerInstrumentNote(
      ctx,
      dest,
      track.instrument,
      midiPitch,
      velocity,
      ctx.currentTime + 0.005,
      durationSec,
      params,
      this.instReverbInput ?? undefined
    );
  }

  public async previewInstrumentCard(
    track: Track | undefined,
    instrumentId: InstrumentId | string,
    midiPitch: number,
    durationMs = 1000,
    explicitSettings?: InstrumentControlSettings
  ): Promise<void> {
    const seq = ++this.previewSeq;
    if (this.previewStopTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.previewStopTimer);
      this.previewStopTimer = null;
    }

    const previewKey = '__inst_card_preview__';
    voiceManager.clearCanceled(previewKey);
    voiceManager.releaseLiveVoice(previewKey, 0.012);
    voiceManager.clearCanceled(previewKey);

    const project = this.projectGetter?.();
    const ctx = await this.ensureContext();
    if (seq !== this.previewSeq) return;
    if (project) this.rebuildGraph(project);

    const dest = (track ? this.trackBusNodes.get(track.id)?.input : undefined) ?? this.masterGain;
    if (!dest) return;

    const canonical = resolveInstrumentId(instrumentId);
    const params = resolveEffectiveSynthParams(project, track, canonical, explicitSettings);

    startLiveInstrumentNote(
      ctx,
      dest,
      previewKey,
      canonical,
      midiPitch,
      108,
      params,
      canonical === 'drum-kit',
      this.instReverbInput ?? undefined
    );

    if (canonical !== 'drum-kit' && typeof window !== 'undefined') {
      this.previewStopTimer = window.setTimeout(() => {
        if (this.previewSeq !== seq) return;
        this.previewStopTimer = null;
        voiceManager.releaseLiveVoice(previewKey);
      }, Math.max(120, durationMs));
    }
  }

  private clearActiveLibraryPreviewHandles(): void {
    if (this.libraryPreviewCleanupTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.libraryPreviewCleanupTimer);
      this.libraryPreviewCleanupTimer = null;
    }
    const now = this.ctx?.currentTime ?? 0;
    for (const handle of this.libraryPreviewHandles) {
      handle.cancel(now);
    }
    this.libraryPreviewHandles.clear();
  }

  public cancelLibraryPreviews(): void {
    this.libraryPreviewSeq += 1;
    this.clearActiveLibraryPreviewHandles();
  }

  public getActiveLibraryPreviewHandleCount(): number {
    const now = this.ctx?.currentTime ?? 0;
    for (const handle of Array.from(this.libraryPreviewHandles)) {
      if (handle.endTimeSec <= now) {
        this.libraryPreviewHandles.delete(handle);
      }
    }
    return this.libraryPreviewHandles.size;
  }

  public async previewDrumKit(kit: {
    id?: string;
    bpm: number;
    kitVoiceVersion?: number;
    lanes: DrumLane[];
  }): Promise<void> {
    const seq = ++this.libraryPreviewSeq;
    this.clearActiveLibraryPreviewHandles();

    const project = this.projectGetter?.();
    const ctx = await this.ensureContext();
    if (seq !== this.libraryPreviewSeq) return;
    if (project) this.rebuildGraph(project);

    const dest = this.preMaster ?? this.masterGain;
    if (!dest) return;

    const { durationSec } = scheduleDrumKitPreviewHits(
      ctx,
      dest,
      kit,
      ctx.currentTime + 0.025,
      (handle) => {
        if (seq !== this.libraryPreviewSeq) {
          handle.cancel(ctx.currentTime);
          return;
        }
        this.libraryPreviewHandles.add(handle);
      }
    );

    if (typeof window !== 'undefined') {
      this.libraryPreviewCleanupTimer = window.setTimeout(() => {
        if (seq !== this.libraryPreviewSeq) return;
        this.libraryPreviewCleanupTimer = null;
        this.getActiveLibraryPreviewHandleCount();
      }, Math.ceil(durationSec * 1000) + 120);
    }
  }

  public async previewMelodicLoop(loop: {
    instrument: InstrumentId | string;
    notes: MidiNote[];
    bpm?: number;
  }): Promise<void> {
    const seq = ++this.libraryPreviewSeq;
    this.clearActiveLibraryPreviewHandles();

    const project = this.projectGetter?.();
    const ctx = await this.ensureContext();
    if (seq !== this.libraryPreviewSeq) return;
    if (project) this.rebuildGraph(project);

    const dest = this.preMaster ?? this.masterGain;
    if (!dest) return;

    const canonical = resolveInstrumentId(loop.instrument);
    const params = resolveEffectiveSynthParams(project, undefined, canonical);
    const secPerBeat = 60 / Math.max(40, Math.min(240, project?.bpm ?? loop.bpm ?? 120));
    const startWhen = ctx.currentTime + 0.025;
    let maxEndSec = startWhen + 0.5;

    for (const note of loop.notes) {
      const when = startWhen + Math.max(0, note.startBeat) * secPerBeat;
      const durSec = Math.max(0.08, note.durationBeats * secPerBeat);
      maxEndSec = Math.max(maxEndSec, when + durSec + 0.5);
      triggerInstrumentNote(
        ctx,
        dest,
        canonical,
        note.pitch + (note.cents ?? 0) / 100,
        note.velocity,
        when,
        durSec,
        params,
        this.instReverbInput ?? undefined,
        (handle) => {
          if (seq !== this.libraryPreviewSeq) {
            handle.cancel(ctx.currentTime);
            return;
          }
          this.libraryPreviewHandles.add(handle);
        }
      );
    }

    if (typeof window !== 'undefined') {
      this.libraryPreviewCleanupTimer = window.setTimeout(() => {
        if (seq !== this.libraryPreviewSeq) return;
        this.libraryPreviewCleanupTimer = null;
        this.getActiveLibraryPreviewHandleCount();
      }, Math.ceil((maxEndSec - ctx.currentTime) * 1000) + 120);
    }
  }

  public async previewDrum(
    track: Track,
    sampleType: DrumSampleType,
    pitch = 0,
    pan = 0,
    customAudioId?: string,
    drumVoice?: DrumLaneVoiceSpec,
    kitVoiceVersion = 1
  ): Promise<void> {
    const project = this.projectGetter?.();
    const ctx = await this.ensureContext();
    if (project) this.rebuildGraph(project);
    const dest = this.trackBusNodes.get(track.id)?.input ?? this.masterGain!;
    const customBuf = customAudioId ? this.audioBuffers.get(customAudioId) : undefined;
    triggerDrumHit(
      ctx,
      dest,
      sampleType,
      115,
      pitch,
      pan,
      ctx.currentTime + 0.005,
      customBuf,
      undefined,
      kitVoiceVersion >= 2 ? drumVoice : undefined
    );
  }

  public getPlayheadBeat(): number {
    return this.playheadBeat;
  }

  public getActiveVoiceCount(): number {
    return voiceManager.getActiveVoiceCount();
  }

  public updateLiveInstrumentControls(
    instrumentId: string,
    params: { volume?: number; cutoff?: number; reverbSend?: number }
  ): void {
    voiceManager.updateLiveInstrumentParams(instrumentId, {
      volume: params.volume,
      cutoffHz: params.cutoff,
      reverbSend: params.reverbSend,
    });
  }

  public async startLiveNote(
    voiceKey: string,
    track: Track,
    midiPitch: number,
    velocity = 108
  ): Promise<void> {
    voiceManager.clearCanceled(voiceKey);
    voiceManager.releaseLiveVoice(voiceKey, 0.01);
    voiceManager.clearCanceled(voiceKey);

    const project = this.projectGetter?.();
    const ctx = await this.ensureContext();
    if (voiceManager.isCanceled(voiceKey)) {
      voiceManager.clearCanceled(voiceKey);
      return;
    }
    if (project) this.rebuildGraph(project);
    const dest = this.trackBusNodes.get(track.id)?.input ?? this.masterGain;
    if (!dest) return;

    const params = resolveEffectiveSynthParams(project, track);
    startLiveInstrumentNote(
      ctx,
      dest,
      voiceKey,
      track.instrument,
      midiPitch,
      velocity,
      params,
      track.type === 'drum',
      this.instReverbInput ?? undefined
    );
  }

  public async startStandaloneLiveNote(
    voiceKey: string,
    instrumentId: InstrumentId | string,
    midiPitch: number,
    velocity = 108,
    explicitSettings?: InstrumentControlSettings
  ): Promise<void> {
    voiceManager.clearCanceled(voiceKey);
    voiceManager.releaseLiveVoice(voiceKey, 0.01);
    voiceManager.clearCanceled(voiceKey);

    const project = this.projectGetter?.();
    const ctx = await this.ensureContext();
    if (voiceManager.isCanceled(voiceKey)) {
      voiceManager.clearCanceled(voiceKey);
      return;
    }
    if (project) this.rebuildGraph(project);
    const dest = this.masterGain;
    if (!dest) return;

    const canonical = resolveInstrumentId(instrumentId);
    const params = resolveEffectiveSynthParams(project, undefined, canonical, explicitSettings);
    startLiveInstrumentNote(
      ctx,
      dest,
      voiceKey,
      canonical,
      midiPitch,
      velocity,
      params,
      canonical === 'drum-kit',
      this.instReverbInput ?? undefined
    );
  }

  public stopLiveNote(voiceKey: string): void {
    voiceManager.releaseLiveVoice(voiceKey);
  }

  public stopAllLiveNotes(): void {
    voiceManager.stopAll();
  }

  public stopNonPreviewLiveNotes(): void {
    voiceManager.stopAllExcept('__inst_card_preview__');
  }

  private isTouchDevice(): boolean {
    if (this.isTouchDeviceCached !== null) return this.isTouchDeviceCached;
    let touch = false;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    }
    this.isTouchDeviceCached = touch;
    return touch;
  }

  private startSchedulerLoop(tickIntervalMs: number): void {
    this.stopSchedulerLoop();
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      try {
        const code = `let t = setInterval(() => self.postMessage('t'), ${Math.max(10, Math.round(tickIntervalMs))}); self.onmessage = (e) => { if (e.data === 'stop') { clearInterval(t); } };`;
        const blob = new Blob([code], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        const worker = new Worker(url);
        worker.onmessage = () => this.tickScheduler();
        this.schedulerWorker = worker;
        this.schedulerWorkerUrl = url;
        this.activeSchedulerMode = 'worker';
        audioDiagnostics.recordSchedulerLoopStart('worker-loop');
        return;
      } catch {
        // Fallback to window timer cleanly
      }
    }
    this.activeSchedulerMode = 'interval';
    audioDiagnostics.recordSchedulerLoopStart('main-interval');
    this.schedulerTimer = window.setInterval(() => this.tickScheduler(), tickIntervalMs);
  }

  private stopSchedulerLoop(): void {
    if (this.schedulerWorker) {
      try {
        this.schedulerWorker.postMessage('stop');
        this.schedulerWorker.terminate();
      } catch {
        // ignore
      }
      this.schedulerWorker = null;
      if (this.schedulerWorkerUrl) {
        try {
          URL.revokeObjectURL(this.schedulerWorkerUrl);
        } catch {
          // ignore
        }
        this.schedulerWorkerUrl = null;
      }
      if (this.activeSchedulerMode === 'worker') {
        audioDiagnostics.recordSchedulerLoopStop('worker-loop');
      }
    }
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
      if (this.activeSchedulerMode === 'interval') {
        audioDiagnostics.recordSchedulerLoopStop('main-interval');
      }
    }
    this.activeSchedulerMode = null;
  }

  private trackScheduledHandle(handle: ScheduledAudioHandle, maxVoices: number): void {
    const now = this.ctx?.currentTime ?? 0;
    for (const existing of Array.from(this.scheduledHandles)) {
      if (existing.endTimeSec <= now) {
        this.scheduledHandles.delete(existing);
      }
    }
    while (this.scheduledHandles.size >= maxVoices) {
      const oldest = this.scheduledHandles.values().next().value as ScheduledAudioHandle | undefined;
      if (!oldest) break;
      this.scheduledHandles.delete(oldest);
      oldest.cancel(now);
    }
    this.scheduledHandles.add(handle);
    audioDiagnostics.setActiveScheduledVoices(this.scheduledHandles.size);
  }

  private cancelAllScheduledAudio(): void {
    const now = this.ctx?.currentTime ?? 0;
    this.cancelLibraryPreviews();
    this.stopActiveAudioSources();
    for (const handle of this.scheduledHandles) {
      handle.cancel(now);
    }
    this.scheduledHandles.clear();
    audioDiagnostics.setActiveScheduledVoices(0);
  }

  public async startPlayback(fromBeat?: number): Promise<void> {
    const project = this.projectGetter?.();
    if (!project) return;
    const ctx = await this.ensureContext();
    this.rebuildGraph(project);

    // Cancel any leftover scheduled voices from previous transport run before restarting
    this.cancelAllScheduledAudio();
    this.eventRegistry.advanceEpoch();

    if (this.auditionPatternId) {
      this.playheadBeat = 0;
    } else if (typeof fromBeat === 'number') {
      this.playheadBeat = Math.max(0, fromBeat);
    }
    this.isPlaying = true;
    this.loopWrapCount = 0;
    this.scheduledUntilBeat = this.playheadBeat;
    this.wrappedPreScheduledUntilBeat = null;
    this.nextScheduleTime = ctx.currentTime + 0.04;
    this.playbackAnchorCtxTime = this.nextScheduleTime;
    if (this.isRecording) {
      this.recordHadPlayback = true;
    }

    const cfg = getAdaptiveSchedulerConfig(this.isTouchDevice());
    audioDiagnostics.recordPlaybackStart(`fromBeat=${this.playheadBeat.toFixed(2)}`);
    this.startSchedulerLoop(cfg.tickIntervalMs);
    // Run first lookahead tick immediately so beat 0 schedules tightly without waiting 20ms
    this.tickScheduler();
    audioDiagnostics.setEventRegistrySize(this.eventRegistry.size);
  }

  public pausePlayback(): void {
    const wasPlaying = this.isPlaying;
    this.isPlaying = false;
    this.wrappedPreScheduledUntilBeat = null;
    this.eventRegistry.advanceEpoch();
    audioDiagnostics.setEventRegistrySize(this.eventRegistry.size);
    this.stopSchedulerLoop();
    this.cancelAllScheduledAudio();
    if (wasPlaying) {
      audioDiagnostics.recordPlaybackStop(`beat=${this.playheadBeat.toFixed(2)}`);
    }
  }

  public stopPlayback(): void {
    this.pausePlayback();
    this.playheadBeat = 0;
    this.onBeatChange?.(0);
  }

  public seekToBeat(beat: number): void {
    this.playheadBeat = Math.max(0, beat);
    this.scheduledUntilBeat = this.playheadBeat;
    this.wrappedPreScheduledUntilBeat = null;
    this.eventRegistry.advanceEpoch();
    this.cancelAllScheduledAudio();
    this.onBeatChange?.(this.playheadBeat);
  }

  private syncClipSourceDiagnostics(): void {
    const counts: Record<string, number> = {};
    this.activeAudioClipSources.forEach((entry) => {
      counts[entry.clipId] = (counts[entry.clipId] ?? 0) + 1;
    });
    audioDiagnostics.setLiveAudioClipSources(counts);
  }

  private registerAudioClipSource(params: {
    epoch: number;
    iteration: number;
    clipId: string;
    trackId: string;
    source: AudioBufferSourceNode;
    offsetSec: number;
    whenSec: number;
  }): void {
    const key = makeAudioClipInstanceKey(params.epoch, params.iteration, params.clipId);
    const existing = this.activeAudioClipSources.get(key);
    if (existing) {
      existing.stopAndDisconnect();
      this.activeAudioClipSources.delete(key);
      audioDiagnostics.recordAudioClipEvent(
        'audio-clip-blocked',
        `replaced existing clip=${params.clipId} iter=${params.iteration} epoch=${params.epoch}`
      );
    }

    const src = params.source;
    const stopAndDisconnect = () => {
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        src.disconnect();
      } catch {
        // already disconnected
      }
    };

    this.activeAudioClipSources.set(key, {
      source: src,
      clipId: params.clipId,
      trackId: params.trackId,
      iteration: params.iteration,
      epoch: params.epoch,
      stopAndDisconnect,
    });

    src.addEventListener(
      'ended',
      () => {
        const cur = this.activeAudioClipSources.get(key);
        if (cur && cur.source === src) {
          try {
            src.disconnect();
          } catch {
            // ignore
          }
          this.activeAudioClipSources.delete(key);
          this.syncClipSourceDiagnostics();
          if (audioDiagnostics.isEnabled()) {
            audioDiagnostics.recordAudioClipEvent(
              'audio-clip-end',
              `clip=${params.clipId} iter=${params.iteration} epoch=${params.epoch}`
            );
          }
        }
      },
      { once: true }
    );

    if (audioDiagnostics.isEnabled()) {
      audioDiagnostics.recordAudioClipEvent(
        'audio-clip-start',
        `clip=${params.clipId} iter=${params.iteration} epoch=${params.epoch} off=${params.offsetSec.toFixed(3)}s when=${params.whenSec.toFixed(3)}s`
      );
    }
    this.syncClipSourceDiagnostics();
  }

  private stopActiveAudioSources(): void {
    this.activeAudioClipSources.forEach((entry) => {
      entry.stopAndDisconnect();
    });
    this.activeAudioClipSources.clear();
    this.syncClipSourceDiagnostics();
  }

  private stopExpiredLoopAudioSources(currentIter: number, currentEpoch: number): void {
    let changed = false;
    for (const [key, entry] of Array.from(this.activeAudioClipSources.entries())) {
      if (entry.epoch !== currentEpoch || entry.iteration < currentIter) {
        entry.stopAndDisconnect();
        this.activeAudioClipSources.delete(key);
        changed = true;
      }
    }
    if (changed) {
      this.syncClipSourceDiagnostics();
    }
  }

  private tickScheduler(): void {
    if (!this.isPlaying || !this.ctx || !this.projectGetter) return;
    const project = this.projectGetter();
    if (
      project !== this.lastSyncedProjectRef ||
      (project.tracks.length > 0 && this.trackBusNodes.size === 0) ||
      !this.groupBuses ||
      !this.masterFxPool
    ) {
      this.rebuildGraph(project);
    } else if (project.clips.some((c) => c.type === 'automation')) {
      this.updateMixerLevels(project);
    }

    const cfg = getAdaptiveSchedulerConfig(this.isTouchDevice());
    const secPerBeat = 60 / Math.max(40, Math.min(300, project.bpm));
    const lookaheadSec = cfg.lookaheadSec;
    audioDiagnostics.recordSchedulerTick(lookaheadSec);
    audioDiagnostics.updateContextTelemetry(this.ctx);
    const now = this.ctx.currentTime;
    const auditionPattern = this.auditionPatternId
      ? project.patterns.find((p) => p.id === this.auditionPatternId)
      : undefined;
    const effLoopEnabled = auditionPattern ? true : project.loopEnabled;
    const effLoopStart = auditionPattern ? 0 : project.loopStartBeat;
    const effLoopEnd = auditionPattern
      ? Math.max(4, Math.ceil(auditionPattern.stepsCount / 4))
      : project.loopEndBeat;
    const validLoop = effLoopEnabled && effLoopEnd > effLoopStart;

    const elapsedSec = now - this.nextScheduleTime;
    if (elapsedSec > 0) {
      const advancedBeats = elapsedSec / secPerBeat;
      this.playheadBeat += advancedBeats;
      this.nextScheduleTime = now;
      if (validLoop && this.playheadBeat >= effLoopEnd) {
        this.loopWrapCount++;
        // Cleanly stop sources from prior iterations while preserving pre-scheduled wrapped slice for current loopWrapCount
        this.stopExpiredLoopAudioSources(this.loopWrapCount, this.eventRegistry.getEpoch());
        this.playheadBeat =
          effLoopStart + ((this.playheadBeat - effLoopStart) % (effLoopEnd - effLoopStart));
        this.scheduledUntilBeat =
          this.wrappedPreScheduledUntilBeat !== null && this.wrappedPreScheduledUntilBeat >= this.playheadBeat
            ? this.wrappedPreScheduledUntilBeat
            : this.playheadBeat;
        this.wrappedPreScheduledUntilBeat = null;
      }
      this.onBeatChange?.(this.playheadBeat);
    }

    const rawWindowEnd = this.playheadBeat + lookaheadSec / secPerBeat;
    const plan = computeLoopSchedulerWindows(
      this.scheduledUntilBeat,
      rawWindowEnd,
      this.playheadBeat,
      effLoopEnabled,
      effLoopStart,
      effLoopEnd,
      this.wrappedPreScheduledUntilBeat
    );
    if (plan.windows.length === 0) return;

    const epoch = this.eventRegistry.getEpoch();
    const trackById = new Map<string, Track>();
    for (let i = 0; i < project.tracks.length; i++) {
      trackById.set(project.tracks[i].id, project.tracks[i]);
    }

    const onScheduled = (handle: ScheduledAudioHandle) =>
      this.trackScheduledHandle(handle, cfg.maxScheduledVoices);

    for (const win of plan.windows) {
      const windowStartBeat = win.startBeat;
      const windowEndBeat = win.endBeat;
      const originPlayheadBeat = win.originPlayheadBeat;
      const iterNum = win.isWrappedSlice ? this.loopWrapCount + 1 : this.loopWrapCount;

      if (project.metronomeEnabled) {
        const firstBeat = Math.ceil(windowStartBeat - 0.0001);
        for (let b = firstBeat; b < windowEndBeat; b++) {
          if (b < 0) continue;
          if (!this.eventRegistry.claim(epoch, iterNum, 'click', 'metronome', 'click', String(b), b)) {
            continue;
          }
          const timing = computeScheduledEventTiming(
            now + (b - originPlayheadBeat) * secPerBeat,
            now
          );
          if (!timing.shouldSchedule) {
            audioDiagnostics.recordDroppedLateEvent();
            continue;
          }
          const when = timing.whenSec;
          audioDiagnostics.recordScheduledEvent({
            kind: 'click',
            trackId: 'metronome',
            clipId: 'click',
            itemKey: String(b),
            beat: b,
            whenSec: when,
            iteration: iterNum,
            epoch,
          });
          this.scheduleClick(when, b % (project.timeSignature[0] || 4) === 0, onScheduled);
        }
      }

      if (auditionPattern) {
        const audDrumTrack =
          project.tracks.find((tr) => tr.type === 'drum' && !tr.mute) ??
          project.tracks.find((tr) => tr.type === 'drum');
        const audDest =
          (audDrumTrack ? this.trackBusNodes.get(audDrumTrack.id)?.input : undefined) ??
          this.groupBuses?.drums.input ??
          this.masterGain;
        if (audDest) {
          const audTrackId = audDrumTrack?.id ?? 'pattern-audition';
          const audClipId = `audition-${auditionPattern.id}`;
          const startStep = Math.max(0, Math.floor(windowStartBeat * 4));
          const endStep = Math.min(effLoopEnd * 4, Math.ceil(windowEndBeat * 4));
          for (let step = startStep; step < endStep; step++) {
            const stepBeat = step * 0.25;
            if (stepBeat < windowStartBeat || stepBeat >= windowEndBeat) continue;
            const patternStep = step % auditionPattern.stepsCount;
            const swingOffsetSec =
              step % 2 === 1 && project.swing > 0 ? (secPerBeat / 4) * project.swing * 0.66 : 0;
            const timing = computeScheduledEventTiming(
              now + (stepBeat - originPlayheadBeat) * secPerBeat + swingOffsetSec,
              now
            );
            if (!timing.shouldSchedule) {
              audioDiagnostics.recordDroppedLateEvent();
              continue;
            }
            const when = timing.whenSec;
            for (const lane of auditionPattern.lanes) {
              if (lane.mute) continue;
              const cell = lane.steps[patternStep];
              if (!cell || !cell.active) continue;
              const prob = cell.probability ?? 100;
              if (prob < 100 && Math.random() * 100 > prob) continue;
              const buf = lane.customAudioId ? this.audioBuffers.get(lane.customAudioId) : undefined;
              const laneVoice = (auditionPattern.kitVoiceVersion ?? 1) >= 2 ? lane.voice : undefined;
              const roll = Math.max(1, Math.min(4, cell.rollCount ?? 1));
              const subStepDur = secPerBeat / 4 / roll;
              if (cell.flam) {
                const fKey = `${lane.id}:step${step}:flam`;
                if (this.eventRegistry.claim(epoch, iterNum, 'drum', audTrackId, audClipId, fKey, stepBeat)) {
                  audioDiagnostics.recordScheduledEvent({
                    kind: 'drum',
                    trackId: audTrackId,
                    clipId: audClipId,
                    itemKey: fKey,
                    beat: stepBeat,
                    whenSec: when + 0.016,
                    iteration: iterNum,
                    epoch,
                  });
                  triggerDrumHit(
                    this.ctx,
                    audDest,
                    lane.sampleType,
                    cell.velocity * lane.volume * 0.62,
                    lane.pitch + cell.pitchOffset,
                    lane.pan + cell.panOffset,
                    when + 0.016,
                    buf,
                    onScheduled,
                    laneVoice
                  );
                }
              }
              for (let r = 0; r < roll; r++) {
                const rKey = `${lane.id}:step${step}:r${r}`;
                if (!this.eventRegistry.claim(epoch, iterNum, 'drum', audTrackId, audClipId, rKey, stepBeat)) {
                  continue;
                }
                const ramp = roll > 1 ? 0.78 + 0.22 * (r / (roll - 1)) : 1;
                audioDiagnostics.recordScheduledEvent({
                  kind: 'drum',
                  trackId: audTrackId,
                  clipId: audClipId,
                  itemKey: rKey,
                  beat: stepBeat,
                  whenSec: when + r * subStepDur,
                  iteration: iterNum,
                  epoch,
                });
                triggerDrumHit(
                  this.ctx,
                  audDest,
                  lane.sampleType,
                  cell.velocity * lane.volume * ramp,
                  lane.pitch + cell.pitchOffset,
                  lane.pan + cell.panOffset,
                  when + r * subStepDur,
                  buf,
                  onScheduled,
                  laneVoice
                );
                for (const iv of cell.chord ?? []) {
                  triggerDrumHit(
                    this.ctx,
                    audDest,
                    lane.sampleType,
                    cell.velocity * lane.volume * ramp,
                    lane.pitch + cell.pitchOffset + iv,
                    lane.pan + cell.panOffset,
                    when + r * subStepDur,
                    buf,
                    onScheduled,
                    laneVoice
                  );
                }
              }
            }
          }
        }
        continue;
      }

      for (const clip of project.clips) {
        const track = trackById.get(clip.trackId);
        if (!track) continue;
        const dest = this.trackBusNodes.get(track.id)?.input;
        if (!dest) continue;

        if (clip.type === 'midi' && clip.notes) {
          for (const note of clip.notes) {
            const absBeat = clip.startBeat + note.startBeat;
            if (
              absBeat >= windowStartBeat &&
              absBeat < windowEndBeat &&
              absBeat < clip.startBeat + clip.durationBeats
            ) {
              const itemKey = `${note.id}:${note.pitch}`;
              if (!this.eventRegistry.claim(epoch, iterNum, 'midi', track.id, clip.id, itemKey, absBeat)) {
                continue;
              }
              const timing = computeScheduledEventTiming(
                now + (absBeat - originPlayheadBeat) * secPerBeat,
                now
              );
              if (!timing.shouldSchedule) {
                audioDiagnostics.recordDroppedLateEvent();
                continue;
              }
              const when = timing.whenSec;
              const maxDurBeats = validLoop ? Math.max(0.05, project.loopEndBeat - absBeat) : note.durationBeats;
              const noteDurSec = Math.min(note.durationBeats, maxDurBeats) * secPerBeat;
              const params = resolveEffectiveSynthParams(project, track);
              audioDiagnostics.recordScheduledEvent({
                kind: 'midi',
                trackId: track.id,
                clipId: clip.id,
                itemKey,
                beat: absBeat,
                whenSec: when,
                iteration: iterNum,
                epoch,
              });
              triggerInstrumentNote(
                this.ctx,
                dest,
                track.instrument,
                note.pitch + (note.cents ?? 0) / 100,
                note.velocity,
                when,
                noteDurSec,
                params,
                this.instReverbInput ?? undefined,
                onScheduled
              );
            }
          }
        } else if (clip.type === 'pattern' && clip.patternId) {
          const pattern = project.patterns.find((p) => p.id === clip.patternId);
          if (!pattern) continue;
          const startStep = Math.max(0, Math.floor((windowStartBeat - clip.startBeat) * 4));
          const endStep = Math.min(
            Math.floor(clip.durationBeats * 4),
            Math.ceil((windowEndBeat - clip.startBeat) * 4)
          );
          for (let step = startStep; step < endStep; step++) {
            const stepBeat = clip.startBeat + step * 0.25;
            if (stepBeat < windowStartBeat || stepBeat >= windowEndBeat) continue;
            const patternStep = step % pattern.stepsCount;
            const swingOffsetSec =
              step % 2 === 1 && project.swing > 0 ? (secPerBeat / 4) * project.swing * 0.66 : 0;
            const timing = computeScheduledEventTiming(
              now + (stepBeat - originPlayheadBeat) * secPerBeat + swingOffsetSec,
              now
            );
            if (!timing.shouldSchedule) {
              audioDiagnostics.recordDroppedLateEvent();
              continue;
            }
            const when = timing.whenSec;

            for (const lane of pattern.lanes) {
              if (lane.mute) continue;
              const cell = lane.steps[patternStep];
              if (!cell || !cell.active) continue;
              const prob = cell.probability ?? 100;
              if (prob < 100 && Math.random() * 100 > prob) continue;
              const buf = lane.customAudioId ? this.audioBuffers.get(lane.customAudioId) : undefined;
              const laneVoice = (pattern.kitVoiceVersion ?? 1) >= 2 ? lane.voice : undefined;
              const roll = Math.max(1, Math.min(4, cell.rollCount ?? 1));
              const subStepDur = secPerBeat / 4 / roll;

              if (cell.flam) {
                const fKey = `${lane.id}:step${step}:flam`;
                if (this.eventRegistry.claim(epoch, iterNum, 'drum', track.id, clip.id, fKey, stepBeat)) {
                  audioDiagnostics.recordScheduledEvent({
                    kind: 'drum',
                    trackId: track.id,
                    clipId: clip.id,
                    itemKey: fKey,
                    beat: stepBeat,
                    whenSec: when + 0.016,
                    iteration: iterNum,
                    epoch,
                  });
                  triggerDrumHit(
                    this.ctx,
                    dest,
                    lane.sampleType,
                    cell.velocity * lane.volume * 0.62,
                    lane.pitch + cell.pitchOffset,
                    lane.pan + cell.panOffset,
                    when + 0.016,
                    buf,
                    onScheduled,
                    laneVoice
                  );
                }
              }

              for (let r = 0; r < roll; r++) {
                const rKey = `${lane.id}:step${step}:r${r}`;
                if (!this.eventRegistry.claim(epoch, iterNum, 'drum', track.id, clip.id, rKey, stepBeat)) {
                  continue;
                }
                const ramp = roll > 1 ? 0.78 + 0.22 * (r / (roll - 1)) : 1;
                audioDiagnostics.recordScheduledEvent({
                  kind: 'drum',
                  trackId: track.id,
                  clipId: clip.id,
                  itemKey: rKey,
                  beat: stepBeat,
                  whenSec: when + r * subStepDur,
                  iteration: iterNum,
                  epoch,
                });
                triggerDrumHit(
                  this.ctx,
                  dest,
                  lane.sampleType,
                  cell.velocity * lane.volume * ramp,
                  lane.pitch + cell.pitchOffset,
                  lane.pan + cell.panOffset,
                  when + r * subStepDur,
                  buf,
                  onScheduled,
                  laneVoice
                );
                for (const iv of cell.chord ?? []) {
                  triggerDrumHit(
                    this.ctx,
                    dest,
                    lane.sampleType,
                    cell.velocity * lane.volume * ramp,
                    lane.pitch + cell.pitchOffset + iv,
                    lane.pan + cell.panOffset,
                    when + r * subStepDur,
                    buf,
                    onScheduled,
                    laneVoice
                  );
                }
              }
            }
          }
        } else if (clip.type === 'audio' && clip.audioAssetId) {
          const buf = this.audioBuffers.get(clip.audioAssetId);
          if (buf) {
            const instanceKey = makeAudioClipInstanceKey(epoch, iterNum, clip.id);
            const decision = computeAudioClipScheduleDecision({
              clipStartBeat: clip.startBeat,
              clipDurationBeats: clip.durationBeats,
              baseOffsetSec: Math.max(0, clip.audioStartOffsetSec ?? 0),
              // expressed in timeline seconds, so a faster clip runs out sooner
              bufferDurationSec:
                Math.max(0, clip.audioStartOffsetSec ?? 0) +
                Math.max(0, buf.duration - Math.max(0, clip.audioStartOffsetSec ?? 0)) / clipSpeed(clip),
              windowStartBeat,
              windowEndBeat,
              originPlayheadBeat,
              secPerBeat,
              nowSec: now,
              loopEnabled: validLoop,
              loopEndBeat: project.loopEndBeat,
              alreadyActiveForInstance: this.activeAudioClipSources.has(instanceKey),
              tryClaimInstance: () =>
                this.eventRegistry.claim(
                  epoch,
                  iterNum,
                  'audio',
                  track.id,
                  clip.id,
                  'clip-instance',
                  0
                ),
            });

            if (decision.shouldStart) {
              audioDiagnostics.recordScheduledEvent({
                kind: 'audio',
                trackId: track.id,
                clipId: clip.id,
                itemKey: 'clip-instance',
                beat: decision.reason === 'head' ? clip.startBeat : originPlayheadBeat,
                whenSec: decision.whenSec,
                iteration: iterNum,
                epoch,
              });
              const src = this.ctx.createBufferSource();
              audioDiagnostics.trackAudioSource(src, 'buffer');
              src.buffer = buf;
              const baseOffset = Math.max(0, clip.audioStartOffsetSec ?? 0);
              const speed = clipSpeed(clip);
              const elapsed = Math.max(0, decision.offsetSec - baseOffset);
              const bufferOffset = baseOffset + elapsed * speed;
              connectClipSound(
                this.ctx,
                src,
                dest,
                clip,
                decision.whenSec,
                elapsed,
                Math.min(clip.durationBeats * secPerBeat, (buf.duration - baseOffset) / speed)
              );
              this.registerAudioClipSource({
                epoch,
                iteration: iterNum,
                clipId: clip.id,
                trackId: track.id,
                source: src,
                offsetSec: decision.offsetSec,
                whenSec: decision.whenSec,
              });
              src.start(decision.whenSec, bufferOffset, decision.durationSec * speed);
            } else if (decision.reason === 'overdue-empty' && decision.lateSec > 0.045) {
              audioDiagnostics.recordDroppedLateEvent();
            }
          }
        }
      }
    }

    this.scheduledUntilBeat = plan.nextScheduledUntilBeat;
    if (plan.wrappedPreScheduledUntilBeat !== null) {
      this.wrappedPreScheduledUntilBeat = Math.max(
        this.wrappedPreScheduledUntilBeat ?? 0,
        plan.wrappedPreScheduledUntilBeat
      );
    }
    audioDiagnostics.setEventRegistrySize(this.eventRegistry.size);
  }

  private scheduleClick(
    when: number,
    accent: boolean,
    onHandle?: (handle: ScheduledAudioHandle) => void
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    audioDiagnostics.trackAudioSource(osc, 'osc');
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, when);
    g.gain.setValueAtTime(accent ? 0.22 : 0.14, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.045);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(when);
    osc.stop(when + 0.05);
    if (onHandle) {
      let stopped = false;
      onHandle({
        startTimeSec: when,
        endTimeSec: when + 0.055,
        cancel: (nowSec: number) => {
          if (stopped) return;
          stopped = true;
          try {
            g.gain.cancelScheduledValues(nowSec);
            g.gain.setValueAtTime(0, nowSec);
            osc.stop(nowSec);
            osc.disconnect();
            g.disconnect();
          } catch {
            // ignore
          }
        },
      });
    }
  }

  private readAnalyserPeak(an: AnalyserNode | null): number {
    if (!an) return 0;
    const len = an.fftSize;
    if (this.tmpPeakBuf.length < len) {
      this.tmpPeakBuf = new Float32Array(len);
    }
    const data = this.tmpPeakBuf.length === len ? this.tmpPeakBuf : this.tmpPeakBuf.subarray(0, len);
    an.getFloatTimeDomainData(data);
    let peak = 0;
    for (let i = 0; i < len; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
    return Math.min(2.5, peak);
  }

  private readScopePair(anL: AnalyserNode, anR: AnalyserNode, count = 96): StereoScopeData {
    const len = Math.max(anL.fftSize, anR.fftSize);
    if (this.tmpScopeBufL.length < len) this.tmpScopeBufL = new Float32Array(len);
    if (this.tmpScopeBufR.length < len) this.tmpScopeBufR = new Float32Array(len);
    const bufL = this.tmpScopeBufL.subarray(0, anL.fftSize);
    const bufR = this.tmpScopeBufR.subarray(0, anR.fftSize);
    anL.getFloatTimeDomainData(bufL);
    anR.getFloatTimeDomainData(bufR);
    const step = Math.max(1, Math.floor(bufL.length / count));
    const l: number[] = [];
    const r: number[] = [];
    for (let i = 0; i < bufL.length && l.length < count; i += step) {
      l.push(bufL[i]);
      r.push(bufR[i] ?? bufL[i]);
    }
    return {
      l,
      r,
      correlation: computeStereoCorrelation(bufL, bufR),
    };
  }

  public getMasterPeakLevel(): number {
    if (!this.analyserL || !this.analyserR) return 0;
    const pL = this.readAnalyserPeak(this.analyserL);
    const pR = this.readAnalyserPeak(this.analyserR);
    return Math.min(2.5, Math.max(pL, pR));
  }

  public getMeterSnapshot(options?: MeterSnapshotOptions): MeterSnapshot {
    const mode: MeterSnapshotDetailMode = options?.mode ?? 'full';
    const empty = EMPTY_SPECTRUM_64;
    const emptyScope = EMPTY_STEREO_SCOPE;
    const emptyBusPeaks: Record<BusId, number> = {
      drums: 0,
      vocals: 0,
      guitars: 0,
      fx: 0,
      music: 0,
    };
    const emptyBusSpectra: Record<BusId, Uint8Array> = {
      drums: empty,
      vocals: empty,
      guitars: empty,
      fx: empty,
      music: empty,
    };
    if (!this.analyser || !this.analyserL || !this.analyserR) {
      return {
        ...EMPTY_METER_SNAPSHOT,
        limiterEngineMode: this.limiterModeRef.mode,
        recordingWavePeaks: this.isRecording ? [...this.liveRecordingPeaks] : [],
      };
    }

    if (mode === 'peak') {
      const peakL = this.readAnalyserPeak(this.analyserL);
      const peakR = this.readAnalyserPeak(this.analyserR);
      return {
        ...EMPTY_METER_SNAPSHOT,
        peakL,
        peakR,
        clipping: peakL >= MIXER_CLIP_THRESHOLD || peakR >= MIXER_CLIP_THRESHOLD,
        limiterEngineMode: this.limiterModeRef.mode,
      };
    }

    if (mode === 'vocals') {
      const micLevel = this.readAnalyserPeak(this.micAnalyser);
      const peakL = this.readAnalyserPeak(this.analyserL);
      const peakR = this.readAnalyserPeak(this.analyserR);
      return {
        ...EMPTY_METER_SNAPSHOT,
        peakL,
        peakR,
        micLevel,
        clipping: peakL >= MIXER_CLIP_THRESHOLD || peakR >= MIXER_CLIP_THRESHOLD,
        limiterEngineMode: this.limiterModeRef.mode,
        recordingWavePeaks: this.isRecording ? [...this.liveRecordingPeaks] : [],
      };
    }

    const masterBins = this.analyser.frequencyBinCount;
    if (!this.cachedMasterSpectrum || this.cachedMasterSpectrum.length !== masterBins) {
      this.cachedMasterSpectrum = new Uint8Array(new ArrayBuffer(masterBins));
    }
    const spectrum = this.cachedMasterSpectrum;
    this.analyser.getByteFrequencyData(spectrum);

    if (this.masterTimeBufL.length < this.analyserL.fftSize) {
      this.masterTimeBufL = new Float32Array(this.analyserL.fftSize);
    }
    if (this.masterTimeBufR.length < this.analyserR.fftSize) {
      this.masterTimeBufR = new Float32Array(this.analyserR.fftSize);
    }
    const timeL = this.masterTimeBufL.subarray(0, this.analyserL.fftSize);
    const timeR = this.masterTimeBufR.subarray(0, this.analyserR.fftSize);
    this.analyserL.getFloatTimeDomainData(timeL);
    this.analyserR.getFloatTimeDomainData(timeR);

    let peakL = 0;
    let peakR = 0;
    let sumSq = 0;
    for (let i = 0; i < timeL.length; i++) {
      const al = Math.abs(timeL[i]);
      const ar = Math.abs(timeR[i]);
      if (al > peakL) peakL = al;
      if (ar > peakR) peakR = ar;
      sumSq += (timeL[i] * timeL[i] + timeR[i] * timeR[i]) * 0.5;
    }
    const rms = Math.sqrt(sumSq / timeL.length);
    const rmsDb = rms > 0.00001 ? Math.max(-60, 20 * Math.log10(rms)) : -60;
    const lufs = Math.max(-60, rmsDb - 0.7);

    const includeTracks = mode === 'mixer' || mode === 'full';
    const includeTrackScopesAndHistories = mode === 'full';
    const includeMasterScope = mode === 'mixer' || mode === 'full';
    const includeFxGainReduction = mode === 'master' || mode === 'full';

    const micLevel = includeTrackScopesAndHistories ? this.readAnalyserPeak(this.micAnalyser) : 0;
    const masterInputPeak = includeTrackScopesAndHistories
      ? this.readAnalyserPeak(this.preMasterAnalyser)
      : 0;

    const trackPeaks: Record<string, number> = {};
    const trackInputPeaks: Record<string, number> = {};
    const trackSpectra: Record<string, Uint8Array> = {};
    const trackStereoScope: Record<string, StereoScopeData> = {};
    if (includeTracks) {
      this.trackBusNodes.forEach((slot, trackId) => {
        trackPeaks[trackId] = this.readAnalyserPeak(slot.analyser);
        const bins = slot.analyser.frequencyBinCount;
        let spec = this.cachedTrackSpectra.get(trackId);
        if (!spec || spec.length !== bins) {
          spec = new Uint8Array(new ArrayBuffer(bins));
          this.cachedTrackSpectra.set(trackId, spec);
        }
        slot.analyser.getByteFrequencyData(spec);
        trackSpectra[trackId] = spec;
        if (includeTrackScopesAndHistories) {
          trackInputPeaks[trackId] = this.readAnalyserPeak(slot.inputAnalyser);
          trackStereoScope[trackId] = this.readScopePair(slot.analyserL, slot.analyserR, 84);
        }
      });
    }

    const masterStereoScope = includeMasterScope
      ? this.readScopePair(this.analyserL, this.analyserR, 96)
      : emptyScope;

    const fxGainReduction: Record<string, number> = {};
    const fxReductionHistory: Record<string, number[]> = {};
    if (includeFxGainReduction) {
      this.reductionReaders.forEach((fn, fxId) => {
        const val = fn();
        fxGainReduction[fxId] = val;
        if (includeTrackScopesAndHistories) {
          const arr = this.fxReductionHist.get(fxId) ?? [];
          arr.push(val);
          if (arr.length > 72) arr.shift();
          this.fxReductionHist.set(fxId, arr);
          fxReductionHistory[fxId] = [...arr];
        }
      });
    }

    const fxLevels: Record<string, { inDb: number; outDb: number }> = {};
    const limiterHistory: Record<string, LimiterTelemetrySample[]> = {};
    if (includeTrackScopesAndHistories) {
      this.levelReaders.forEach((fn, fxId) => {
        const lv = fn();
        fxLevels[fxId] = lv;
        const grDb = fxGainReduction[fxId] ?? 0;
        const hist = this.limiterHist.get(fxId) ?? [];
        hist.push({ inDb: lv.inDb, outDb: lv.outDb, grDb });
        if (hist.length > 72) hist.shift();
        this.limiterHist.set(fxId, hist);
        limiterHistory[fxId] = [...hist];
      });
    }

    const busPeaks: Record<BusId, number> = { ...emptyBusPeaks };
    const busSpectra: Record<BusId, Uint8Array> = { ...emptyBusSpectra };
    if (includeTracks && this.groupBuses) {
      for (const bid of MIXER_BUS_ORDER) {
        const b = this.groupBuses[bid];
        busPeaks[bid] = this.readAnalyserPeak(b.analyser);
        if (includeTrackScopesAndHistories) {
          const bins = b.analyser.frequencyBinCount;
          let sp = this.cachedBusSpectra.get(bid);
          if (!sp || sp.length !== bins) {
            sp = new Uint8Array(new ArrayBuffer(bins));
            this.cachedBusSpectra.set(bid, sp);
          }
          b.analyser.getByteFrequencyData(sp);
          busSpectra[bid] = sp;
        }
      }
    }

    const sendPeaks = includeTracks
      ? {
          reverb: this.readAnalyserPeak(this.sendReverbAnalyser),
          delay: this.readAnalyserPeak(this.sendDelayAnalyser),
        }
      : { reverb: 0, delay: 0 };

    return {
      peakL: Math.min(2.5, peakL),
      peakR: Math.min(2.5, peakR),
      rmsDb,
      lufs,
      clipping: peakL >= MIXER_CLIP_THRESHOLD || peakR >= MIXER_CLIP_THRESHOLD,
      spectrum,
      micLevel,
      trackPeaks,
      trackSpectra,
      trackInputPeaks,
      masterInputPeak,
      fxGainReduction,
      fxReductionHistory,
      fxLevels,
      limiterHistory,
      limiterEngineMode: this.limiterModeRef.mode,
      trackStereoScope,
      masterStereoScope,
      recordingWavePeaks: this.isRecording ? [...this.liveRecordingPeaks] : [],
      busPeaks,
      busSpectra,
      sendPeaks,
    };
  }

  public async playAssetThroughMaster(asset: AudioAssetRecord, gainValue = 1): Promise<void> {
    if (!this.audioBuffers.has(asset.id)) {
      await this.loadAudioAsset(asset);
    }
    const ctx = await this.ensureContext();
    const project = this.projectGetter?.();
    if (project) this.rebuildGraph(project);
    let buf = this.audioBuffers.get(asset.id);
    if (!buf) {
      if (!asset.channels || asset.channels.length === 0 || !asset.channels[0]?.length) {
        return;
      }
      buf = ctx.createBuffer(
        Math.max(1, asset.channels.length),
        asset.channels[0].length,
        asset.sampleRate
      );
      asset.channels.forEach((ch, idx) => {
        const copy = new Float32Array(ch.length);
        copy.set(ch);
        buf!.copyToChannel(copy, idx);
      });
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = Math.max(0, Math.min(2, gainValue));
    src.connect(g);
    g.connect(this.masterGain ?? ctx.destination);
    src.addEventListener(
      'ended',
      () => {
        try {
          src.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      },
      { once: true }
    );
    src.start(0);
  }

  public getVoiceProcessing(): boolean {
    return this.micVoiceProcessing;
  }

  public setVoiceProcessing(enabled: boolean): boolean {
    this.micVoiceProcessing = saveVoiceProcessingPref(enabled);
    return this.micVoiceProcessing;
  }

  public getManualLatencyOffsetMs(): number {
    return this.manualLatencyOffsetMs;
  }

  public setManualLatencyOffsetMs(ms: number): number {
    this.manualLatencyOffsetMs = saveManualLatencyOffsetMs(ms);
    return this.manualLatencyOffsetMs;
  }

  public getMicAppliedSettings(): RecordingDiagnosticInfo['appliedSettings'] {
    const micTrack = this.micStream?.getAudioTracks?.()[0];
    if (!micTrack) return audioDiagnostics.getSnapshot().recording.appliedSettings;
    const settings = micTrack.getSettings?.() ?? null;
    if (!settings) return null;
    return {
      sampleRate: settings.sampleRate,
      channelCount: settings.channelCount,
      echoCancellation: settings.echoCancellation,
      noiseSuppression: settings.noiseSuppression,
      autoGainControl: settings.autoGainControl,
      latency: (settings as MediaTrackSettings & { latency?: number }).latency,
      deviceLabel: micTrack.label || undefined,
    };
  }

  private captureCurrentMicSettings(): RecordingDiagnosticInfo['appliedSettings'] {
    const applied = this.getMicAppliedSettings();
    audioDiagnostics.updateRecordingMetrics({ appliedSettings: applied });
    return applied;
  }

  public async initMicrophone(
    inputGain = 1.0,
    directMonitor = false,
    monitorFxTrackId: string | null = null,
    deviceId?: string,
    voiceProcessingOverride?: boolean
  ): Promise<{ ok: boolean; error?: string; appliedSettings?: RecordingDiagnosticInfo['appliedSettings'] }> {
    try {
      const ctx = await this.ensureContext();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return { ok: false, error: 'Microphone API unavailable in this browser context.' };
      }
      const normalizedDevice = deviceId || 'default';
      const targetVp =
        voiceProcessingOverride !== undefined ? Boolean(voiceProcessingOverride) : this.micVoiceProcessing;
      if (voiceProcessingOverride !== undefined) {
        this.micVoiceProcessing = saveVoiceProcessingPref(targetVp);
      }

      const existingTrackEnded =
        this.micStream &&
        this.micStream.getAudioTracks().every((tr) => tr.readyState === 'ended');

      if (
        this.micStream &&
        (existingTrackEnded ||
          (this.activeMicDeviceId && this.activeMicDeviceId !== normalizedDevice) ||
          (this.activeMicVoiceProcessing !== null && this.activeMicVoiceProcessing !== targetVp))
      ) {
        try {
          this.micSource?.disconnect();
          this.micGainNode?.disconnect();
          this.micMonitorNode?.disconnect();
          this.micAnalyser?.disconnect();
          this.micStream.getTracks().forEach((tr) => tr.stop());
        } catch {
          // ignore cleanup errors
        }
        this.micSource = null;
        this.micGainNode = null;
        this.micMonitorNode = null;
        this.micAnalyser = null;
        this.micStream = null;
      }

      if (!this.micStream) {
        if (normalizedDevice !== 'default') {
          try {
            this.micStream = await navigator.mediaDevices.getUserMedia({
              audio: buildMicrophoneConstraints({
                voiceProcessing: targetVp,
                deviceId: normalizedDevice,
                exactDevice: true,
              }),
            });
          } catch {
            this.micStream = await navigator.mediaDevices.getUserMedia({
              audio: buildMicrophoneConstraints({
                voiceProcessing: targetVp,
                deviceId: normalizedDevice,
                exactDevice: false,
              }),
            });
          }
        } else {
          this.micStream = await navigator.mediaDevices.getUserMedia({
            audio: buildMicrophoneConstraints({ voiceProcessing: targetVp }),
          });
        }
        this.activeMicDeviceId = normalizedDevice;
        this.activeMicVoiceProcessing = targetVp;
      }

      if (!this.micSource) {
        this.micSource = ctx.createMediaStreamSource(this.micStream);
        this.micGainNode = ctx.createGain();
        this.micMonitorNode = ctx.createGain();
        this.micAnalyser = ctx.createAnalyser();
        this.micAnalyser.fftSize = 256;

        this.micSource.connect(this.micGainNode);
        this.micGainNode.connect(this.micAnalyser);
        this.micGainNode.connect(this.micMonitorNode);
      }
      this.updateMicSettings(inputGain, directMonitor, monitorFxTrackId);
      const appliedSettings = this.captureCurrentMicSettings();
      return { ok: true, appliedSettings };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Microphone permission denied' };
    }
  }

  public updateMicSettings(inputGain: number, directMonitor: boolean, monitorFxTrackId?: string | null): void {
    if (this.micGainNode) this.micGainNode.gain.value = inputGain;
    if (monitorFxTrackId !== undefined) this.monitorFxTrackId = monitorFxTrackId;
    if (this.micMonitorNode && this.masterGain) {
      try {
        this.micMonitorNode.disconnect();
      } catch {
        // ignore
      }
      const fxSlot = this.monitorFxTrackId ? this.trackBusNodes.get(this.monitorFxTrackId) : undefined;
      this.micMonitorNode.connect(fxSlot ? fxSlot.input : this.masterGain);
      this.micMonitorNode.gain.value = directMonitor ? 0.85 : 0;
    }
  }

  private detachRecordingNodes(): void {
    if (this.recordingStateChangeHandler && this.ctx) {
      try {
        this.ctx.removeEventListener('statechange', this.recordingStateChangeHandler);
      } catch {
        // ignore
      }
      this.recordingStateChangeHandler = null;
    }
    if (this.recorderWorkletNode) {
      try {
        this.recorderWorkletNode.port.postMessage('dispose');
        this.recorderWorkletNode.port.onmessage = null;
        this.micGainNode?.disconnect(this.recorderWorkletNode);
        this.recorderWorkletNode.disconnect();
      } catch {
        // ignore
      }
      this.recorderWorkletNode = null;
    }
    if (this.recorderNode) {
      try {
        this.recorderNode.onaudioprocess = null;
        this.micGainNode?.disconnect(this.recorderNode);
        this.recorderNode.disconnect();
      } catch {
        // ignore
      }
      this.recorderNode = null;
    }
    if (this.recorderSilenceGain) {
      try {
        this.recorderSilenceGain.disconnect();
      } catch {
        // ignore
      }
      this.recorderSilenceGain = null;
    }
  }

  public async startRecording(
    inputGain: number,
    directMonitor: boolean,
    startBeat: number,
    monitorFxTrackId: string | null = null,
    deviceId?: string
  ): Promise<{ ok: boolean; error?: string }> {
    const res = await this.initMicrophone(inputGain, directMonitor, monitorFxTrackId, deviceId);
    if (!res.ok || !this.ctx || !this.micGainNode) return res;

    this.detachRecordingNodes();
    this.recordedChunksL = [];
    this.recordedChunksR = [];
    this.liveRecordingPeaks = [];
    this.recordStartBeat = startBeat;
    this.recordingWhilePlaying = this.isPlaying;
    this.recordHadPlayback = this.isPlaying;
    this.recordCalledCtxTime = this.ctx.currentTime;
    this.recordFirstSampleCtxTime = null;
    if (!this.isPlaying) {
      this.playbackAnchorCtxTime = null;
    }
    this.isRecording = true;

    const applied = this.captureCurrentMicSettings();
    let recChunkCount = 0;
    let droppedChunks = 0;
    let contextSuspends = 0;

    const handleStateChange = () => {
      if (!this.isRecording || !this.ctx) return;
      if (this.ctx.state === 'suspended') {
        contextSuspends++;
        audioDiagnostics.updateRecordingMetrics({
          contextSuspends,
          lastWarning: 'AudioContext suspended during recording',
        });
        void this.ctx.resume().catch(() => undefined);
      }
    };
    this.recordingStateChangeHandler = handleStateChange;
    this.ctx.addEventListener('statechange', handleStateChange);

    const workletReady = await registerCarrascoWorklets(this.ctx);
    let usedWorklet = false;

    if (workletReady && typeof AudioWorkletNode !== 'undefined') {
      try {
        const worklet = new AudioWorkletNode(this.ctx, MIC_CAPTURE_WORKLET_NAME, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 2,
          channelCountMode: 'max',
        });
        const silence = this.ctx.createGain();
        silence.gain.value = 0;

        let expectedSeq = 0;
        let lastFrame = -1;
        let peakAcc = 0;
        let peakBlocks = 0;

        worklet.port.onmessage = (ev) => {
          if (!this.isRecording) return;
          const msg = ev.data as {
            kind?: string;
            seq?: number;
            frame?: number;
            ctxTime?: number;
            peak?: number;
            ch0?: Float32Array;
            ch1?: Float32Array | null;
          };
          if (!msg || msg.kind !== 'chunk' || !msg.ch0) return;

          if (this.recordFirstSampleCtxTime === null && typeof msg.ctxTime === 'number') {
            this.recordFirstSampleCtxTime = msg.ctxTime;
          }

          if (typeof msg.seq === 'number' && msg.seq !== expectedSeq) {
            droppedChunks += Math.max(1, msg.seq - expectedSeq);
            expectedSeq = msg.seq + 1;
            audioDiagnostics.updateRecordingMetrics({
              droppedChunks,
              lastWarning: `Dropped ${droppedChunks} audio capture block(s)`,
            });
          } else {
            expectedSeq++;
          }

          if (lastFrame >= 0 && typeof msg.frame === 'number') {
            const delta = msg.frame - lastFrame;
            if (delta > msg.ch0.length * 4) {
              droppedChunks++;
              audioDiagnostics.updateRecordingMetrics({
                droppedChunks,
                lastWarning: `Capture frame gap detected (${delta} samples)`,
              });
            }
          }
          if (typeof msg.frame === 'number') {
            lastFrame = msg.frame;
          }

          recChunkCount++;
          if (recChunkCount % 8 === 1) {
            audioDiagnostics.updateRecordingMetrics({ chunksCaptured: recChunkCount });
          }

          const chL = msg.ch0;
          const chR = msg.ch1 ?? chL;
          this.recordedChunksL.push(chL);
          this.recordedChunksR.push(chR);

          peakAcc = Math.max(peakAcc, msg.peak ?? 0);
          peakBlocks++;
          if (peakBlocks >= 16) {
            this.liveRecordingPeaks.push(Math.min(1, peakAcc * 1.4));
            if (this.liveRecordingPeaks.length > 240) {
              this.liveRecordingPeaks.shift();
            }
            peakAcc = 0;
            peakBlocks = 0;
          }
        };

        this.micGainNode.connect(worklet);
        worklet.connect(silence);
        silence.connect(this.ctx.destination);
        worklet.port.postMessage('start');

        this.recorderWorkletNode = worklet;
        this.recorderSilenceGain = silence;
        usedWorklet = true;
      } catch {
        usedWorklet = false;
      }
    }

    audioDiagnostics.updateRecordingMetrics({
      chunksCaptured: 0,
      droppedChunks: 0,
      contextSuspends: 0,
      latencyCompMs: 0,
      captureMethod: usedWorklet ? 'audioworklet' : 'scriptprocessor',
      appliedSettings: applied,
      lastWarning: null,
    });

    if (!usedWorklet) {
      const proc = this.ctx.createScriptProcessor(2048, 2, 2);
      const silence = this.ctx.createGain();
      silence.gain.value = 0;
      proc.onaudioprocess = (ev) => {
        if (!this.isRecording) return;
        if (this.recordFirstSampleCtxTime === null) {
          this.recordFirstSampleCtxTime = this.ctx?.currentTime ?? this.recordCalledCtxTime;
        }
        recChunkCount++;
        audioDiagnostics.updateRecordingMetrics({ chunksCaptured: recChunkCount });
        const inL = ev.inputBuffer.getChannelData(0);
        const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
        this.recordedChunksL.push(new Float32Array(inL));
        this.recordedChunksR.push(new Float32Array(inR));

        let pk = 0;
        for (let i = 0; i < inL.length; i++) {
          const a = Math.abs(inL[i]);
          if (a > pk) pk = a;
        }
        this.liveRecordingPeaks.push(Math.min(1, pk * 1.4));
        if (this.liveRecordingPeaks.length > 240) {
          this.liveRecordingPeaks.shift();
        }
      };
      this.micGainNode.connect(proc);
      proc.connect(silence);
      silence.connect(this.ctx.destination);
      this.recorderNode = proc;
      this.recorderSilenceGain = silence;
    }

    return { ok: true };
  }

  public stopRecording(takeName: string): AudioAssetRecord | null {
    this.isRecording = false;
    this.liveRecordingPeaks = [];
    const usedWorklet = Boolean(this.recorderWorkletNode);
    this.detachRecordingNodes();

    const sampleRate = this.ctx?.sampleRate ?? 48000;
    const totalLen = this.recordedChunksL.reduce((acc, c) => acc + c.length, 0);
    if (totalLen === 0) return null;

    const rawL = new Float32Array(totalLen);
    const rawR = new Float32Array(totalLen);
    let pos = 0;
    for (let i = 0; i < this.recordedChunksL.length; i++) {
      rawL.set(this.recordedChunksL[i], pos);
      rawR.set(this.recordedChunksR[i], pos);
      pos += this.recordedChunksL[i].length;
    }
    this.recordedChunksL = [];
    this.recordedChunksR = [];

    const applied = this.getMicAppliedSettings();
    const firstCtx = this.recordFirstSampleCtxTime ?? this.recordCalledCtxTime;
    const prePlayLeadSec =
      this.recordHadPlayback && !this.recordingWhilePlaying && this.playbackAnchorCtxTime !== null
        ? Math.max(0, this.playbackAnchorCtxTime - firstCtx)
        : 0;
    const fallbackSpLatency = usedWorklet ? 0 : 2048 / sampleRate;
    const inputLatencySec =
      typeof applied?.latency === 'number' && Number.isFinite(applied.latency)
        ? applied.latency
        : 0;

    const comp = computeRecordingLatencyCompensationFrames({
      sampleRate,
      baseLatencySec: this.ctx?.baseLatency ?? 0,
      outputLatencySec: (this.ctx?.outputLatency ?? 0) + fallbackSpLatency,
      inputLatencySec,
      prePlayLeadSec,
      manualOffsetMs: this.manualLatencyOffsetMs,
      playbackActive: this.recordHadPlayback,
    });
    this.recordingLatencyFrames = comp.totalFrames;
    audioDiagnostics.updateRecordingMetrics({
      chunksCaptured: audioDiagnostics.getSnapshot().recording.chunksCaptured,
      latencyCompMs: comp.totalMs,
    });

    const compensated = this.recordHadPlayback
      ? trimLatencyCompensationFrames(rawL, rawR, comp.totalFrames)
      : { left: rawL, right: rawR, trimmedFrames: 0 };
    const chL = compensated.left;
    const chR = compensated.right;
    const finalLen = chL.length;
    const id = `rec-${Date.now().toString(36)}`;
    const asset: AudioAssetRecord = {
      id,
      name: takeName,
      fileName: `${takeName}.wav`,
      mimeType: 'audio/wav',
      sampleRate,
      channelCount: 2,
      channels: [chL, chR],
      durationSec: finalLen / sampleRate,
      peaks: computeWaveformPeaks(chL, 140),
      createdAt: Date.now(),
      storageVersion: 2,
      status: 'ready',
    };
    if (this.ctx) {
      const buf = this.ctx.createBuffer(2, finalLen, sampleRate);
      buf.copyToChannel(new Float32Array(chL), 0);
      buf.copyToChannel(new Float32Array(chR), 1);
      this.audioBuffers.set(id, buf);
    }
    audioDiagnostics.upsertAudioAssetDiagnostic(id, {
      fileName: asset.fileName ?? takeName,
      bytesInMemory: computeAssetMemoryBytes(asset),
      bytesPersisted: 0,
      status: 'ready',
      lastSaveResult: 'pending',
      errorName: null,
    });
    audioDiagnostics.recordAssetEvent('record', id, `"${takeName}" ${asset.durationSec.toFixed(2)}s`);
    return asset;
  }

  public async runLoopbackCalibration(deviceId?: string): Promise<{
    ok: boolean;
    latencyMs?: number;
    offsetMs?: number;
    confidence?: number;
    error?: string;
  }> {
    if (this.isRecording || this.isPlaying) {
      return { ok: false, error: 'Stop playback and recording before calibrating latency.' };
    }
    const init = await this.initMicrophone(1.0, false, null, deviceId);
    if (!init.ok || !this.ctx || !this.micGainNode) {
      return { ok: false, error: init.error ?? 'Microphone unavailable for calibration.' };
    }
    const ctx = this.ctx;
    const sr = ctx.sampleRate || 48000;
    const burst = generateLoopbackCalibrationBurst(sr);
    const audioBuf = ctx.createBuffer(1, burst.length, sr);
    audioBuf.copyToChannel(new Float32Array(burst), 0);

    const workletOk = await registerCarrascoWorklets(ctx);
    const captured: Float32Array[] = [];
    let firstCaptureCtxTime: number | null = null;
    let workletNode: AudioWorkletNode | null = null;
    let spNode: ScriptProcessorNode | null = null;
    const silence = ctx.createGain();
    silence.gain.value = 0;

    if (workletOk && typeof AudioWorkletNode !== 'undefined') {
      workletNode = new AudioWorkletNode(ctx, MIC_CAPTURE_WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
      });
      workletNode.port.onmessage = (ev) => {
        const msg = ev.data as { kind?: string; ctxTime?: number; ch0?: Float32Array };
        if (!msg || msg.kind !== 'chunk' || !msg.ch0) return;
        if (firstCaptureCtxTime === null && typeof msg.ctxTime === 'number') {
          firstCaptureCtxTime = msg.ctxTime;
        }
        captured.push(msg.ch0);
      };
      this.micGainNode.connect(workletNode);
      workletNode.connect(silence);
      silence.connect(ctx.destination);
      workletNode.port.postMessage('start');
    } else {
      spNode = ctx.createScriptProcessor(1024, 1, 1);
      spNode.onaudioprocess = (ev) => {
        if (firstCaptureCtxTime === null) firstCaptureCtxTime = ctx.currentTime;
        captured.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
      };
      this.micGainNode.connect(spNode);
      spNode.connect(silence);
      silence.connect(ctx.destination);
    }

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    const pulseGain = ctx.createGain();
    pulseGain.gain.value = 0.85;
    src.connect(pulseGain);
    pulseGain.connect(ctx.destination);

    const playAt = ctx.currentTime + 0.08;
    src.start(playAt);

    await new Promise((r) => setTimeout(r, 620));

    try {
      src.disconnect();
      pulseGain.disconnect();
      if (workletNode) {
        workletNode.port.postMessage('dispose');
        workletNode.port.onmessage = null;
        this.micGainNode.disconnect(workletNode);
        workletNode.disconnect();
      }
      if (spNode) {
        spNode.onaudioprocess = null;
        this.micGainNode.disconnect(spNode);
        spNode.disconnect();
      }
      silence.disconnect();
    } catch {
      // ignore cleanup
    }

    const total = captured.reduce((acc, c) => acc + c.length, 0);
    const mono = new Float32Array(total);
    let pos = 0;
    for (let i = 0; i < captured.length; i++) {
      mono.set(captured[i], pos);
      pos += captured[i].length;
    }

    // Offset captured buffer relative to playAt so measured latency is pure DAC -> air -> ADC round-trip
    const captureStart = firstCaptureCtxTime ?? ctx.currentTime - total / sr;
    const skipFrames = Math.max(0, Math.round((playAt - captureStart) * sr));
    const aligned = skipFrames < mono.length ? mono.subarray(skipFrames) : mono;
    const measured = measureLoopbackLatencyMs(aligned, burst, sr);
    if (!measured.ok) {
      return {
        ok: false,
        confidence: measured.confidence,
        error:
          measured.peakAmplitude < 0.008
            ? 'Signal too quiet — ensure speakers are audible near the built-in mic.'
            : 'Could not lock loopback pulse cleanly — reduce room noise and try again.',
      };
    }

    const reportedHwMs = ((ctx.baseLatency ?? 0) + (ctx.outputLatency ?? 0)) * 1000;
    const residualOffset = clampManualLatencyOffsetMs(measured.latencyMs - reportedHwMs);
    this.setManualLatencyOffsetMs(residualOffset);

    return {
      ok: true,
      latencyMs: measured.latencyMs,
      offsetMs: residualOffset,
      confidence: measured.confidence,
    };
  }

  public getRecordStartBeat(): number {
    return this.recordStartBeat;
  }

  public async renderOfflineMix(
    rawProject: ProjectState,
    onlyTrackId?: string,
    opts?: { maxBeats?: number; sampleRateOverride?: number; onProgress?: (fraction: number) => void }
  ): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number }> {
    const res = await this._renderOfflineInternal(rawProject, onlyTrackId, opts);
    return res.master;
  }

  public async renderOfflineMixWithStems(
    rawProject: ProjectState,
    opts?: { maxBeats?: number; sampleRateOverride?: number }
  ): Promise<{
    master: { left: Float32Array; right: Float32Array; sampleRate: number };
    trackAudios: Record<string, { left: Float32Array; right: Float32Array; sampleRate: number }>;
  }> {
    return this._renderOfflineInternal(rawProject, undefined, opts);
  }

  private async _renderOfflineInternal(
    rawProject: ProjectState,
    onlyTrackId?: string,
    opts?: { maxBeats?: number; sampleRateOverride?: number; onProgress?: (fraction: number) => void }
  ): Promise<{
    master: { left: Float32Array; right: Float32Array; sampleRate: number };
    trackAudios: Record<string, { left: Float32Array; right: Float32Array; sampleRate: number }>;
  }> {
    const project = normalizeProjectState(rawProject);
    const missingForRender =
      project.clips.some((c) => c.type === 'audio' && c.audioAssetId && !this.audioBuffers.has(c.audioAssetId)) ||
      project.patterns.some((p) => p.lanes.some((l) => l.customAudioId && !this.audioBuffers.has(l.customAudioId)));
    if (missingForRender && this.assetHydrator) {
      await this.assetHydrator(project);
    }
    const sampleRate = opts?.sampleRateOverride ?? (project.sampleRate || 48000);
    const secPerBeat = 60 / Math.max(40, Math.min(300, project.bpm));
    const rawMaxBeat = project.clips.reduce(
      (max, c) => Math.max(max, c.startBeat + c.durationBeats),
      project.loopEnabled ? project.loopEndBeat : 8
    );
    const maxBeat = opts?.maxBeats ? Math.min(rawMaxBeat, opts.maxBeats) : rawMaxBeat;
    const totalDurationSec = Math.max(2, maxBeat * secPerBeat + (opts?.maxBeats ? 0.5 : 1.4));
    const lengthSamples = Math.ceil(totalDurationSec * sampleRate);
    const anySolo = project.tracks.some((t) => t.solo);

    // Phase 1: Render each audible track dry & process its full hybrid effect chain in exact order
    const processedTrackBuffers: { track: Track; left: Float32Array; right: Float32Array }[] = [];
    const trackAudios: Record<string, { left: Float32Array; right: Float32Array; sampleRate: number }> = {};

    // Progress: tracks take the first 85%, mixing and mastering the rest.
    const rendering = project.tracks.filter(
      (t) =>
        (onlyTrackId ? t.id === onlyTrackId : isTrackAudibleInMix(t, project.tracks, project.busMutes, project.busSolos)) &&
        project.clips.some((c) => c.trackId === t.id && c.type !== 'automation')
    ).length;
    const trackProgress = (fraction: number) =>
      opts?.onProgress?.((0.85 * (processedTrackBuffers.length + fraction)) / Math.max(1, rendering));

    for (const track of project.tracks) {
      if (onlyTrackId && track.id !== onlyTrackId) continue;
      if (!onlyTrackId && !isTrackAudibleInMix(track, project.tracks, project.busMutes, project.busSolos)) {
        continue;
      }

      const trackClips = project.clips.filter((c) => c.trackId === track.id && c.type !== 'automation');
      if (trackClips.length === 0) continue;

      const trackInstParams = resolveEffectiveSynthParams(project, track);
      const createWet = (ctx: OfflineAudioContext): AudioNode | undefined => {
        if (!trackInstParams.reverbSend || trackInstParams.reverbSend <= 0.001) return undefined;
        const revIn = ctx.createGain();
        const revConv = ctx.createConvolver();
        revConv.buffer = createImpulseResponse(ctx, Math.max(1.2, project.sendReverbDecay), 6800);
        const revRet = ctx.createGain();
        revRet.gain.value = 1.0;
        revIn.connect(revConv);
        revConv.connect(revRet);
        revRet.connect(ctx.destination);
        return revIn;
      };

      const events: SegmentEvent[] = [];
      const clipEvents: TimedEvent[] = [];
      const dryOff = new OfflineAudioContext(2, lengthSamples, sampleRate);
      for (const clip of trackClips) {
        if (clip.startBeat >= maxBeat) continue;
        if (clip.type === 'midi' && clip.notes) {
          for (const note of clip.notes) {
            const when = (clip.startBeat + note.startBeat) * secPerBeat;
            if (when >= totalDurationSec) continue;
            events.push({
              when: when,
              play: (ctx, wet, offset) =>
                triggerInstrumentNote(
                  ctx,
                  ctx.destination,
                  track.instrument,
                  note.pitch + (note.cents ?? 0) / 100,
                  note.velocity,
                  when - offset,
                  note.durationBeats * secPerBeat,
                  trackInstParams,
                  wet
                ),
            });
          }
        } else if (clip.type === 'pattern' && clip.patternId) {
          const pattern = project.patterns.find((p) => p.id === clip.patternId);
          if (!pattern) continue;
          const totalSteps = Math.floor(Math.min(clip.durationBeats, maxBeat - clip.startBeat) * 4);
          for (let step = 0; step < totalSteps; step++) {
            const patStep = step % pattern.stepsCount;
            const when = clip.startBeat * secPerBeat + getStepTimeWithSwing(step, project.bpm, project.swing);
            if (when >= totalDurationSec) continue;
            for (const lane of pattern.lanes) {
              if (lane.mute) continue;
              const cell = lane.steps[patStep];
              if (!cell || !cell.active) continue;
              const prob = cell.probability ?? 100;
              if (prob < 100) {
                const seeded = ((step * 37 + patStep * 13 + 7) % 100);
                if (seeded >= prob) continue;
              }
              const customBuf = lane.customAudioId ? this.audioBuffers.get(lane.customAudioId) : undefined;
              const laneVoice = (pattern.kitVoiceVersion ?? 1) >= 2 ? lane.voice : undefined;
              const roll = Math.max(1, Math.min(4, cell.rollCount ?? 1));
              const subStepDur = secPerBeat / 4 / roll;
              if (cell.flam) {
                events.push({
                  when: when + 0.016,
                  play: (ctx, wet, offset) =>
                    triggerDrumHit(
                      ctx,
                      ctx.destination,
                      lane.sampleType,
                      cell.velocity * lane.volume * 0.62,
                      lane.pitch + cell.pitchOffset,
                      lane.pan + cell.panOffset,
                      when + 0.016 - offset,
                      customBuf,
                      undefined,
                      laneVoice
                    ),
                });
              }
              for (let r = 0; r < roll; r++) {
                const ramp = roll > 1 ? 0.78 + 0.22 * (r / (roll - 1)) : 1;
                events.push({
                  when: when + r * subStepDur,
                  play: (ctx, wet, offset) =>
                    triggerDrumHit(
                      ctx,
                      ctx.destination,
                      lane.sampleType,
                      cell.velocity * lane.volume * ramp,
                      lane.pitch + cell.pitchOffset,
                      lane.pan + cell.panOffset,
                      when + r * subStepDur - offset,
                      customBuf,
                      undefined,
                      laneVoice
                    ),
                });
                for (const iv of cell.chord ?? []) {
                  events.push({
                    when: when + r * subStepDur,
                    play: (ctx, wet, offset) =>
                      triggerDrumHit(
                        ctx,
                        ctx.destination,
                        lane.sampleType,
                        cell.velocity * lane.volume * ramp,
                        lane.pitch + cell.pitchOffset + iv,
                        lane.pan + cell.panOffset,
                        when + r * subStepDur - offset,
                        customBuf,
                        undefined,
                        laneVoice
                      ),
                  });
                }
              }
            }
          }
        } else if (clip.type === 'audio' && clip.audioAssetId) {
          const buf = this.audioBuffers.get(clip.audioAssetId);
          if (buf) {
            const offsetSec = Math.max(0, clip.audioStartOffsetSec ?? 0);
            if (offsetSec < buf.duration) {
              const durSec = Math.min(
                Math.min(clip.durationBeats, maxBeat - clip.startBeat) * secPerBeat,
                (buf.duration - offsetSec) / clipSpeed(clip)
              );
              if (durSec > 0.005) {
                clipEvents.push({
                  when: clip.startBeat * secPerBeat,
                  play: () => {
                    const src = dryOff.createBufferSource();
                    src.buffer = buf;
                    connectClipSound(
                      dryOff,
                      src,
                      dryOff.destination,
                      clip,
                      clip.startBeat * secPerBeat,
                      0,
                      Math.min(clip.durationBeats * secPerBeat, (buf.duration - offsetSec) / clipSpeed(clip))
                    );
                    src.start(clip.startBeat * secPerBeat, offsetSec, durSec * clipSpeed(clip));
                  },
                });
              }
            }
          }
        }
      }

      let dryL: Float32Array;
      let dryR: Float32Array;
      if (clipEvents.length === 0) {
        ({ left: dryL, right: dryR } = await renderInSegments(lengthSamples, sampleRate, events, createWet, (f) =>
          trackProgress(f * 0.9)
        ));
      } else {
        const wet = createWet(dryOff);
        const dryRendered = await renderScheduled(dryOff, [
          ...clipEvents,
          ...events.map((ev) => ({ when: ev.when, play: () => ev.play(dryOff, wet, 0) })),
        ], 1, (f) => trackProgress(f * 0.9));
        dryL = new Float32Array(dryRendered.getChannelData(0));
        dryR = new Float32Array(dryRendered.getChannelData(1));
      }

      const processed = await processTrackBufferThroughEffectsOffline(
        dryL,
        dryR,
        sampleRate,
        track.effects,
        project.bpm
      );
      processedTrackBuffers.push({ track, left: processed.left, right: processed.right });
      trackAudios[track.id] = { left: processed.left, right: processed.right, sampleRate };
      trackProgress(0);
    }

    // Phase 2: Mix processed tracks through Group Buses (+ busEffects including JS processors) + Shared Send Reverb/Delay into PreMaster
    const jsBusIds = new Set<BusId>();
    for (const bid of MIXER_BUS_ORDER) {
      if (
        hasOfflineJsProcessorEffects(project.busEffects?.[bid]) &&
        processedTrackBuffers.some((item) => item.track.busTarget === bid)
      ) {
        jsBusIds.add(bid);
      }
    }

    const mixOff = new OfflineAudioContext(2, lengthSamples, sampleRate);
    const preMaster = mixOff.createGain();
    const offBuses: Record<BusId, GainNode> = {
      drums: mixOff.createGain(),
      vocals: mixOff.createGain(),
      guitars: mixOff.createGain(),
      fx: mixOff.createGain(),
      music: mixOff.createGain(),
    };
    const offBusOuts: Record<BusId, GainNode> = {
      drums: mixOff.createGain(),
      vocals: mixOff.createGain(),
      guitars: mixOff.createGain(),
      fx: mixOff.createGain(),
      music: mixOff.createGain(),
    };
    for (const bid of MIXER_BUS_ORDER) {
      const audibleBus = isBusAudibleInMix(bid, project.tracks, project.busMutes, project.busSolos);
      offBusOuts[bid].gain.value = audibleBus ? project.busVolumes![bid] : 0;
      if (!jsBusIds.has(bid)) {
        buildEffectChain(mixOff, project.busEffects?.[bid] ?? [], offBuses[bid], offBusOuts[bid], false, project.bpm);
        offBusOuts[bid].connect(preMaster);
      }
    }

    // For any Group Bus containing JS-processor effects (gate, limiter, pitch-shifter, de-esser, etc.),
    // pre-render its dry track sum and run full chain-ordered processTrackBufferThroughEffectsOffline cleanly.
    for (const bid of jsBusIds) {
      const busOff = new OfflineAudioContext(2, lengthSamples, sampleRate);
      for (const item of processedTrackBuffers) {
        if (item.track.busTarget !== bid) continue;
        const { track, left, right } = item;
        const buf = busOff.createBuffer(2, left.length, sampleRate);
        const copyL = new Float32Array(left.length);
        copyL.set(left);
        const copyR = new Float32Array(right.length);
        copyR.set(right);
        buf.copyToChannel(copyL, 0);
        buf.copyToChannel(copyR, 1);

        const src = busOff.createBufferSource();
        src.buffer = buf;
        const fader = busOff.createGain();
        fader.gain.value = track.volume;
        const pan = busOff.createStereoPanner();
        pan.pan.value = track.pan;
        const autoClips = project.clips.filter((c) => c.trackId === track.id && c.type === 'automation');
        for (const ac of autoClips) {
          const pts = [...(ac.automationPoints ?? [])].sort((a, b) => a.beat - b.beat);
          for (const pt of pts) {
            const tSec = (ac.startBeat + pt.beat) * secPerBeat;
            if (tSec < totalDurationSec) {
              if (ac.automationTarget === 'pan') {
                pan.pan.linearRampToValueAtTime(pt.value * 2 - 1, tSec);
              } else {
                fader.gain.linearRampToValueAtTime(track.volume * pt.value, tSec);
              }
            }
          }
        }
        src.connect(fader);
        fader.connect(pan);
        pan.connect(busOff.destination);
        src.start(0);
      }
      const busDryRendered = await busOff.startRendering();
      const bDryL = new Float32Array(busDryRendered.getChannelData(0));
      const bDryR =
        busDryRendered.numberOfChannels > 1
          ? new Float32Array(busDryRendered.getChannelData(1))
          : new Float32Array(bDryL);
      const busProcessed = await processTrackBufferThroughEffectsOffline(
        bDryL,
        bDryR,
        sampleRate,
        project.busEffects?.[bid] ?? [],
        project.bpm
      );
      const mixBusBuf = mixOff.createBuffer(2, busProcessed.left.length, sampleRate);
      const pL = new Float32Array(busProcessed.left.length);
      pL.set(busProcessed.left);
      const pR = new Float32Array(busProcessed.right.length);
      pR.set(busProcessed.right);
      mixBusBuf.copyToChannel(pL, 0);
      mixBusBuf.copyToChannel(pR, 1);
      const busSrc = mixOff.createBufferSource();
      busSrc.buffer = mixBusBuf;
      const audibleBus = isBusAudibleInMix(bid, project.tracks, project.busMutes, project.busSolos);
      const busGain = mixOff.createGain();
      busGain.gain.value = audibleBus ? project.busVolumes![bid] : 0;
      busSrc.connect(busGain);
      busGain.connect(preMaster);
      busSrc.start(0);
    }

    // Offline Send Reverb & Delay Buses
    const sendRevIn = mixOff.createGain();
    const sendRevConv = mixOff.createConvolver();
    sendRevConv.buffer = createImpulseResponse(mixOff, project.sendReverbDecay, 6800);
    const sendRevRet = mixOff.createGain();
    sendRevRet.gain.value = project.sendReverbVolume ?? 0.85;
    sendRevIn.connect(sendRevConv);
    sendRevConv.connect(sendRevRet);
    sendRevRet.connect(preMaster);

    const sendDlyIn = mixOff.createGain();
    const sendDlyNode = mixOff.createDelay(2.0);
    sendDlyNode.delayTime.value = Math.max(0.03, Math.min(1.8, project.sendDelayTimeBeats * secPerBeat));
    const sendDlyLp = mixOff.createBiquadFilter();
    sendDlyLp.type = 'lowpass';
    sendDlyLp.frequency.value = 4400;
    const sendDlyFb = mixOff.createGain();
    sendDlyFb.gain.value = Math.min(0.85, project.sendDelayFeedback);
    const sendDlyRet = mixOff.createGain();
    sendDlyRet.gain.value = project.sendDelayVolume ?? 0.8;

    sendDlyIn.connect(sendDlyNode);
    sendDlyNode.connect(sendDlyLp);
    sendDlyLp.connect(sendDlyFb);
    sendDlyFb.connect(sendDlyNode);
    sendDlyLp.connect(sendDlyRet);
    sendDlyRet.connect(preMaster);

    for (const item of processedTrackBuffers) {
      const { track, left, right } = item;
      const buf = mixOff.createBuffer(2, left.length, sampleRate);
      const copyL = new Float32Array(left.length);
      copyL.set(left);
      const copyR = new Float32Array(right.length);
      copyR.set(right);
      buf.copyToChannel(copyL, 0);
      buf.copyToChannel(copyR, 1);

      const src = mixOff.createBufferSource();
      src.buffer = buf;

      const fader = mixOff.createGain();
      fader.gain.value = track.volume;
      const pan = mixOff.createStereoPanner();
      pan.pan.value = track.pan;

      // Apply automation clips for this track if present
      const autoClips = project.clips.filter((c) => c.trackId === track.id && c.type === 'automation');
      for (const ac of autoClips) {
        const pts = [...(ac.automationPoints ?? [])].sort((a, b) => a.beat - b.beat);
        for (const pt of pts) {
          const tSec = (ac.startBeat + pt.beat) * secPerBeat;
          if (tSec < totalDurationSec) {
            if (ac.automationTarget === 'pan') {
              pan.pan.linearRampToValueAtTime(pt.value * 2 - 1, tSec);
            } else {
              fader.gain.linearRampToValueAtTime(track.volume * pt.value, tSec);
            }
          }
        }
      }

      src.connect(fader);
      fader.connect(pan);

      if (!(track.busTarget !== 'master' && jsBusIds.has(track.busTarget))) {
        const targetBus =
          track.busTarget !== 'master' && offBuses[track.busTarget] ? offBuses[track.busTarget] : preMaster;
        pan.connect(targetBus);
      }

      if (track.sendReverb > 0) {
        const sr = mixOff.createGain();
        sr.gain.value = track.sendReverb;
        pan.connect(sr);
        sr.connect(sendRevIn);
      }
      if (track.sendDelay > 0) {
        const sd = mixOff.createGain();
        sd.gain.value = track.sendDelay;
        pan.connect(sd);
        sd.connect(sendDlyIn);
      }
      src.start(0);
    }

    preMaster.connect(mixOff.destination);
    opts?.onProgress?.(0.88);
    const preMasterBuf = await mixOff.startRendering();
    opts?.onProgress?.(0.93);
    const pmL = new Float32Array(preMasterBuf.getChannelData(0));
    const pmR =
      preMasterBuf.numberOfChannels > 1 ? new Float32Array(preMasterBuf.getChannelData(1)) : new Float32Array(pmL);

    // Phase 3: Master Effects Chain + Master Volume
    const mastered = await processTrackBufferThroughEffectsOffline(
      pmL,
      pmR,
      sampleRate,
      project.masterEffects,
      project.bpm
    );
    const outL = new Float32Array(mastered.left.length);
    const outR = new Float32Array(mastered.right.length);
    const mv = project.masterVolume;
    const softCeiling = (x: number): number => {
      const a = Math.abs(x);
      if (a <= 0.94) return x;
      return Math.sign(x) * (0.94 + 0.045 * Math.tanh((a - 0.94) / 0.045));
    };
    for (let k = 0; k < outL.length; k++) {
      outL[k] = softCeiling(mastered.left[k] * mv);
      outR[k] = softCeiling(mastered.right[k] * mv);
    }
    return {
      master: { left: outL, right: outR, sampleRate },
      trackAudios,
    };
  }
}

const globalEngineScope = globalThis as unknown as {
  __CARRASCO_AUDIO_ENGINE__?: CarrascoAudioEngine;
};

export const audioEngine: CarrascoAudioEngine =
  globalEngineScope.__CARRASCO_AUDIO_ENGINE__ ??
  (globalEngineScope.__CARRASCO_AUDIO_ENGINE__ = new CarrascoAudioEngine());
