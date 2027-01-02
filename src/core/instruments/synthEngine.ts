import { midiToFreq } from '../musicTheory';
import { DrumLane, DrumLaneVoiceSpec, DrumSampleType, InstrumentId } from '../types';
import {
  clampMidiToInstrumentRange,
  createInstrumentPatch,
  DRUM_SAMPLER_PADS,
  getInstrumentDefinition,
  InstrumentPatch,
  resolveDrumPadForMidi,
  resolveInstrumentId,
} from './registry';
import { audioDiagnostics } from '../audioDiagnostics';

import { applyFamilyControls } from './familyControls';

import { userKitBuffer } from '../userKit';

export interface SynthEngineTrackParams {
  cutoff?: number;
  cutoffHz?: number;
  attack?: number;
  release?: number;
  detune?: number;
  volume?: number;
  reverbSend?: number;
  toneA?: number;
  toneB?: number;
}

export interface ScheduledAudioHandle {
  startTimeSec: number;
  endTimeSec: number;
  cancel: (nowSec: number) => void;
}

export interface ActiveVoiceEntry {
  voiceKey: string;
  instrumentId: string;
  chokeGroup?: string;
  startedAt: number;
  isDrums?: boolean;
  release: (immediateFadeSec?: number) => void;
  updateParams?: (params: { volume?: number; cutoffHz?: number; reverbSend?: number }) => void;
}

/**
 * Tracks active real-time Web Audio voices and offline choke groups,
 * enforcing per-instrument & global polyphony limits, smooth voice stealing,
 * hi-hat choke groups, and zero-leak AudioNode disposal.
 */
export class VoiceManager {
  private liveVoices = new Map<string, ActiveVoiceEntry>();
  private canceledKeys = new Set<string>();
  private offlineChokeMap = new WeakMap<
    BaseAudioContext,
    Map<string, { gainNode: GainNode; startTime: number }>
  >();
  private scheduledIntervals = new WeakMap<
    BaseAudioContext,
    Array<{ start: number; end: number }>
  >();

  public registerScheduledOverlap(ctx: BaseAudioContext, when: number, durationSec: number): number {
    let list = this.scheduledIntervals.get(ctx);
    if (!list) {
      list = [];
      this.scheduledIntervals.set(ctx, list);
    }
    const end = when + Math.max(0.05, durationSec);
    // Prune completed notes before `when` cleanly
    const active = list.filter((it) => it.end > when + 0.005 && it.start <= when + 0.05);
    const overlapCount = active.length + 1;
    list.push({ start: when, end });
    if (list.length > 256) {
      this.scheduledIntervals.set(ctx, list.slice(-128));
    }
    return overlapCount;
  }

  public getActiveVoiceCount(): number {
    return this.liveVoices.size;
  }

  public getMaxGlobalVoices(): number {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const isTouchOnly = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
      if (isTouchOnly) return 12;
    }
    return 24;
  }

  public markCanceled(voiceKey: string): void {
    this.canceledKeys.add(voiceKey);
  }

  public clearCanceled(voiceKey: string): void {
    this.canceledKeys.delete(voiceKey);
  }

  public isCanceled(voiceKey: string): boolean {
    return this.canceledKeys.has(voiceKey);
  }

  public registerLiveVoice(entry: ActiveVoiceEntry, maxInstrumentPolyphony: number): void {
    // Enforce choke group first (e.g. Closed Hat chokes active Open Hat)
    if (entry.chokeGroup) {
      this.chokeLiveGroup(entry.chokeGroup, entry.voiceKey);
    }

    // Replace existing voice on same key cleanly
    const existing = this.liveVoices.get(entry.voiceKey);
    if (existing) {
      this.liveVoices.delete(entry.voiceKey);
      existing.release(0.012);
    }

    // Per-instrument polyphony limit -> steal oldest voice of same instrument
    const sameInstrument = Array.from(this.liveVoices.values())
      .filter((v) => v.instrumentId === entry.instrumentId)
      .sort((a, b) => a.startedAt - b.startedAt);
    while (sameInstrument.length >= Math.max(1, maxInstrumentPolyphony)) {
      const oldest = sameInstrument.shift();
      if (!oldest) break;
      this.liveVoices.delete(oldest.voiceKey);
      oldest.release(0.012);
    }

    // Global polyphony cap -> steal oldest overall voice
    const maxGlobal = this.getMaxGlobalVoices();
    if (this.liveVoices.size >= maxGlobal) {
      const all = Array.from(this.liveVoices.values()).sort((a, b) => a.startedAt - b.startedAt);
      while (this.liveVoices.size >= maxGlobal && all.length > 0) {
        const oldest = all.shift();
        if (!oldest) break;
        this.liveVoices.delete(oldest.voiceKey);
        oldest.release(0.012);
      }
    }

    this.liveVoices.set(entry.voiceKey, entry);
  }

  public chokeLiveGroup(chokeGroup: string, exceptVoiceKey?: string): void {
    for (const [key, voice] of Array.from(this.liveVoices.entries())) {
      if (voice.chokeGroup === chokeGroup && key !== exceptVoiceKey) {
        this.liveVoices.delete(key);
        voice.release(0.01);
      }
    }
  }

  public releaseLiveVoice(voiceKey: string, immediateFadeSec?: number): void {
    this.canceledKeys.add(voiceKey);
    const voice = this.liveVoices.get(voiceKey);
    if (voice) {
      this.liveVoices.delete(voiceKey);
      voice.release(immediateFadeSec);
    }
  }

  public unregisterLiveVoice(voiceKey: string): void {
    this.liveVoices.delete(voiceKey);
  }

  public stopAll(): void {
    for (const [key, voice] of Array.from(this.liveVoices.entries())) {
      this.canceledKeys.add(key);
      this.liveVoices.delete(key);
      voice.release(0.015);
    }
  }

  public stopAllExcept(exceptPrefix: string): void {
    for (const [key, voice] of Array.from(this.liveVoices.entries())) {
      if (key.startsWith(exceptPrefix)) continue;
      this.canceledKeys.add(key);
      this.liveVoices.delete(key);
      voice.release(0.015);
    }
  }

  public updateLiveInstrumentParams(
    instrumentId: string,
    params: { volume?: number; cutoffHz?: number; reverbSend?: number }
  ): void {
    const canonical = resolveInstrumentId(instrumentId);
    for (const voice of this.liveVoices.values()) {
      if (voice.instrumentId === canonical && voice.updateParams) {
        voice.updateParams(params);
      }
    }
  }

  /**
   * Handles deterministic choke scheduling for both real-time triggerInstrumentNote/Drum
   * and OfflineAudioContext renders (e.g., closed hi-hat cutting off open hi-hat at exact sample time).
   */
  public applyScheduledChoke(
    ctx: BaseAudioContext,
    chokeGroup: string,
    when: number,
    isChokerOnly: boolean,
    newChokeableGainNode?: GainNode
  ): void {
    let groupMap = this.offlineChokeMap.get(ctx);
    if (!groupMap) {
      groupMap = new Map();
      this.offlineChokeMap.set(ctx, groupMap);
    }

    const prev = groupMap.get(chokeGroup);
    if (prev && when >= prev.startTime) {
      try {
        const g = prev.gainNode.gain;
        g.cancelScheduledValues(when);
        g.setValueAtTime(1, when);
        g.linearRampToValueAtTime(0.0001, when + 0.012);
        g.setValueAtTime(0, when + 0.014);
      } catch {
        // ignore if context closed
      }
      if (isChokerOnly) {
        groupMap.delete(chokeGroup);
      }
    }

    if (newChokeableGainNode && !isChokerOnly) {
      groupMap.set(chokeGroup, { gainNode: newChokeableGainNode, startTime: when });
    }
  }
}

export const voiceManager = new VoiceManager();

/* -------------------------------------------------------------------------- */
/* Deterministic Buffers, PeriodicWaves & Limiter Shapers                     */
/* -------------------------------------------------------------------------- */

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const periodicWaveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();
let softClipCurveCache: Float32Array<ArrayBuffer> | null = null;

const driveCurveCache = new Map<number, Float32Array<ArrayBuffer>>();

function getSoftClipCurve(): Float32Array<ArrayBuffer> {
  if (softClipCurveCache) return softClipCurveCache;
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    // Gentle transparent tanh soft-clipping ceiling around 0.94 so polyphonic chords never clip >= 1.0
    curve[i] = (Math.tanh(x * 1.15) / Math.tanh(1.15)) * 0.92;
  }
  softClipCurveCache = curve;
  return curve;
}

function getDriveCurve(drive: number): Float32Array<ArrayBuffer> {
  const qDrive = Math.max(1, Math.min(4, Math.round(drive * 10) / 10));
  const cached = driveCurveCache.get(qDrive);
  if (cached) return cached;
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const norm = Math.tanh(qDrive);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = (Math.tanh(x * qDrive) / norm) * 0.9;
  }
  driveCurveCache.set(qDrive, curve);
  return curve;
}

export function getSharedNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const existing = noiseBufferCache.get(ctx);
  if (existing) return existing;

  const sr = ctx.sampleRate || 48000;
  const len = Math.max(1024, Math.floor(sr * 1.5));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  // Deterministic white noise generator (no GC churn or startup spikes)
  let seed = 0x517cc1b7;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  noiseBufferCache.set(ctx, buf);
  return buf;
}

function getHarmonicPeriodicWave(ctx: BaseAudioContext, harmonics: number[]): PeriodicWave {
  let map = periodicWaveCache.get(ctx);
  if (!map) {
    map = new Map();
    periodicWaveCache.set(ctx, map);
  }
  const key = harmonics.map((h) => h.toFixed(3)).join(',');
  const cached = map.get(key);
  if (cached) return cached;

  const imag = new Float32Array(harmonics.length + 1);
  const real = new Float32Array(harmonics.length + 1);
  imag[0] = 0;
  real[0] = 0;
  for (let i = 0; i < harmonics.length; i++) {
    imag[i + 1] = harmonics[i];
  }
  const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  map.set(key, wave);
  return wave;
}

/**
 * Deterministic Karplus-Strong physical string AudioBuffer synthesizer.
 * Renders directly at sample level so high pitches (> 375 Hz) avoid Web Audio's
 * 128-sample DelayNode feedback block limit, achieving < 2 cent pitch accuracy across all octaves.
 */
function buildKarplusBuffer(
  ctx: BaseAudioContext,
  freq: number,
  durationSec: number,
  patch: InstrumentPatch,
  seedOffset = 0
): AudioBuffer {
  const sr = ctx.sampleRate || 48000;
  const totalSec = Math.max(0.18, Math.min(3.5, durationSec));
  const len = Math.max(512, Math.ceil(totalSec * sr));
  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);

  const brightness = Math.max(0.35, Math.min(0.96, patch.karplusBrightness ?? 0.72));
  const highFreqGScale = Math.min(1, 700 / Math.max(700, freq));
  const g = 0.5 * (1 - brightness * 0.45) * (0.28 + 0.72 * highFreqGScale);
  const rawDamp = Math.max(0.96, Math.min(0.9985, patch.karplusDamping ?? 0.99));
  // Calibrate damping at 220 Hz as a real acoustic decay time constant tauSec, then compute
  // per-period loopGain = exp(-1 / (tau * freq)) so high strings (800..2000 Hz) sustain naturally!
  const tauSec = Math.max(0.18, Math.min(2.6, -1 / (220 * Math.log(rawDamp))));
  const effectiveFreqForDecay = Math.max(85, freq);
  const loopGain = Math.min(0.9994, Math.exp(-1 / (tauSec * effectiveFreqForDecay)));

  const renderSingleCourse = (targetFreq: number, courseSeed: number, weight: number) => {
    const exactPeriod = sr / Math.max(24, Math.min(sr * 0.42, targetFreq));
    const targetDelay = Math.max(2.0, exactPeriod - g);
    const delayInt = Math.floor(targetDelay);
    const frac = targetDelay - delayInt;
    const ringLen = Math.max(8, delayInt + 4);
    const ring = new Float32Array(ringLen);

    // Deterministic noise excitation + pick-position comb filter
    let seed = (0x9e3779b9 ^ Math.round(targetFreq * 100) ^ courseSeed) >>> 0;
    const rawBurst = new Float32Array(ringLen);
    for (let i = 0; i < ringLen; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      rawBurst[i] = (seed / 0xffffffff) * 2 - 1;
    }

    // One-pole excitation brightness pre-filter + pick-position comb notch
    const pickPos = Math.max(0.05, Math.min(0.49, patch.karplusPickPos ?? 0.25));
    const pickDelay = Math.max(1, Math.min(ringLen - 1, Math.round(pickPos * exactPeriod)));
    const excLp = 0.25 + brightness * 0.65;
    let prevExc = 0;
    for (let i = 0; i < ringLen; i++) {
      const comb = rawBurst[i] - (i >= pickDelay ? 0.82 * rawBurst[i - pickDelay] : 0);
      prevExc = prevExc + excLp * (comb - prevExc);
      ring[i] = prevExc;
    }

    let writeIdx = 0;
    let prevOut = 0;
    let pitchMulEnv = patch.pitchEnvStartMul ?? 1.0;
    const pitchDecaySamples = Math.max(1, (patch.pitchEnvDecaySec ?? 0.02) * sr);
    const pitchDecayRate = Math.exp(-1 / pitchDecaySamples);

    for (let i = 0; i < len; i++) {
      // Optional tiny initial pluck pitch transient
      const dynPeriod = exactPeriod / Math.max(0.9, pitchMulEnv);
      pitchMulEnv = 1 + (pitchMulEnv - 1) * pitchDecayRate;
      const dynDelay = Math.max(2.0, dynPeriod - g);
      const dInt = Math.floor(dynDelay);
      const dFrac = dynDelay - dInt;

      const idx0 = (writeIdx - dInt + ringLen * 4) % ringLen;
      const idx1 = (idx0 - 1 + ringLen) % ringLen;
      const interp = ring[idx0] * (1 - dFrac) + ring[idx1] * dFrac;

      const filtered = ((1 - g) * interp + g * prevOut) * loopGain;
      prevOut = interp;
      ring[writeIdx] = filtered;
      out[i] += filtered * weight;

      writeIdx = (writeIdx + 1) % ringLen;
    }
  };

  const doubleCents = patch.karplusDoubleCourseCents ?? 0;
  if (doubleCents > 0) {
    renderSingleCourse(freq, seedOffset + 17, 0.56);
    renderSingleCourse(freq * Math.pow(2, doubleCents / 1200), seedOffset + 97, 0.44);
  } else {
    renderSingleCourse(freq, seedOffset + 17, 1.0);
  }

  // Normalize active attack region cleanly so Karplus instruments sit evenly without clipping
  let pk = 0;
  const checkSamples = Math.min(len, Math.floor(sr * 0.2));
  for (let i = 0; i < checkSamples; i++) {
    const a = Math.abs(out[i]);
    if (a > pk) pk = a;
  }
  const normScale = pk > 1e-4 ? 0.65 / pk : 1;
  // Gentle 1.5ms fade-in at index 0 to prevent sample-0 step click
  const fadeInSamples = Math.min(len, Math.max(8, Math.round(sr * 0.0015)));
  for (let i = 0; i < len; i++) {
    const fi = i < fadeInSamples ? i / fadeInSamples : 1;
    out[i] *= normScale * fi;
  }

  return buf;
}

/* -------------------------------------------------------------------------- */
/* Internal Voice Graph Builder (Shared by Scheduled & Live Playback)         */
/* -------------------------------------------------------------------------- */

interface BuiltVoiceGraph {
  outputGain: GainNode;
  voiceGain: GainNode;
  mainFilter: BiquadFilterNode;
  cutoffVelScale: number;
  chokeGain?: GainNode;
  chokeGroup?: string;
  nodesToDisconnect: AudioNode[];
  sourcesToStop: Array<OscillatorNode | AudioBufferSourceNode>;
  oscsForGlide?: OscillatorNode[];
  releaseAt: (releaseTime: number, releaseDurSec: number, startLevelOverride?: number) => void;
}

// Track last pitch per context for monophonic portamento (e.g. Theremin)
const lastGlideFreqByCtx = new WeakMap<BaseAudioContext, Map<string, number>>();

function buildInstrumentVoiceGraph(
  ctx: BaseAudioContext,
  destination: AudioNode,
  instrumentId: InstrumentId | string,
  midiPitch: number,
  velocity: number,
  when: number,
  timbre?: SynthEngineTrackParams,
  polyphonyOverlapCount = 1
): BuiltVoiceGraph {
  const canonicalId = resolveInstrumentId(instrumentId);
  const def = getInstrumentDefinition(canonicalId);
  const patch = applyFamilyControls(createInstrumentPatch(canonicalId), timbre?.toneA, timbre?.toneB);
  // A fraction (e.g. 62.5) is a quarter tone: clamp the whole note, then add the fraction back.
  const wholeMidi = Math.floor(midiPitch);
  const clampedMidi = clampMidiToInstrumentRange(canonicalId, wholeMidi);
  const freq = midiToFreq(clampedMidi + (midiPitch - wholeMidi));

  const velNorm = Math.max(0.05, Math.min(1, velocity / 127));
  const velCurve = Math.pow(velNorm, 0.78);
  const masterHeadroom = 0.36;
  const overlapScale = polyphonyOverlapCount > 1 ? 1 / Math.pow(polyphonyOverlapCount, 0.76) : 1;
  const targetPeak = Math.min(0.68, velCurve * masterHeadroom * (patch.gainTrim || 0.85) * overlapScale);

  // Key tracking: higher notes open the filter a little, low notes stay warm.
  const keyTrack = def.kind === 'pitched' ? Math.max(0.82, Math.min(1.35, Math.pow(freq / 261.63, 0.2))) : 1;
  const cutoffVelScale = (0.72 + 0.35 * velNorm) * keyTrack;
  const cutoffScale =
    timbre?.cutoffHz !== undefined
      ? Math.max(0.04, Math.min(24, timbre.cutoffHz / Math.max(45, patch.baseCutoffHz)))
      : timbre?.cutoff
      ? Math.max(0.28, Math.min(2.6, timbre.cutoff / 4800))
      : 1;
  const attack = Math.max(0.002, Math.min(1.5, timbre?.attack ?? def.defaultAttack));
  const decaySec = Math.max(0.04, patch.decaySec);
  const sustainRatio = Math.max(0.0, Math.min(1.0, patch.sustainLevel));
  const detuneBias = timbre?.detune !== undefined ? timbre.detune - 6 : 0;

  const nodesToDisconnect: AudioNode[] = [];
  const sourcesToStop: Array<OscillatorNode | AudioBufferSourceNode> = [];
  const oscsForGlide: OscillatorNode[] = [];

  const isRealtime = !('startRendering' in ctx);
  const track = <T extends AudioNode>(node: T): T => {
    nodesToDisconnect.push(node);
    if (isRealtime) audioDiagnostics.trackAudioSource(node, 'node');
    return node;
  };
  const trackSrc = <T extends OscillatorNode | AudioBufferSourceNode>(src: T): T => {
    sourcesToStop.push(src);
    nodesToDisconnect.push(src);
    if (isRealtime) {
      audioDiagnostics.trackAudioSource(src, 'frequency' in src ? 'osc' : 'buffer');
    }
    return src;
  };

  // Soft-clipping voice safety shaper + master voice envelope + controllable per-instrument volume gain
  const shaper = track(ctx.createWaveShaper());
  shaper.curve = getSoftClipCurve();
  shaper.oversample = 'none';

  const envGain = track(ctx.createGain());
  envGain.gain.setValueAtTime(0.00001, when);

  const voiceGain = track(ctx.createGain());
  const volMul = timbre?.volume !== undefined ? Math.max(0, Math.min(1.6, timbre.volume)) : 1.0;
  voiceGain.gain.setValueAtTime(volMul, when);

  shaper.connect(envGain);
  envGain.connect(voiceGain);
  voiceGain.connect(destination);

  // Main lowpass/highpass tone filter
  const mainFilter = track(ctx.createBiquadFilter());
  mainFilter.type = patch.filterType || 'lowpass';
  const baseCutoff = Math.max(
    45,
    Math.min((ctx.sampleRate || 48000) * 0.45, patch.baseCutoffHz * cutoffScale * cutoffVelScale)
  );
  mainFilter.Q.setValueAtTime(Math.max(0.3, Math.min(12, patch.filterQ || 0.7)), when);
  if (patch.filterEnvPeakMul && patch.filterEnvPeakMul > 1.05) {
    const peakHz = Math.min((ctx.sampleRate || 48000) * 0.45, baseCutoff * patch.filterEnvPeakMul);
    mainFilter.frequency.setValueAtTime(peakHz, when);
    mainFilter.frequency.exponentialRampToValueAtTime(
      Math.max(45, baseCutoff),
      when + Math.max(0.02, patch.filterEnvDecaySec ?? 0.18)
    );
  } else if (patch.method === 'piano-inharmonic') {
    // Struck strings lose their brightness as they ring.
    mainFilter.frequency.setValueAtTime(baseCutoff, when);
    mainFilter.frequency.exponentialRampToValueAtTime(Math.max(45, baseCutoff * 0.45), when + Math.max(0.2, decaySec));
  } else if (['bowed-strings', 'formant-wind', 'formant-brass'].includes(patch.method)) {
    // Bow and breath: the tone opens up during the first moments of the note.
    mainFilter.frequency.setValueAtTime(Math.max(45, baseCutoff * 0.55), when);
    mainFilter.frequency.exponentialRampToValueAtTime(Math.max(45, baseCutoff), when + Math.max(0.05, attack * 2));
  } else {
    mainFilter.frequency.setValueAtTime(baseCutoff, when);
  }

  // Optional body resonance filter -> Optional series formants -> Shaper
  let postMainNode: AudioNode = mainFilter;
  if (patch.bodyFilterHz && patch.bodyGainDb) {
    const body = track(ctx.createBiquadFilter());
    body.type = 'peaking';
    body.frequency.setValueAtTime(Math.min(16000, patch.bodyFilterHz), when);
    body.Q.setValueAtTime(patch.bodyFilterQ ?? 1.0, when);
    body.gain.setValueAtTime(patch.bodyGainDb, when);
    postMainNode.connect(body);
    postMainNode = body;
  }

  if (patch.formants && patch.formants.length > 0 && patch.method !== 'choir-formant') {
    for (const fmt of patch.formants) {
      const fNode = track(ctx.createBiquadFilter());
      fNode.type = 'peaking';
      fNode.frequency.setValueAtTime(Math.min(16000, fmt.freq), when);
      fNode.Q.setValueAtTime(fmt.q, when);
      fNode.gain.setValueAtTime(fmt.gainDb, when);
      postMainNode.connect(fNode);
      postMainNode = fNode;
    }
  }

  // Optional tremolo stage between postMainNode and shaper
  let preShaperGain: GainNode | null = null;
  if (patch.tremoloRateHz && patch.tremoloDepth && patch.tremoloDepth > 0.01) {
    preShaperGain = track(ctx.createGain());
    preShaperGain.gain.setValueAtTime(1.0 - patch.tremoloDepth * 0.45, when);
    const tremLfo = trackSrc(ctx.createOscillator());
    tremLfo.type = 'sine';
    tremLfo.frequency.setValueAtTime(patch.tremoloRateHz, when);
    const tremGain = track(ctx.createGain());
    tremGain.gain.setValueAtTime(patch.tremoloDepth * 0.45, when);
    tremLfo.connect(tremGain);
    tremGain.connect(preShaperGain.gain);
    tremLfo.start(when);

    postMainNode.connect(preShaperGain);
    preShaperGain.connect(shaper);
  } else {
    postMainNode.connect(shaper);
  }

  // Helper to attach delayed vibrato LFO cleanly to oscillator detunes
  const attachVibrato = (targets: OscillatorNode[]) => {
    if (!patch.vibratoRateHz || !patch.vibratoDepthCents || targets.length === 0) return;
    const vibOsc = trackSrc(ctx.createOscillator());
    vibOsc.type = 'sine';
    vibOsc.frequency.setValueAtTime(patch.vibratoRateHz, when);
    const vibGain = track(ctx.createGain());
    const delay = patch.vibratoDelaySec ?? 0.08;
    vibGain.gain.setValueAtTime(0, when);
    vibGain.gain.setValueAtTime(0, when + delay);
    vibGain.gain.linearRampToValueAtTime(patch.vibratoDepthCents, when + delay + 0.14);
    vibOsc.connect(vibGain);
    for (const osc of targets) {
      vibGain.connect(osc.detune);
    }
    vibOsc.start(when);
  };

  // Helper for attack transient / breath / mallet noise
  const attachNoiseComponent = (destNode: AudioNode) => {
    if (!patch.noiseAmount || patch.noiseAmount <= 0.005) return;
    const nSrc = trackSrc(ctx.createBufferSource());
    nSrc.buffer = getSharedNoiseBuffer(ctx);
    nSrc.loop = true;
    const nFilter = track(ctx.createBiquadFilter());
    nFilter.type = patch.noiseFilterType ?? 'bandpass';
    nFilter.frequency.setValueAtTime(Math.min(16000, patch.noiseFilterHz ?? 2400), when);
    nFilter.Q.setValueAtTime(1.1, when);
    const nGain = track(ctx.createGain());
    const nDecay = Math.max(0.01, patch.noiseDecaySec ?? 0.04);
    nGain.gain.setValueAtTime(patch.noiseAmount * (0.6 + 0.4 * velNorm), when);
    nGain.gain.exponentialRampToValueAtTime(0.0005, when + nDecay);
    nSrc.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(destNode);
    nSrc.start(when);
  };

  // =========================================================================
  // METHOD DISPATCH — 13 Web Audio DSP Synthesis Architectures
  // =========================================================================

  if (patch.method === 'karplus') {
    const maxRenderDur = Math.max(0.45, decaySec * 2.2);
    const buf = buildKarplusBuffer(ctx, freq, maxRenderDur, patch, clampedMidi);
    const src = trackSrc(ctx.createBufferSource());
    src.buffer = buf;
    src.connect(mainFilter);
    src.start(when);
    attachNoiseComponent(mainFilter);
  } else if (patch.method === 'piano-inharmonic') {
    const wave = getHarmonicPeriodicWave(ctx, patch.harmonics ?? [1, 0.5, 0.25]);
    const mainOsc = trackSrc(ctx.createOscillator());
    mainOsc.setPeriodicWave(wave);
    mainOsc.frequency.setValueAtTime(freq, when);
    mainOsc.connect(mainFilter);
    mainOsc.start(when);

    // Second, slightly detuned string, as on a real piano.
    const unison = trackSrc(ctx.createOscillator());
    unison.setPeriodicWave(wave);
    unison.frequency.setValueAtTime(freq, when);
    unison.detune.setValueAtTime(2.5, when);
    const unisonGain = track(ctx.createGain());
    unisonGain.gain.setValueAtTime(0.35, when);
    unison.connect(unisonGain);
    unisonGain.connect(mainFilter);
    unison.start(when);

    // Real acoustic strings exhibit slight stretched upper-partial inharmonicity
    if (patch.inharmonicPartialRatio && patch.inharmonicPartialGain) {
      const stretchOsc = trackSrc(ctx.createOscillator());
      stretchOsc.type = 'sine';
      stretchOsc.frequency.setValueAtTime(
        Math.min((ctx.sampleRate || 48000) * 0.45, freq * patch.inharmonicPartialRatio),
        when
      );
      const stretchGain = track(ctx.createGain());
      stretchGain.gain.setValueAtTime(patch.inharmonicPartialGain, when);
      stretchGain.gain.exponentialRampToValueAtTime(0.005, when + Math.max(0.15, decaySec * 0.65));
      stretchOsc.connect(stretchGain);
      stretchGain.connect(mainFilter);
      stretchOsc.start(when);
    }
    attachNoiseComponent(mainFilter);
  } else if (patch.method === 'fm') {
    const carrier = trackSrc(ctx.createOscillator());
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, when);

    const mod = trackSrc(ctx.createOscillator());
    mod.type = 'sine';
    const modFreq = Math.min((ctx.sampleRate || 48000) * 0.45, freq * (patch.fmModRatio ?? 2.0));
    mod.frequency.setValueAtTime(modFreq, when);
    const modGain = track(ctx.createGain());
    const modIndex = (patch.fmModIndex ?? 1.5) * (0.55 + 0.55 * velNorm);
    const modPeakHz = freq * modIndex;
    modGain.gain.setValueAtTime(Math.max(1, modPeakHz), when);
    modGain.gain.exponentialRampToValueAtTime(
      Math.max(0.5, freq * 0.03),
      when + Math.max(0.025, patch.fmModDecaySec ?? 0.25)
    );
    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    mod.start(when);

    if (patch.fmSubModRatio && patch.fmSubModIndex) {
      const subMod = trackSrc(ctx.createOscillator());
      subMod.type = 'sine';
      subMod.frequency.setValueAtTime(
        Math.min((ctx.sampleRate || 48000) * 0.45, freq * patch.fmSubModRatio),
        when
      );
      const subGain = track(ctx.createGain());
      subGain.gain.setValueAtTime(Math.max(1, freq * patch.fmSubModIndex), when);
      subGain.gain.exponentialRampToValueAtTime(
        0.5,
        when + Math.max(0.02, (patch.fmModDecaySec ?? 0.2) * 0.55)
      );
      subMod.connect(subGain);
      subGain.connect(carrier.frequency);
      subMod.start(when);
    }

    carrier.connect(mainFilter);
    carrier.start(when);

    // Anchor fundamental pitch cleanly on complex/inharmonic FM bell ratios
    const modR = patch.fmModRatio ?? 2.0;
    const needsFundamentalAnchor = Math.abs(modR - Math.round(modR)) > 0.05 || modR >= 2.5;
    if (needsFundamentalAnchor) {
      const fCore = trackSrc(ctx.createOscillator());
      fCore.type = 'sine';
      fCore.frequency.setValueAtTime(freq, when);
      const fGain = track(ctx.createGain());
      fGain.gain.setValueAtTime(0.45, when);
      fCore.connect(fGain);
      fGain.connect(mainFilter);
      fCore.start(when);
    }

    attachNoiseComponent(mainFilter);
  } else if (patch.method === 'organ-additive') {
    const wave = getHarmonicPeriodicWave(ctx, patch.harmonics ?? [1, 0.8, 0.6]);
    const spreads = patch.detuneSpreadCents ?? [0];
    const oscs: OscillatorNode[] = [];
    const norm = 1 / Math.sqrt(spreads.length);
    for (const cents of spreads) {
      const osc = trackSrc(ctx.createOscillator());
      osc.setPeriodicWave(wave);
      osc.frequency.setValueAtTime(freq, when);
      osc.detune.setValueAtTime(cents + (cents === 0 ? 0 : Math.sign(cents) * detuneBias * 0.4), when);
      const g = track(ctx.createGain());
      g.gain.setValueAtTime(norm, when);
      osc.connect(g);
      g.connect(mainFilter);
      osc.start(when);
      oscs.push(osc);
    }
    attachVibrato(oscs);
    attachNoiseComponent(mainFilter);
  } else if (patch.method === 'choir-formant') {
    // 3-voice detuned vocal chords + breath routed into parallel vocal F1/F2/F3 bandpass formants
    const spreads = patch.detuneSpreadCents ?? [-12, 0, 12];
    const voiceBus = track(ctx.createGain());
    voiceBus.gain.setValueAtTime(1 / Math.sqrt(spreads.length), when);
    const oscs: OscillatorNode[] = [];
    for (const cents of spreads) {
      const osc = trackSrc(ctx.createOscillator());
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, when);
      osc.detune.setValueAtTime(cents + Math.sign(cents) * detuneBias * 0.4, when);
      osc.connect(voiceBus);
      osc.start(when);
      oscs.push(osc);
    }
    attachVibrato(oscs);
    attachNoiseComponent(voiceBus);

    // Parallel vocal vowel formant resonators + warm fundamental glue
    const formants = patch.formants ?? [
      { freq: 680, q: 4.2, gainDb: 8.5 },
      { freq: 1180, q: 4.8, gainDb: 7.0 },
      { freq: 2550, q: 4.0, gainDb: 4.0 },
    ];
    const fMix = track(ctx.createGain());
    fMix.gain.setValueAtTime(0.85, when);
    fMix.connect(mainFilter);

    const fundLp = track(ctx.createBiquadFilter());
    fundLp.type = 'lowpass';
    fundLp.frequency.setValueAtTime(Math.max(220, freq * 1.15), when);
    const fundG = track(ctx.createGain());
    fundG.gain.setValueAtTime(0.24, when);
    voiceBus.connect(fundLp);
    fundLp.connect(fundG);
    fundG.connect(fMix);

    formants.forEach((fmt, idx) => {
      const bp = track(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(fmt.freq, when);
      bp.Q.setValueAtTime(fmt.q, when);
      const fg = track(ctx.createGain());
      fg.gain.setValueAtTime(idx === 0 ? 1.25 : idx === 1 ? 0.9 : 0.45, when);
      voiceBus.connect(bp);
      bp.connect(fg);
      fg.connect(fMix);
    });
  } else if (patch.method === 'theremin') {
    let ctxGlideMap = lastGlideFreqByCtx.get(ctx);
    if (!ctxGlideMap) {
      ctxGlideMap = new Map();
      lastGlideFreqByCtx.set(ctx, ctxGlideMap);
    }
    const prevFreq = ctxGlideMap.get(canonicalId);
    ctxGlideMap.set(canonicalId, freq);

    const osc1 = trackSrc(ctx.createOscillator());
    osc1.type = 'sine';
    const osc2 = trackSrc(ctx.createOscillator());
    osc2.type = 'sine';

    if (prevFreq && Math.abs(prevFreq - freq) > 1 && (patch.glideSec ?? 0) > 0.005) {
      osc1.frequency.setValueAtTime(prevFreq, when);
      osc1.frequency.exponentialRampToValueAtTime(freq, when + (patch.glideSec ?? 0.045));
      osc2.frequency.setValueAtTime(prevFreq * 2, when);
      osc2.frequency.exponentialRampToValueAtTime(freq * 2, when + (patch.glideSec ?? 0.045));
    } else {
      osc1.frequency.setValueAtTime(freq, when);
      osc2.frequency.setValueAtTime(freq * 2, when);
    }
    const g2 = track(ctx.createGain());
    g2.gain.setValueAtTime(patch.osc2Gain ?? 0.12, when);
    osc1.connect(mainFilter);
    osc2.connect(g2);
    g2.connect(mainFilter);
    osc1.start(when);
    osc2.start(when);
    attachVibrato([osc1, osc2]);
    oscsForGlide.push(osc1, osc2);
  } else if (patch.method === 'percussion-membrane') {
    const startMul = patch.pitchEnvStartMul ?? 1.5;
    const pDecay = Math.max(0.012, patch.pitchEnvDecaySec ?? 0.045);
    const bodyOsc = trackSrc(ctx.createOscillator());
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(Math.min(12000, freq * startMul), when);
    bodyOsc.frequency.exponentialRampToValueAtTime(Math.max(28, freq), when + pDecay);
    bodyOsc.connect(mainFilter);
    bodyOsc.start(when);

    if (patch.inharmonicPartialRatio && patch.inharmonicPartialGain) {
      const ovOsc = trackSrc(ctx.createOscillator());
      ovOsc.type = 'triangle';
      const ovRatio = patch.inharmonicPartialRatio;
      ovOsc.frequency.setValueAtTime(Math.min(12000, freq * ovRatio * 1.15), when);
      ovOsc.frequency.exponentialRampToValueAtTime(Math.max(36, freq * ovRatio), when + pDecay);
      const ovGain = track(ctx.createGain());
      ovGain.gain.setValueAtTime(patch.inharmonicPartialGain, when);
      ovGain.gain.exponentialRampToValueAtTime(0.01, when + Math.max(0.04, decaySec * 0.65));
      ovOsc.connect(ovGain);
      ovGain.connect(mainFilter);
      ovOsc.start(when);
    }
    attachNoiseComponent(mainFilter);
  } else if (patch.method === 'percussion-metal') {
    const role = patch.percRole ?? 'cymbals';
    let ratios = [1.0, 1.34, 1.71, 2.09, 2.63, 3.21];
    let baseHz = 720;
    let oscWave: OscillatorType = 'square';
    if (role === 'riq') {
      ratios = [1.0, 1.47, 1.93, 2.54, 3.18, 4.11];
      baseHz = 1480 * Math.pow(2, (clampedMidi - 54) / 36);
    } else if (role === 'triangle') {
      ratios = [1.0, 2.41, 3.86, 5.29];
      baseHz = Math.max(640, 1680 * Math.pow(2, (clampedMidi - 60) / 28));
      oscWave = 'sine';
    } else if (role === 'gong') {
      ratios = [0.5, 0.76, 1.0, 1.31, 1.73, 2.27, 2.91];
      baseHz = 185 * Math.pow(2, (clampedMidi - 42) / 24);
      oscWave = 'sawtooth';
    } else {
      // cymbals
      baseHz = 760 * Math.pow(2, (clampedMidi - 54) / 36);
    }

    const perVoiceGain = (role === 'triangle' ? 0.92 : 0.68) / Math.sqrt(ratios.length);
    for (const r of ratios) {
      const mOsc = trackSrc(ctx.createOscillator());
      mOsc.type = oscWave;
      mOsc.frequency.setValueAtTime(Math.min(18000, baseHz * r), when);
      const mg = track(ctx.createGain());
      mg.gain.setValueAtTime(perVoiceGain, when);
      mOsc.connect(mg);
      mg.connect(mainFilter);
      mOsc.start(when);
    }
    attachNoiseComponent(mainFilter);
  } else if (patch.method === 'drum-kit') {
    const pad = resolveDrumPadForMidi(midiPitch);
    const padGain = track(ctx.createGain());
    padGain.gain.setValueAtTime(1.0, when);
    padGain.connect(mainFilter);

    // Choke logic for Closed Hat -> Open Hat
    if (pad.sampleType === 'hihat') {
      voiceManager.applyScheduledChoke(ctx, 'hihat', when, true);
    } else if (pad.sampleType === 'openhat') {
      voiceManager.applyScheduledChoke(ctx, 'hihat', when, false, padGain);
    }

    synthesizeDrumSample(ctx, padGain, pad.sampleType, velocity, 0, when, undefined, nodesToDisconnect, sourcesToStop);
    // Bypass envelope shaping for self-contained drum hits except hard release safety at tail end
    envGain.gain.setValueAtTime(1.0, when);
    return {
      outputGain: envGain,
      voiceGain,
      mainFilter,
      cutoffVelScale,
      chokeGroup: pad.chokeGroup,
      nodesToDisconnect,
      sourcesToStop,
      releaseAt: (releaseTime: number, releaseDurSec: number) => {
        try {
          const t = Math.max(when + 0.01, releaseTime);
          const endT = t + Math.max(0.04, releaseDurSec);
          envGain.gain.setTargetAtTime(0.0001, t, Math.max(0.008, releaseDurSec * 0.25));
          envGain.gain.setValueAtTime(0, endT + 0.01);
          for (const s of sourcesToStop) {
            try {
              s.stop(endT + 0.015);
            } catch {
              // ignore already stopped
            }
          }
        } catch {
          // ignore
        }
      },
    };
  } else {
    // 'formant-wind' | 'formant-brass' | 'bowed-strings' | 'subtractive-synth'
    const spreads = patch.detuneSpreadCents ?? [0];
    const oscs: OscillatorNode[] = [];
    const customWave = patch.harmonics ? getHarmonicPeriodicWave(ctx, patch.harmonics) : null;
    const perSpreadGain = 1 / Math.sqrt(spreads.length);

    for (const cents of spreads) {
      const osc = trackSrc(ctx.createOscillator());
      if (customWave) {
        osc.setPeriodicWave(customWave);
      } else {
        osc.type = patch.oscWave ?? 'sawtooth';
      }

      if (patch.pitchEnvStartMul && patch.pitchEnvStartMul !== 1) {
        osc.frequency.setValueAtTime(Math.max(24, freq * patch.pitchEnvStartMul), when);
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(24, freq),
          when + Math.max(0.01, patch.pitchEnvDecaySec ?? 0.03)
        );
      } else {
        osc.frequency.setValueAtTime(freq, when);
      }

      const det = cents === 0 ? 0 : cents + Math.sign(cents) * detuneBias * 0.5;
      osc.detune.setValueAtTime(det, when);
      const g = track(ctx.createGain());
      g.gain.setValueAtTime(perSpreadGain, when);
      osc.connect(g);
      g.connect(mainFilter);
      osc.start(when);
      oscs.push(osc);
    }

    if (patch.osc2Wave && patch.osc2Gain && patch.osc2Gain > 0.01) {
      const osc2 = trackSrc(ctx.createOscillator());
      osc2.type = patch.osc2Wave;
      const f2 = Math.max(24, Math.min((ctx.sampleRate || 48000) * 0.45, freq * (patch.osc2Ratio ?? 1)));
      if (patch.pitchEnvStartMul && patch.pitchEnvStartMul !== 1) {
        osc2.frequency.setValueAtTime(Math.max(24, f2 * patch.pitchEnvStartMul), when);
        osc2.frequency.exponentialRampToValueAtTime(
          f2,
          when + Math.max(0.01, patch.pitchEnvDecaySec ?? 0.03)
        );
      } else {
        osc2.frequency.setValueAtTime(f2, when);
      }
      const g2 = track(ctx.createGain());
      g2.gain.setValueAtTime(patch.osc2Gain, when);
      osc2.connect(g2);
      g2.connect(mainFilter);
      osc2.start(when);
      oscs.push(osc2);
    }

    attachVibrato(oscs);
    attachNoiseComponent(mainFilter);
  }

  // Standard ADSR Attack -> Decay -> Sustain stage
  const atkEnd = when + attack;
  const decEnd = atkEnd + decaySec;
  const sustainLevel = Math.max(0.0002, targetPeak * sustainRatio);
  envGain.gain.setValueAtTime(0.00001, when);
  envGain.gain.linearRampToValueAtTime(targetPeak, atkEnd);
  if (sustainLevel < targetPeak * 0.98) {
    envGain.gain.exponentialRampToValueAtTime(sustainLevel, decEnd);
  } else {
    envGain.gain.setValueAtTime(sustainLevel, decEnd);
  }

  return {
    outputGain: envGain,
    voiceGain,
    mainFilter,
    cutoffVelScale,
    nodesToDisconnect,
    sourcesToStop,
    oscsForGlide,
    releaseAt: (releaseTime: number, releaseDurSec: number, startLevelOverride?: number) => {
      try {
        const rel = Math.max(0.012, Math.min(2.5, releaseDurSec));
        const t = Math.max(when + 0.004, releaseTime);
        envGain.gain.cancelScheduledValues(t);
        // Compute analytic level at t if not overridden so no jump clicks happen
        let startLevel = startLevelOverride;
        if (startLevel === undefined) {
          if (t <= atkEnd) {
            startLevel = targetPeak * Math.max(0.01, (t - when) / Math.max(0.001, attack));
          } else if (t <= decEnd && sustainLevel < targetPeak) {
            const frac = (t - atkEnd) / Math.max(0.001, decaySec);
            startLevel = targetPeak * Math.pow(sustainLevel / targetPeak, frac);
          } else {
            startLevel = sustainLevel;
          }
        }
        startLevel = Math.max(0.0001, startLevel);
        envGain.gain.setValueAtTime(startLevel, t);
        // Rapid smooth fade reaching <= -80dB well before rel completes, then exact 0.0
        const fadeMid = t + rel * 0.85;
        const fadeEnd = t + rel;
        envGain.gain.exponentialRampToValueAtTime(0.00005, fadeMid);
        envGain.gain.linearRampToValueAtTime(0.0, fadeEnd);

        for (const src of sourcesToStop) {
          try {
            src.stop(fadeEnd + 0.012);
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore if context closed
      }
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Drum Sample Synthesizer (8 Independent Pads + 808 + Perc + Custom)        */
/* -------------------------------------------------------------------------- */

function synthesizeKitDrumVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  voice: DrumLaneVoiceSpec,
  velocity: number,
  pitchSemitones: number,
  when: number,
  trackNode: <T extends AudioNode>(n: T) => T,
  trackSrc: <T extends OscillatorNode | AudioBufferSourceNode>(s: T) => T
): void {
  const sr = ctx.sampleRate || 48000;
  const nyquistSafe = sr * 0.44;
  const vel = Math.max(0.05, Math.min(1, velocity / 127));
  const pitchMul = Math.pow(2, pitchSemitones / 12);
  const voiceGainMul = Math.max(0.1, Math.min(2.8, voice.gain ?? 1));

  // Optional final tone shaping / drive bus before destination
  const outBus = trackNode(ctx.createGain());
  outBus.gain.setValueAtTime(voiceGainMul, when);

  let tailNode: AudioNode = outBus;
  if (voice.drive && voice.drive > 1.05) {
    const shaper = trackNode(ctx.createWaveShaper());
    shaper.curve = getDriveCurve(voice.drive);
    shaper.connect(tailNode);
    tailNode = shaper;
  }
  if (voice.toneLPHz && voice.toneLPHz > 60) {
    const lp = trackNode(ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(nyquistSafe, voice.toneLPHz), when);
    lp.Q.setValueAtTime(0.7, when);
    lp.connect(tailNode);
    tailNode = lp;
  }
  outBus.connect(destination);

  const method = voice.method;

  if (method === 'kick' || method === '808') {
    const is808 = method === '808';
    const len = Math.max(0.06, voice.decaySec ?? (is808 ? 0.58 : 0.16));
    const pDecay = Math.max(0.012, voice.pitchDecaySec ?? (is808 ? 0.11 : 0.045));
    const fStart = Math.max(24, Math.min(nyquistSafe, (voice.startHz ?? (is808 ? 82 : 190)) * pitchMul));
    const fEnd = Math.max(22, Math.min(nyquistSafe, (voice.endHz ?? (is808 ? 39 : 54)) * pitchMul));

    const osc = trackSrc(ctx.createOscillator());
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fStart, when);
    if (is808 && voice.glidePeakHz) {
      const fPeak = Math.max(24, Math.min(nyquistSafe, voice.glidePeakHz * pitchMul));
      osc.frequency.exponentialRampToValueAtTime(fPeak, when + pDecay * 0.38);
      osc.frequency.exponentialRampToValueAtTime(fEnd, when + pDecay);
    } else {
      osc.frequency.exponentialRampToValueAtTime(fEnd, when + pDecay);
    }

    const bodyAmp = trackNode(ctx.createGain());
    const peak = vel * (voice.bodyGain ?? 0.88);
    const atk = Math.max(0.003, voice.attackSec ?? 0.003);
    bodyAmp.gain.setValueAtTime(0.0001, when);
    bodyAmp.gain.linearRampToValueAtTime(peak, when + atk);
    bodyAmp.gain.exponentialRampToValueAtTime(0.0005, when + Math.max(atk + 0.02, len - 0.008));
    bodyAmp.gain.linearRampToValueAtTime(0, when + len);

    osc.connect(bodyAmp);
    bodyAmp.connect(tailNode);
    osc.start(when);
    osc.stop(when + len + 0.02);

    if (voice.harmonicRatio && voice.harmonicGain && voice.harmonicGain > 0.01) {
      const harm = trackSrc(ctx.createOscillator());
      harm.type = 'triangle';
      const ratio = voice.harmonicRatio;
      harm.frequency.setValueAtTime(Math.min(nyquistSafe, fStart * ratio), when);
      if (is808 && voice.glidePeakHz) {
        const fPeak = Math.max(24, Math.min(nyquistSafe, voice.glidePeakHz * pitchMul * ratio));
        harm.frequency.exponentialRampToValueAtTime(fPeak, when + pDecay * 0.38);
        harm.frequency.exponentialRampToValueAtTime(Math.min(nyquistSafe, fEnd * ratio), when + pDecay);
      } else {
        harm.frequency.exponentialRampToValueAtTime(Math.min(nyquistSafe, fEnd * ratio), when + pDecay);
      }
      const hg = trackNode(ctx.createGain());
      const harmLen = is808 ? Math.max(0.08, len * 0.78) : Math.max(0.045, len * 0.42);
      hg.gain.setValueAtTime(0.0001, when);
      hg.gain.linearRampToValueAtTime(vel * voice.harmonicGain, when + atk);
      hg.gain.exponentialRampToValueAtTime(0.0004, when + harmLen);
      hg.gain.linearRampToValueAtTime(0, when + harmLen + 0.008);
      harm.connect(hg);
      hg.connect(tailNode);
      harm.start(when);
      harm.stop(when + len + 0.02);
    }

    if ((voice.noiseGain ?? 0) > 0.01) {
      const thump = trackSrc(ctx.createBufferSource());
      thump.buffer = getSharedNoiseBuffer(ctx);
      const tbp = trackNode(ctx.createBiquadFilter());
      tbp.type = voice.noiseFilterType ?? 'bandpass';
      tbp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.noiseFreqHz ?? 340) * pitchMul), when);
      tbp.Q.setValueAtTime(voice.noiseQ ?? 1.1, when);
      const tg = trackNode(ctx.createGain());
      tg.gain.setValueAtTime(0.0001, when);
      tg.gain.linearRampToValueAtTime(vel * (voice.noiseGain ?? 0.35), when + 0.002);
      tg.gain.exponentialRampToValueAtTime(0.0004, when + Math.min(0.085, len * 0.6));
      tg.gain.linearRampToValueAtTime(0, when + Math.min(0.095, len * 0.65));
      thump.connect(tbp);
      tbp.connect(tg);
      tg.connect(tailNode);
      thump.start(when);
      thump.stop(when + 0.11);
    }

    if (!is808 && (voice.clickGain ?? 0) > 0.01) {
      const click = trackSrc(ctx.createBufferSource());
      click.buffer = getSharedNoiseBuffer(ctx);
      const bp = trackNode(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.clickFreqHz ?? 2800) * pitchMul), when);
      bp.Q.setValueAtTime(voice.clickQ ?? 1.6, when);
      const cg = trackNode(ctx.createGain());
      cg.gain.setValueAtTime(0.0001, when);
      cg.gain.linearRampToValueAtTime(vel * (voice.clickGain ?? 0.3), when + 0.0015);
      cg.gain.exponentialRampToValueAtTime(0.0004, when + 0.015);
      cg.gain.linearRampToValueAtTime(0, when + 0.02);
      click.connect(bp);
      bp.connect(cg);
      cg.connect(tailNode);
      click.start(when);
      click.stop(when + 0.028);
    }
    return;
  }

  if (method === 'snare') {
    const len = Math.max(0.06, voice.decaySec ?? 0.16);
    const pDecay = Math.max(0.015, voice.pitchDecaySec ?? 0.05);
    const shellLen = Math.min(len, 0.12);

    const body = trackSrc(ctx.createOscillator());
    body.type = 'triangle';
    body.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.startHz ?? 210) * pitchMul), when);
    body.frequency.exponentialRampToValueAtTime(Math.max(45, (voice.endHz ?? 130) * pitchMul), when + pDecay);
    const bg = trackNode(ctx.createGain());
    bg.gain.setValueAtTime(0.0001, when);
    bg.gain.linearRampToValueAtTime(vel * (voice.bodyGain ?? 0.5), when + 0.002);
    bg.gain.exponentialRampToValueAtTime(0.0005, when + shellLen - 0.008);
    bg.gain.linearRampToValueAtTime(0, when + shellLen);
    body.connect(bg);
    bg.connect(tailNode);
    body.start(when);
    body.stop(when + shellLen + 0.02);

    const noise = trackSrc(ctx.createBufferSource());
    noise.buffer = getSharedNoiseBuffer(ctx);
    const nf = trackNode(ctx.createBiquadFilter());
    nf.type = voice.noiseFilterType ?? 'highpass';
    nf.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.noiseFreqHz ?? 2000) * pitchMul), when);
    nf.Q.setValueAtTime(voice.noiseQ ?? 1.0, when);
    const ng = trackNode(ctx.createGain());
    ng.gain.setValueAtTime(0.0001, when);
    ng.gain.linearRampToValueAtTime(vel * (voice.noiseGain ?? 0.65), when + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0005, when + len - 0.01);
    ng.gain.linearRampToValueAtTime(0, when + len);
    noise.connect(nf);
    nf.connect(ng);
    ng.connect(tailNode);
    noise.start(when);
    noise.stop(when + len + 0.02);

    if ((voice.clickGain ?? 0) > 0.01) {
      const snap = trackSrc(ctx.createBufferSource());
      snap.buffer = getSharedNoiseBuffer(ctx);
      const sbp = trackNode(ctx.createBiquadFilter());
      sbp.type = 'bandpass';
      sbp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.clickFreqHz ?? 3200) * pitchMul), when);
      sbp.Q.setValueAtTime(voice.clickQ ?? 1.8, when);
      const sg = trackNode(ctx.createGain());
      sg.gain.setValueAtTime(0.0001, when);
      sg.gain.linearRampToValueAtTime(vel * (voice.clickGain ?? 0.22), when + 0.001);
      sg.gain.exponentialRampToValueAtTime(0.0004, when + 0.022);
      sg.gain.linearRampToValueAtTime(0, when + 0.026);
      snap.connect(sbp);
      sbp.connect(sg);
      sg.connect(tailNode);
      snap.start(when);
      snap.stop(when + 0.032);
    }
    return;
  }

  if (method === 'clap') {
    const len = Math.max(0.09, voice.decaySec ?? 0.22);
    const spread = Math.max(0.005, voice.clapSpreadSec ?? 0.011);

    const noise = trackSrc(ctx.createBufferSource());
    noise.buffer = getSharedNoiseBuffer(ctx);
    const bp = trackNode(ctx.createBiquadFilter());
    bp.type = voice.noiseFilterType ?? 'bandpass';
    bp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.noiseFreqHz ?? 1450) * pitchMul), when);
    bp.Q.setValueAtTime(voice.noiseQ ?? 1.4, when);

    const ng = trackNode(ctx.createGain());
    const peak = vel * (voice.noiseGain ?? 0.9);
    ng.gain.setValueAtTime(0.0001, when);
    ng.gain.linearRampToValueAtTime(peak, when + 0.0018);
    ng.gain.exponentialRampToValueAtTime(peak * 0.2, when + spread * 0.85);
    ng.gain.linearRampToValueAtTime(peak * 0.94, when + spread);
    ng.gain.exponentialRampToValueAtTime(peak * 0.22, when + spread * 1.85);
    ng.gain.linearRampToValueAtTime(peak * 0.88, when + spread * 2.0);
    ng.gain.exponentialRampToValueAtTime(peak * 0.25, when + spread * 2.85);
    ng.gain.linearRampToValueAtTime(peak * 0.82, when + spread * 3.0);
    ng.gain.exponentialRampToValueAtTime(0.0005, when + len - 0.01);
    ng.gain.linearRampToValueAtTime(0, when + len);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(tailNode);
    noise.start(when);
    noise.stop(when + len + 0.02);

    if ((voice.clickGain ?? 0) > 0.01) {
      const air = trackSrc(ctx.createBufferSource());
      air.buffer = getSharedNoiseBuffer(ctx);
      const hp = trackNode(ctx.createBiquadFilter());
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.clickFreqHz ?? 3400) * pitchMul), when);
      hp.Q.setValueAtTime(1.1, when);
      const ag = trackNode(ctx.createGain());
      ag.gain.setValueAtTime(0.0001, when);
      ag.gain.linearRampToValueAtTime(vel * (voice.clickGain ?? 0.24), when + 0.002);
      ag.gain.exponentialRampToValueAtTime(0.0004, when + 0.06);
      ag.gain.linearRampToValueAtTime(0, when + 0.07);
      air.connect(hp);
      hp.connect(ag);
      ag.connect(tailNode);
      air.start(when);
      air.stop(when + 0.08);
    }

    if (voice.startHz && voice.bodyGain && voice.bodyGain > 0.01) {
      const palm = trackSrc(ctx.createOscillator());
      palm.type = 'triangle';
      palm.frequency.setValueAtTime(voice.startHz * pitchMul, when);
      palm.frequency.exponentialRampToValueAtTime(Math.max(80, voice.startHz * 0.55 * pitchMul), when + 0.045);
      const pg = trackNode(ctx.createGain());
      pg.gain.setValueAtTime(0.0001, when);
      pg.gain.linearRampToValueAtTime(vel * voice.bodyGain, when + 0.002);
      pg.gain.exponentialRampToValueAtTime(0.0004, when + 0.065);
      pg.gain.linearRampToValueAtTime(0, when + 0.075);
      palm.connect(pg);
      pg.connect(tailNode);
      palm.start(when);
      palm.stop(when + 0.085);
    }
    return;
  }

  if (method === 'hihat' || method === 'openhat') {
    const isOpen = method === 'openhat';
    const len = Math.max(0.025, voice.decaySec ?? (isOpen ? 0.36 : 0.045));
    const metalBus = trackNode(ctx.createGain());
    metalBus.gain.setValueAtTime(1, when);

    const freqs = voice.metalFreqs ?? (isOpen ? [210, 320, 460, 650, 890] : [340, 510, 720, 990, 1380]);
    const perMetal = (voice.metalGain ?? 0.28) / Math.sqrt(Math.max(1, freqs.length));
    for (const f of freqs) {
      const osc = trackSrc(ctx.createOscillator());
      osc.type = 'square';
      osc.frequency.setValueAtTime(Math.min(nyquistSafe, f * pitchMul), when);
      const og = trackNode(ctx.createGain());
      og.gain.setValueAtTime(perMetal, when);
      osc.connect(og);
      og.connect(metalBus);
      osc.start(when);
      osc.stop(when + len + 0.02);
    }

    const noise = trackSrc(ctx.createBufferSource());
    noise.buffer = getSharedNoiseBuffer(ctx);
    const ng = trackNode(ctx.createGain());
    ng.gain.setValueAtTime(voice.noiseGain ?? 0.6, when);
    noise.connect(ng);
    ng.connect(metalBus);
    noise.start(when);
    noise.stop(when + len + 0.02);

    const filt = trackNode(ctx.createBiquadFilter());
    filt.type = voice.noiseFilterType ?? (isOpen ? 'bandpass' : 'highpass');
    filt.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.noiseFreqHz ?? 7600) * pitchMul), when);
    filt.Q.setValueAtTime(voice.noiseQ ?? 1.0, when);

    const amp = trackNode(ctx.createGain());
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(vel * 0.62, when + 0.0018);
    if (isOpen) {
      amp.gain.linearRampToValueAtTime(vel * 0.38, when + len * 0.36);
      amp.gain.exponentialRampToValueAtTime(0.0004, when + len - 0.006);
    } else {
      amp.gain.exponentialRampToValueAtTime(0.0004, when + len - 0.006);
    }
    amp.gain.linearRampToValueAtTime(0, when + len);

    metalBus.connect(filt);
    filt.connect(amp);
    amp.connect(tailNode);
    return;
  }

  if (method === 'sagat') {
    // Shaabi brass finger cymbals: pure ringing inharmonic metallic partials + subtle strike transient
    const len = Math.max(0.045, voice.decaySec ?? 0.088);
    const freqs = voice.metalFreqs ?? [2680, 4190, 6340, 8820];
    const perPart = (voice.metalGain ?? 0.62) / Math.sqrt(Math.max(1, freqs.length));

    freqs.forEach((f, idx) => {
      const osc = trackSrc(ctx.createOscillator());
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(Math.min(nyquistSafe, f * pitchMul), when);
      const pg = trackNode(ctx.createGain());
      const partialDecay = len * (idx < 2 ? 1.0 : 0.78);
      pg.gain.setValueAtTime(0.0001, when);
      pg.gain.linearRampToValueAtTime(vel * perPart, when + 0.0015);
      pg.gain.exponentialRampToValueAtTime(0.0004, when + partialDecay - 0.006);
      pg.gain.linearRampToValueAtTime(0, when + partialDecay);
      osc.connect(pg);
      pg.connect(tailNode);
      osc.start(when);
      osc.stop(when + len + 0.02);
    });

    const clink = trackSrc(ctx.createBufferSource());
    clink.buffer = getSharedNoiseBuffer(ctx);
    const bp = trackNode(ctx.createBiquadFilter());
    bp.type = voice.noiseFilterType ?? 'bandpass';
    bp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.noiseFreqHz ?? 7200) * pitchMul), when);
    bp.Q.setValueAtTime(voice.noiseQ ?? 1.8, when);
    const cg = trackNode(ctx.createGain());
    cg.gain.setValueAtTime(0.0001, when);
    cg.gain.linearRampToValueAtTime(vel * (voice.noiseGain ?? 0.18), when + 0.001);
    cg.gain.exponentialRampToValueAtTime(0.0004, when + 0.016);
    cg.gain.linearRampToValueAtTime(0, when + 0.02);
    clink.connect(bp);
    bp.connect(cg);
    cg.connect(tailNode);
    clink.start(when);
    clink.stop(when + 0.025);
    return;
  }

  if (method === 'darbuka-tak') {
    // High-tension goblet drum rim slap ("Tak"): modal skin modes + woody slap transient
    const len = Math.max(0.055, voice.decaySec ?? 0.095);
    const pDecay = Math.max(0.01, voice.pitchDecaySec ?? 0.018);
    const fStart = Math.min(nyquistSafe, (voice.startHz ?? 680) * pitchMul);
    const fEnd = Math.min(nyquistSafe, (voice.endHz ?? 435) * pitchMul);

    const osc1 = trackSrc(ctx.createOscillator());
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(fStart, when);
    osc1.frequency.exponentialRampToValueAtTime(Math.max(80, fEnd), when + pDecay);

    const g1 = trackNode(ctx.createGain());
    g1.gain.setValueAtTime(0.0001, when);
    g1.gain.linearRampToValueAtTime(vel * (voice.bodyGain ?? 0.74), when + 0.0015);
    g1.gain.exponentialRampToValueAtTime(0.0004, when + len - 0.008);
    g1.gain.linearRampToValueAtTime(0, when + len);
    osc1.connect(g1);
    g1.connect(tailNode);
    osc1.start(when);
    osc1.stop(when + len + 0.02);

    const modeRatio = voice.harmonicRatio ?? 1.54;
    const osc2 = trackSrc(ctx.createOscillator());
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(Math.min(nyquistSafe, fStart * modeRatio), when);
    osc2.frequency.exponentialRampToValueAtTime(Math.min(nyquistSafe, fEnd * modeRatio), when + pDecay);
    const g2 = trackNode(ctx.createGain());
    g2.gain.setValueAtTime(0.0001, when);
    g2.gain.linearRampToValueAtTime(vel * (voice.harmonicGain ?? 0.48), when + 0.0015);
    g2.gain.exponentialRampToValueAtTime(0.0004, when + len * 0.78);
    g2.gain.linearRampToValueAtTime(0, when + len * 0.82);
    osc2.connect(g2);
    g2.connect(tailNode);
    osc2.start(when);
    osc2.stop(when + len + 0.02);

    const slap = trackSrc(ctx.createBufferSource());
    slap.buffer = getSharedNoiseBuffer(ctx);
    const bp = trackNode(ctx.createBiquadFilter());
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.clickFreqHz ?? 2550) * pitchMul), when);
    bp.Q.setValueAtTime(voice.clickQ ?? 2.6, when);
    const sg = trackNode(ctx.createGain());
    sg.gain.setValueAtTime(0.0001, when);
    sg.gain.linearRampToValueAtTime(vel * (voice.clickGain ?? 0.42), when + 0.0012);
    sg.gain.exponentialRampToValueAtTime(0.0004, when + 0.032);
    sg.gain.linearRampToValueAtTime(0, when + 0.038);
    slap.connect(bp);
    bp.connect(sg);
    sg.connect(tailNode);
    slap.start(when);
    slap.stop(when + 0.045);
    return;
  }

  if (method === 'tabla-roll') {
    // Goblet drum "Doum" bend followed by quick finger "Ka" roll bounce
    const len = Math.max(0.11, voice.decaySec ?? 0.185);
    const pDecay = Math.max(0.02, voice.pitchDecaySec ?? 0.048);
    const fStart = Math.max(60, (voice.startHz ?? 175) * pitchMul);
    const fPeak = Math.min(nyquistSafe, (voice.glidePeakHz ?? 245) * pitchMul);
    const fEnd = Math.max(55, (voice.endHz ?? 148) * pitchMul);

    const doum = trackSrc(ctx.createOscillator());
    doum.type = 'sine';
    doum.frequency.setValueAtTime(fStart, when);
    doum.frequency.exponentialRampToValueAtTime(fPeak, when + pDecay * 0.45);
    doum.frequency.exponentialRampToValueAtTime(fEnd, when + pDecay);
    const dg = trackNode(ctx.createGain());
    dg.gain.setValueAtTime(0.0001, when);
    dg.gain.linearRampToValueAtTime(vel * (voice.bodyGain ?? 0.82), when + 0.003);
    dg.gain.exponentialRampToValueAtTime(0.0005, when + len * 0.72);
    dg.gain.linearRampToValueAtTime(0, when + len * 0.76);
    doum.connect(dg);
    dg.connect(tailNode);
    doum.start(when);
    doum.stop(when + len + 0.02);

    // Quick finger roll hit at +rollOffset
    const rollOffset = Math.max(0.028, voice.clapSpreadSec ?? 0.042);
    const rollTime = when + rollOffset;
    const tap = trackSrc(ctx.createOscillator());
    tap.type = 'triangle';
    tap.frequency.setValueAtTime(Math.min(nyquistSafe, fPeak * (voice.harmonicRatio ?? 2.18)), rollTime);
    tap.frequency.exponentialRampToValueAtTime(Math.min(nyquistSafe, fEnd * 1.65), rollTime + 0.032);
    const tg = trackNode(ctx.createGain());
    tg.gain.setValueAtTime(0.0001, rollTime);
    tg.gain.linearRampToValueAtTime(vel * (voice.harmonicGain ?? 0.36), rollTime + 0.002);
    tg.gain.exponentialRampToValueAtTime(0.0004, when + len - 0.008);
    tg.gain.linearRampToValueAtTime(0, when + len);
    tap.connect(tg);
    tg.connect(tailNode);
    tap.start(rollTime);
    tap.stop(when + len + 0.02);

    const skin = trackSrc(ctx.createBufferSource());
    skin.buffer = getSharedNoiseBuffer(ctx);
    const bp = trackNode(ctx.createBiquadFilter());
    bp.type = voice.noiseFilterType ?? 'bandpass';
    bp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.noiseFreqHz ?? 1450) * pitchMul), when);
    bp.Q.setValueAtTime(voice.noiseQ ?? 2.4, when);
    const sg = trackNode(ctx.createGain());
    sg.gain.setValueAtTime(0.0001, when);
    sg.gain.linearRampToValueAtTime(vel * (voice.noiseGain ?? 0.18), when + 0.002);
    sg.gain.exponentialRampToValueAtTime(vel * (voice.noiseGain ?? 0.18) * 0.8, rollTime + 0.003);
    sg.gain.exponentialRampToValueAtTime(0.0004, when + len - 0.01);
    sg.gain.linearRampToValueAtTime(0, when + len);
    skin.connect(bp);
    bp.connect(sg);
    sg.connect(tailNode);
    skin.start(when);
    skin.stop(when + len + 0.02);
    return;
  }

  if (method === 'shaker') {
    // 100% filtered noise cabasa/shaker burst with rhythmic swell
    const len = Math.max(0.045, voice.decaySec ?? 0.082);
    const swell = Math.min(len * 0.45, Math.max(0.014, voice.attackSec ?? 0.02));
    const noise = trackSrc(ctx.createBufferSource());
    noise.buffer = getSharedNoiseBuffer(ctx);
    const bp = trackNode(ctx.createBiquadFilter());
    bp.type = voice.noiseFilterType ?? 'bandpass';
    bp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.noiseFreqHz ?? 4950) * pitchMul), when);
    bp.Q.setValueAtTime(voice.noiseQ ?? 1.15, when);
    const ng = trackNode(ctx.createGain());
    const peak = vel * (voice.noiseGain ?? 0.92);
    ng.gain.setValueAtTime(0.0001, when);
    ng.gain.linearRampToValueAtTime(peak * 0.45, when + swell * 0.45);
    ng.gain.linearRampToValueAtTime(peak, when + swell);
    ng.gain.exponentialRampToValueAtTime(0.0005, when + len - 0.008);
    ng.gain.linearRampToValueAtTime(0, when + len);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(tailNode);
    noise.start(when);
    noise.stop(when + len + 0.02);
    return;
  }

  if (method === 'perc-metal') {
    const len = Math.max(0.045, voice.decaySec ?? 0.092);
    const f1 = Math.min(nyquistSafe, (voice.startHz ?? 560) * pitchMul);
    const f2 = Math.min(nyquistSafe, f1 * (voice.harmonicRatio ?? 1.48));
    const bp = trackNode(ctx.createBiquadFilter());
    bp.type = voice.noiseFilterType ?? 'bandpass';
    bp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.noiseFreqHz ?? 1550) * pitchMul), when);
    bp.Q.setValueAtTime(voice.noiseQ ?? 2.2, when);

    const mg = trackNode(ctx.createGain());
    mg.gain.setValueAtTime(0.0001, when);
    mg.gain.linearRampToValueAtTime(vel * (voice.harmonicGain ?? 0.72), when + 0.0015);
    mg.gain.exponentialRampToValueAtTime(0.0004, when + len - 0.008);
    mg.gain.linearRampToValueAtTime(0, when + len);
    bp.connect(mg);
    mg.connect(tailNode);

    for (const f of [f1, f2]) {
      const osc = trackSrc(ctx.createOscillator());
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, when);
      const og = trackNode(ctx.createGain());
      og.gain.setValueAtTime(0.55, when);
      osc.connect(og);
      og.connect(bp);
      osc.start(when);
      osc.stop(when + len + 0.02);
    }
    return;
  }

  // 'rim-wood' or 'perc-wood'
  const len = Math.max(0.035, voice.decaySec ?? 0.062);
  const fStart = Math.min(nyquistSafe, (voice.startHz ?? 460) * pitchMul);
  const fEnd = Math.min(nyquistSafe, (voice.endHz ?? fStart * 0.85) * pitchMul);
  const body = trackSrc(ctx.createOscillator());
  body.type = 'sine';
  body.frequency.setValueAtTime(fStart, when);
  body.frequency.exponentialRampToValueAtTime(Math.max(80, fEnd), when + Math.min(0.025, len * 0.5));
  const bg = trackNode(ctx.createGain());
  bg.gain.setValueAtTime(0.0001, when);
  bg.gain.linearRampToValueAtTime(vel * (voice.bodyGain ?? 0.6), when + 0.0012);
  bg.gain.exponentialRampToValueAtTime(0.0004, when + len - 0.006);
  bg.gain.linearRampToValueAtTime(0, when + len);
  body.connect(bg);
  bg.connect(tailNode);
  body.start(when);
  body.stop(when + len + 0.02);

  const clickOsc = trackSrc(ctx.createOscillator());
  clickOsc.type = 'triangle';
  clickOsc.frequency.setValueAtTime(
    Math.min(nyquistSafe, (voice.clickFreqHz ?? fStart * (voice.harmonicRatio ?? 2.4)) * pitchMul),
    when
  );
  const bp = trackNode(ctx.createBiquadFilter());
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(Math.min(nyquistSafe, (voice.clickFreqHz ?? 1400) * pitchMul), when);
  bp.Q.setValueAtTime(voice.clickQ ?? 2.6, when);
  const cg = trackNode(ctx.createGain());
  cg.gain.setValueAtTime(0.0001, when);
  cg.gain.linearRampToValueAtTime(vel * (voice.clickGain ?? 0.55), when + 0.001);
  cg.gain.exponentialRampToValueAtTime(0.0004, when + Math.min(0.038, len * 0.72));
  cg.gain.linearRampToValueAtTime(0, when + Math.min(0.044, len * 0.82));
  clickOsc.connect(bp);
  bp.connect(cg);
  cg.connect(tailNode);
  clickOsc.start(when);
  clickOsc.stop(when + len + 0.02);
}

export function synthesizeDrumSample(
  ctx: BaseAudioContext,
  destination: AudioNode,
  sampleType: DrumSampleType,
  velocity: number,
  pitchSemitones: number,
  when: number,
  customBuffer?: AudioBuffer,
  externalNodes?: AudioNode[],
  externalSources?: Array<OscillatorNode | AudioBufferSourceNode>,
  drumVoice?: DrumLaneVoiceSpec
): void {
  const vel = Math.max(0.05, Math.min(1, velocity / 127));
  const pitchMul = Math.pow(2, pitchSemitones / 12);

  const isRealtime = !('startRendering' in ctx);
  const trackNode = <T extends AudioNode>(n: T): T => {
    externalNodes?.push(n);
    if (isRealtime) audioDiagnostics.trackAudioSource(n, 'node');
    return n;
  };
  const trackSrc = <T extends OscillatorNode | AudioBufferSourceNode>(s: T): T => {
    externalSources?.push(s);
    externalNodes?.push(s);
    if (isRealtime) {
      audioDiagnostics.trackAudioSource(s, 'frequency' in s ? 'osc' : 'buffer');
    }
    return s;
  };

  if (sampleType !== 'custom' && drumVoice) {
    synthesizeKitDrumVoice(ctx, destination, drumVoice, velocity, pitchSemitones, when, trackNode, trackSrc);
    return;
  }

  const own = userKitBuffer(sampleType);
  if (own || (sampleType === 'custom' && customBuffer)) {
    const src = trackSrc(ctx.createBufferSource());
    src.buffer = own ?? customBuffer!;
    src.playbackRate.setValueAtTime(pitchMul, when);
    const g = trackNode(ctx.createGain());
    g.gain.setValueAtTime(vel * 0.85, when);
    src.connect(g);
    g.connect(destination);
    src.start(when);
    return;
  }

  if (sampleType === 'kick' || sampleType === '808') {
    const is808 = sampleType === '808';
    const osc = trackSrc(ctx.createOscillator());
    osc.type = 'sine';
    const startF = (is808 ? 118 : 162) * pitchMul;
    const endF = (is808 ? 36 : 45) * pitchMul;
    osc.frequency.setValueAtTime(startF, when);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, endF), when + (is808 ? 0.095 : 0.068));

    const shaper = trackNode(ctx.createWaveShaper());
    shaper.curve = getSoftClipCurve();

    const len = is808 ? 0.56 : 0.28;
    const gain = trackNode(ctx.createGain());
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(vel * 0.78, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0005, when + len - 0.01);
    gain.gain.linearRampToValueAtTime(0, when + len);

    osc.connect(shaper);
    shaper.connect(gain);
    gain.connect(destination);
    osc.start(when);
    osc.stop(when + len + 0.015);

    // Subtle beater click on kick
    if (!is808) {
      const click = trackSrc(ctx.createBufferSource());
      click.buffer = getSharedNoiseBuffer(ctx);
      const bp = trackNode(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 * pitchMul, when);
      bp.Q.setValueAtTime(1.4, when);
      const cg = trackNode(ctx.createGain());
      cg.gain.setValueAtTime(vel * 0.28, when);
      cg.gain.exponentialRampToValueAtTime(0.0005, when + 0.014);
      cg.gain.linearRampToValueAtTime(0, when + 0.018);
      click.connect(bp);
      bp.connect(cg);
      cg.connect(destination);
      click.start(when);
      click.stop(when + 0.025);
    }
    return;
  }

  if (sampleType === 'snare') {
    // 1. Snare drum shell body (195 -> 112 Hz)
    const body = trackSrc(ctx.createOscillator());
    body.type = 'triangle';
    body.frequency.setValueAtTime(205 * pitchMul, when);
    body.frequency.exponentialRampToValueAtTime(112 * pitchMul, when + 0.075);
    const bGain = trackNode(ctx.createGain());
    bGain.gain.setValueAtTime(0.0001, when);
    bGain.gain.linearRampToValueAtTime(vel * 0.52, when + 0.002);
    bGain.gain.exponentialRampToValueAtTime(0.0005, when + 0.11);
    bGain.gain.linearRampToValueAtTime(0, when + 0.12);
    body.connect(bGain);
    bGain.connect(destination);
    body.start(when);
    body.stop(when + 0.13);

    // 2. Snare wire rattle (2100 Hz highpass noise)
    const noise = trackSrc(ctx.createBufferSource());
    noise.buffer = getSharedNoiseBuffer(ctx);
    const hp = trackNode(ctx.createBiquadFilter());
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1850 * pitchMul, when);
    const nGain = trackNode(ctx.createGain());
    nGain.gain.setValueAtTime(0.0001, when);
    nGain.gain.linearRampToValueAtTime(vel * 0.58, when + 0.002);
    nGain.gain.exponentialRampToValueAtTime(0.0005, when + 0.18);
    nGain.gain.linearRampToValueAtTime(0, when + 0.195);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(destination);
    noise.start(when);
    noise.stop(when + 0.21);
    return;
  }

  if (sampleType === 'clap') {
    // Multi-burst hand clap envelope (3 crisp micro-impulses + 1450Hz resonant bandpass tail)
    const noise = trackSrc(ctx.createBufferSource());
    noise.buffer = getSharedNoiseBuffer(ctx);
    const bp = trackNode(ctx.createBiquadFilter());
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450 * pitchMul, when);
    bp.Q.setValueAtTime(1.5, when);

    const nGain = trackNode(ctx.createGain());
    const peak = vel * 0.68;
    nGain.gain.setValueAtTime(0.0001, when);
    nGain.gain.linearRampToValueAtTime(peak, when + 0.002);
    nGain.gain.exponentialRampToValueAtTime(peak * 0.2, when + 0.01);
    nGain.gain.linearRampToValueAtTime(peak * 0.92, when + 0.012);
    nGain.gain.exponentialRampToValueAtTime(peak * 0.22, when + 0.022);
    nGain.gain.linearRampToValueAtTime(peak * 0.85, when + 0.025);
    nGain.gain.exponentialRampToValueAtTime(0.0005, when + 0.23);
    nGain.gain.linearRampToValueAtTime(0, when + 0.245);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(destination);
    noise.start(when);
    noise.stop(when + 0.26);
    return;
  }

  if (sampleType === 'hihat' || sampleType === 'openhat' || sampleType === 'crash') {
    const isCrash = sampleType === 'crash';
    const isOpen = sampleType === 'openhat';
    const decay = isCrash ? 0.85 : isOpen ? 0.36 : 0.048;
    const metalBus = trackNode(ctx.createGain());
    metalBus.gain.setValueAtTime(1, when);

    // Distinct bronze frequency clusters & air ratios per cymbal type
    const freqs = isCrash
      ? [148.0, 224.0, 312.0, 430.0, 560.0, 740.0]
      : isOpen
      ? [195.0, 290.0, 378.0, 512.0, 680.0, 895.0]
      : [318.0, 482.0, 635.0, 895.0, 1180.0, 1590.0];
    for (const f of freqs) {
      const osc = trackSrc(ctx.createOscillator());
      osc.type = 'square';
      osc.frequency.setValueAtTime(f * pitchMul, when);
      const og = trackNode(ctx.createGain());
      og.gain.setValueAtTime(isCrash ? 0.14 : isOpen ? 0.2 : 0.18, when);
      osc.connect(og);
      og.connect(metalBus);
      osc.start(when);
      osc.stop(when + decay + 0.025);
    }

    // Crisp noise air shimmer
    const noise = trackSrc(ctx.createBufferSource());
    noise.buffer = getSharedNoiseBuffer(ctx);
    const ng = trackNode(ctx.createGain());
    ng.gain.setValueAtTime(isCrash ? 0.68 : isOpen ? 0.24 : 0.44, when);
    noise.connect(ng);
    ng.connect(metalBus);
    noise.start(when);
    noise.stop(when + decay + 0.025);

    const hp = trackNode(ctx.createBiquadFilter());
    hp.type = isOpen ? 'bandpass' : 'highpass';
    hp.frequency.setValueAtTime((isCrash ? 3100 : isOpen ? 5200 : 9600) * pitchMul, when);
    if (isOpen) {
      hp.Q.setValueAtTime(1.2, when);
    }

    const gain = trackNode(ctx.createGain());
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(vel * (isCrash ? 0.58 : isOpen ? 0.5 : 0.44), when + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0004, when + decay - 0.01);
    gain.gain.linearRampToValueAtTime(0, when + decay);

    metalBus.connect(hp);
    hp.connect(gain);
    gain.connect(destination);
    return;
  }

  if (sampleType === 'tom') {
    const osc = trackSrc(ctx.createOscillator());
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175 * pitchMul, when);
    osc.frequency.exponentialRampToValueAtTime(72 * pitchMul, when + 0.14);

    const ov = trackSrc(ctx.createOscillator());
    ov.type = 'triangle';
    ov.frequency.setValueAtTime(280 * pitchMul, when);
    ov.frequency.exponentialRampToValueAtTime(118 * pitchMul, when + 0.09);
    const ovG = trackNode(ctx.createGain());
    ovG.gain.setValueAtTime(0.28, when);
    ov.connect(ovG);

    const gain = trackNode(ctx.createGain());
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(vel * 0.72, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0005, when + 0.27);
    gain.gain.linearRampToValueAtTime(0, when + 0.285);

    osc.connect(gain);
    ovG.connect(gain);
    gain.connect(destination);
    osc.start(when);
    ov.start(when);
    osc.stop(when + 0.3);
    ov.stop(when + 0.3);
    return;
  }

  if (sampleType === 'rim') {
    // 808 Rimshot: bright bandpass click + woody resonant pulse
    const osc1 = trackSrc(ctx.createOscillator());
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(1680 * pitchMul, when);
    const osc2 = trackSrc(ctx.createOscillator());
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(485 * pitchMul, when);

    const bp = trackNode(ctx.createBiquadFilter());
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650 * pitchMul, when);
    bp.Q.setValueAtTime(3.2, when);

    const g1 = trackNode(ctx.createGain());
    g1.gain.setValueAtTime(0.0001, when);
    g1.gain.linearRampToValueAtTime(vel * 0.65, when + 0.001);
    g1.gain.exponentialRampToValueAtTime(0.0005, when + 0.032);
    g1.gain.linearRampToValueAtTime(0, when + 0.038);

    const g2 = trackNode(ctx.createGain());
    g2.gain.setValueAtTime(0.0001, when);
    g2.gain.linearRampToValueAtTime(vel * 0.45, when + 0.001);
    g2.gain.exponentialRampToValueAtTime(0.0005, when + 0.055);
    g2.gain.linearRampToValueAtTime(0, when + 0.062);

    osc1.connect(bp);
    bp.connect(g1);
    g1.connect(destination);
    osc2.connect(g2);
    g2.connect(destination);
    osc1.start(when);
    osc2.start(when);
    osc1.stop(when + 0.07);
    osc2.stop(when + 0.07);
    return;
  }

  // 'perc' wood/shaker percussive ping
  const osc = trackSrc(ctx.createOscillator());
  osc.type = 'triangle';
  const baseF = 360 * pitchMul;
  osc.frequency.setValueAtTime(baseF * 1.4, when);
  osc.frequency.exponentialRampToValueAtTime(baseF * 0.72, when + 0.055);
  const g = trackNode(ctx.createGain());
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(vel * 0.54, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0005, when + 0.095);
  g.gain.linearRampToValueAtTime(0, when + 0.105);
  osc.connect(g);
  g.connect(destination);
  osc.start(when);
  osc.stop(when + 0.12);
}

/* -------------------------------------------------------------------------- */
/* Public Engine Trigger & Live Note APIs                                     */
/* -------------------------------------------------------------------------- */

function buildScheduledCleanupHandle(
  nodes: AudioNode[],
  sources: Array<OscillatorNode | AudioBufferSourceNode>,
  gainNode: GainNode,
  startTimeSec: number,
  endTimeSec: number
): ScheduledAudioHandle {
  let disposed = false;
  const disconnectAll = () => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };
  return {
    startTimeSec,
    endTimeSec,
    cancel: (nowSec: number) => {
      if (disposed) return;
      disposed = true;
      const isFuture = startTimeSec > nowSec + 0.002;
      try {
        if (isFuture) {
          gainNode.gain.cancelScheduledValues(nowSec);
          gainNode.gain.setValueAtTime(0, nowSec);
          for (const s of sources) {
            try {
              s.stop(nowSec);
            } catch {
              // ignore
            }
          }
          disconnectAll();
        } else {
          gainNode.gain.cancelScheduledValues(nowSec);
          gainNode.gain.setValueAtTime(Math.max(0.0001, gainNode.gain.value), nowSec);
          gainNode.gain.linearRampToValueAtTime(0, nowSec + 0.012);
          for (const s of sources) {
            try {
              s.stop(nowSec + 0.016);
            } catch {
              // ignore
            }
          }
          if (typeof window !== 'undefined') {
            window.setTimeout(disconnectAll, 24);
          } else {
            disconnectAll();
          }
        }
      } catch {
        disconnectAll();
      }
    },
  };
}

export function scheduleInstrumentNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  instrument: InstrumentId | string,
  midiPitch: number,
  velocity: number,
  when: number,
  durationSec: number,
  timbre?: SynthEngineTrackParams,
  wetDestination?: AudioNode,
  onHandle?: (handle: ScheduledAudioHandle) => void
): void {
  const canonicalId = resolveInstrumentId(instrument);
  const def = getInstrumentDefinition(canonicalId);
  const dur = Math.max(0.05, durationSec);
  const effectiveRelease = Math.max(0.02, Math.min(2.5, timbre?.release ?? def.defaultRelease));
  const overlapCount = voiceManager.registerScheduledOverlap(ctx, when, dur);

  const voice = buildInstrumentVoiceGraph(
    ctx,
    destination,
    canonicalId,
    midiPitch,
    velocity,
    when,
    timbre,
    overlapCount
  );

  if (wetDestination && timbre?.reverbSend && timbre.reverbSend > 0.001) {
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(Math.max(0, Math.min(1, timbre.reverbSend)), when);
    voice.voiceGain.connect(wetGain);
    wetGain.connect(wetDestination);
    voice.nodesToDisconnect.push(wetGain);
  }

  voice.releaseAt(when + dur, effectiveRelease);

  const isRealtime = !('startRendering' in ctx);
  if (isRealtime) {
    const endTimeSec = when + dur + effectiveRelease + 0.03;
    if (onHandle) {
      onHandle(
        buildScheduledCleanupHandle(
          voice.nodesToDisconnect,
          voice.sourcesToStop,
          voice.voiceGain,
          when,
          endTimeSec
        )
      );
    }
    const lastSrc = voice.sourcesToStop[voice.sourcesToStop.length - 1];
    if (lastSrc && typeof lastSrc.addEventListener === 'function') {
      lastSrc.addEventListener(
        'ended',
        () => {
          for (const n of voice.nodesToDisconnect) {
            try {
              n.disconnect();
            } catch {
              // ignore
            }
          }
        },
        { once: true }
      );
    }
  }
}

export function scheduleDrumHit(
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
  const hitGain = ctx.createGain();
  hitGain.gain.setValueAtTime(1, when);
  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), when);
  hitGain.connect(panner);
  panner.connect(destination);

  if (sampleType === 'hihat') {
    voiceManager.applyScheduledChoke(ctx, 'hihat', when, true);
  }

  let target: AudioNode = hitGain;
  const nodes: AudioNode[] = [hitGain, panner];
  const srcs: Array<OscillatorNode | AudioBufferSourceNode> = [];
  if (sampleType === 'openhat') {
    const chokeGain = ctx.createGain();
    chokeGain.gain.setValueAtTime(1, when);
    chokeGain.connect(hitGain);
    voiceManager.applyScheduledChoke(ctx, 'hihat', when, false, chokeGain);
    nodes.push(chokeGain);
    target = chokeGain;
  }

  synthesizeDrumSample(ctx, target, sampleType, velocity, pitchSemitones, when, customBuffer, nodes, srcs, drumVoice);

  const isRealtime = !('startRendering' in ctx);
  if (isRealtime) {
    const own = userKitBuffer(sampleType);
    const durGuess = own
      ? Math.min(8, own.duration / Math.pow(2, pitchSemitones / 12))
      : drumVoice?.decaySec !== undefined
        ? Math.max(0.18, drumVoice.decaySec + 0.06)
        : sampleType === 'crash'
        ? 0.9
        : sampleType === '808'
        ? 0.58
        : sampleType === 'openhat'
        ? 0.4
        : sampleType === 'custom' && customBuffer
        ? Math.min(8, customBuffer.duration)
        : 0.32;
    if (onHandle) {
      onHandle(buildScheduledCleanupHandle(nodes, srcs, hitGain, when, when + durGuess));
    }
    const lastSrc = srcs[srcs.length - 1];
    if (lastSrc && typeof lastSrc.addEventListener === 'function') {
      lastSrc.addEventListener(
        'ended',
        () => {
          for (const n of nodes) {
            try {
              n.disconnect();
            } catch {
              // ignore
            }
          }
        },
        { once: true }
      );
    }
  }
}

export function scheduleDrumKitPreviewHits(
  ctx: BaseAudioContext,
  destination: AudioNode,
  kit: { bpm: number; kitVoiceVersion?: number; lanes: DrumLane[] },
  startWhenSec: number,
  onHandle?: (handle: ScheduledAudioHandle) => void
): { durationSec: number; scheduledCount: number } {
  const bpm = Math.max(40, Math.min(240, kit.bpm || 120));
  const stepSec = 60 / bpm / 4;
  const stepsCount = Math.min(16, kit.lanes[0]?.steps.length || 16);
  const useV2Voices = (kit.kitVoiceVersion ?? 2) >= 2;
  let scheduledCount = 0;

  const previewBus = ctx.createGain();
  previewBus.gain.setValueAtTime(0.92, startWhenSec);
  const limiter = ctx.createWaveShaper();
  limiter.curve = getSoftClipCurve();
  previewBus.connect(limiter);
  limiter.connect(destination);

  for (let step = 0; step < stepsCount; step++) {
    const when = startWhenSec + step * stepSec;
    for (const lane of kit.lanes) {
      if (lane.mute) continue;
      const cell = lane.steps[step];
      if (!cell || !cell.active) continue;
      scheduleDrumHit(
        ctx,
        previewBus,
        lane.sampleType,
        cell.velocity * lane.volume,
        lane.pitch + cell.pitchOffset,
        lane.pan + cell.panOffset,
        when,
        undefined,
        onHandle,
        useV2Voices ? lane.voice : undefined
      );
      scheduledCount += 1;
    }
  }

  return {
    durationSec: stepsCount * stepSec + 0.65,
    scheduledCount,
  };
}

export function startLiveInstrumentNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  voiceKey: string,
  instrument: InstrumentId | string,
  midiPitch: number,
  velocity = 108,
  timbre?: SynthEngineTrackParams,
  isDrumTrack = false,
  wetDestination?: AudioNode
): void {
  const canonicalId = isDrumTrack ? 'drum-kit' : resolveInstrumentId(instrument);
  const def = getInstrumentDefinition(canonicalId);
  const now = ctx.currentTime + 0.004;
  const effectiveRelease = Math.max(0.02, Math.min(2.5, timbre?.release ?? def.defaultRelease));

  // If drum kit / drum track, dispatch the corresponding drum pad immediately
  if (canonicalId === 'drum-kit' || def.synthMethod === 'drum-kit') {
    const pad = resolveDrumPadForMidi(midiPitch);
    const padGain = ctx.createGain();
    const initialVol = timbre?.volume !== undefined ? Math.max(0, Math.min(1.6, timbre.volume)) : 1.0;
    padGain.gain.setValueAtTime(initialVol, now);
    padGain.connect(destination);

    let wetGain: GainNode | null = null;
    if (wetDestination) {
      wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(Math.max(0, Math.min(1, timbre?.reverbSend ?? 0)), now);
      padGain.connect(wetGain);
      wetGain.connect(wetDestination);
    }

    if (pad.sampleType === 'hihat') {
      voiceManager.chokeLiveGroup('hihat');
      voiceManager.applyScheduledChoke(ctx, 'hihat', now, true);
    } else if (pad.sampleType === 'openhat') {
      voiceManager.applyScheduledChoke(ctx, 'hihat', now, false, padGain);
    }

    const nodes: AudioNode[] = wetGain ? [padGain, wetGain] : [padGain];
    const srcs: Array<OscillatorNode | AudioBufferSourceNode> = [];
    synthesizeDrumSample(ctx, padGain, pad.sampleType, velocity, 0, now, undefined, nodes, srcs);

    let released = false;
    const cleanupDelayMs = (pad.sampleType === 'crash' ? 950 : pad.sampleType === 'openhat' ? 450 : 350);
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => {
            voiceManager.unregisterLiveVoice(voiceKey);
            for (const n of nodes) {
              try {
                n.disconnect();
              } catch {
                // ignore
              }
            }
          }, cleanupDelayMs)
        : null;

    voiceManager.registerLiveVoice(
      {
        voiceKey,
        instrumentId: canonicalId,
        chokeGroup: pad.chokeGroup,
        startedAt: now,
        isDrums: true,
        updateParams: ({ volume, reverbSend }) => {
          const t = ctx.currentTime;
          if (volume !== undefined) {
            padGain.gain.setTargetAtTime(Math.max(0, Math.min(1.6, volume)), t, 0.015);
          }
          if (wetGain && reverbSend !== undefined) {
            wetGain.gain.setTargetAtTime(Math.max(0, Math.min(1, reverbSend)), t, 0.02);
          }
        },
        release: (immediateFadeSec) => {
          if (released) return;
          released = true;
          if (timer !== null && typeof window !== 'undefined') window.clearTimeout(timer);
          if (immediateFadeSec === undefined) {
            // Drum pads naturally decay on keyup unless stolen/choked/stopped globally!
            return;
          }
          const t = ctx.currentTime;
          const fade = Math.max(0.01, immediateFadeSec);
          try {
            padGain.gain.cancelScheduledValues(t);
            padGain.gain.setValueAtTime(Math.max(0.0001, padGain.gain.value), t);
            padGain.gain.linearRampToValueAtTime(0, t + fade);
            for (const s of srcs) {
              try {
                s.stop(t + fade + 0.01);
              } catch {
                // ignore
              }
            }
          } catch {
            // ignore
          }
          if (typeof window !== 'undefined') {
            window.setTimeout(() => {
              for (const n of nodes) {
                try {
                  n.disconnect();
                } catch {
                  // ignore
                }
              }
            }, (fade + 0.05) * 1000);
          }
        },
      },
      def.maxPolyphony
    );
    return;
  }

  const liveCount = Math.max(1, voiceManager.getActiveVoiceCount() + 1);
  const voice = buildInstrumentVoiceGraph(
    ctx,
    destination,
    canonicalId,
    midiPitch,
    velocity,
    now,
    timbre,
    Math.min(6, liveCount)
  );

  let wetGain: GainNode | null = null;
  if (wetDestination) {
    wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(Math.max(0, Math.min(1, timbre?.reverbSend ?? 0)), now);
    voice.voiceGain.connect(wetGain);
    wetGain.connect(wetDestination);
    voice.nodesToDisconnect.push(wetGain);
  }

  let released = false;
  let cleanupTimer: number | null = null;

  voiceManager.registerLiveVoice(
    {
      voiceKey,
      instrumentId: canonicalId,
      startedAt: now,
      updateParams: ({ volume, cutoffHz, reverbSend }) => {
        const t = ctx.currentTime;
        if (volume !== undefined) {
          voice.voiceGain.gain.setTargetAtTime(Math.max(0, Math.min(1.6, volume)), t, 0.015);
        }
        if (cutoffHz !== undefined) {
          const sr = ctx.sampleRate || 48000;
          const targetHz = Math.max(45, Math.min(sr * 0.45, cutoffHz * voice.cutoffVelScale));
          voice.mainFilter.frequency.setTargetAtTime(targetHz, t, 0.018);
        }
        if (wetGain && reverbSend !== undefined) {
          wetGain.gain.setTargetAtTime(Math.max(0, Math.min(1, reverbSend)), t, 0.02);
        }
      },
      release: (immediateFadeSec) => {
        if (released) return;
        released = true;
        const rel = immediateFadeSec ?? effectiveRelease;
        const t = Math.max(now + 0.004, ctx.currentTime);
        voice.releaseAt(t, rel);
        if (typeof window !== 'undefined') {
          cleanupTimer = window.setTimeout(() => {
            if (cleanupTimer !== null) {
              window.clearTimeout(cleanupTimer);
              cleanupTimer = null;
            }
            for (const n of voice.nodesToDisconnect) {
              try {
                n.disconnect();
              } catch {
                // ignore
              }
            }
          }, (rel + 0.12) * 1000);
        }
      },
    },
    def.maxPolyphony
  );
}

export { DRUM_SAMPLER_PADS };
