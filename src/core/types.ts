import type { ScaleId } from './musicTheory';
export type Language = 'en' | 'ar';

export type WorkspaceView =
  | 'playlist'
  | 'sequencer'
  | 'pianoroll'
  | 'mixer'
  | 'vocals'
  | 'library'
  | 'samples'
  | 'instruments'
  | 'effects'
  | 'mastering'
  | 'settings';

export type TrackType = 'audio' | 'midi' | 'drum' | 'automation';

export type BusId = 'drums' | 'vocals' | 'guitars' | 'fx' | 'music';

export type QuantizeGrid = '1/4' | '1/8' | '1/16' | '1/32' | 'off';

export type InstrumentCategory =
  | 'keys'
  | 'strings'
  | 'eastern'
  | 'winds'
  | 'brass'
  | 'mallets'
  | 'percussion'
  | 'synths';

export type InstrumentKind = 'pitched' | 'semi-pitched' | 'unpitched';

export type SynthMethod =
  | 'piano-inharmonic'
  | 'fm'
  | 'karplus'
  | 'organ-additive'
  | 'formant-wind'
  | 'formant-brass'
  | 'bowed-strings'
  | 'drum-kit'
  | 'percussion-membrane'
  | 'percussion-metal'
  | 'subtractive-synth'
  | 'choir-formant'
  | 'theremin';

export type LegacyInstrumentId =
  | 'piano'
  | 'synth'
  | '808'
  | 'guitar'
  | 'strings'
  | 'pads'
  | 'bells'
  | 'orchestral'
  | 'drum-sampler';

export type CanonicalInstrumentId =
  // Keys (10)
  | 'grand-piano'
  | 'electric-piano'
  | 'wurlitzer'
  | 'hammond-organ'
  | 'pipe-organ'
  | 'harpsichord'
  | 'clavichord'
  | 'celesta'
  | 'accordion'
  | 'harmonium'
  // Strings (12)
  | 'violin'
  | 'viola'
  | 'cello'
  | 'double-bass'
  | 'string-ensemble'
  | 'harp'
  | 'acoustic-guitar'
  | 'nylon-guitar'
  | 'electric-guitar'
  | 'banjo'
  | 'ukulele'
  | 'electric-bass'
  // Eastern (9 including preserved plucks)
  | 'oud'
  | 'qanun'
  | 'buzuq'
  | 'santur'
  | 'mandolin'
  | 'ney'
  | 'mizmar'
  | 'tabla'
  | 'darbuka'
  | 'daf'
  | 'riq'
  | 'plucks'
  // Winds (6)
  | 'flute'
  | 'clarinet'
  | 'oboe'
  | 'bassoon'
  | 'saxophone'
  | 'bagpipes'
  // Brass (5)
  | 'trumpet'
  | 'trombone'
  | 'french-horn'
  | 'tuba'
  | 'brass-section'
  // Mallets (6)
  | 'xylophone'
  | 'marimba'
  | 'vibraphone'
  | 'glockenspiel'
  | 'tubular-bells'
  | 'kalimba'
  // Percussion (6)
  | 'drum-kit'
  | 'timpani'
  | 'congas'
  | 'cymbals'
  | 'triangle'
  | 'gong'
  // Synths (12 including preserved bass)
  | 'analog-lead'
  | 'super-saw'
  | 'pluck'
  | 'warm-pad'
  | 'velvet-pad'
  | '808-sub'
  | 'sub-bass'
  | 'bass'
  | 'fm-bell'
  | 'arp'
  | 'theremin'
  | 'choir';

export type InstrumentId = CanonicalInstrumentId | LegacyInstrumentId;

export type DrumSampleType =
  | 'kick'
  | 'snare'
  | 'hihat'
  | 'clap'
  | 'openhat'
  | 'tom'
  | 'rim'
  | 'crash'
  | '808'
  | 'perc'
  | 'custom';

export type EffectType =
  | 'beat-repeat'
  | 'trance-gate'
  | 'volume-shaper'
  | 'aura-dc'
  | 'aura-amp'
  | 'aura-splitter'
  | 'aura-utility'
  | 'detune'
  | 'harmonizer'
  | 'repsycho'
  | 'shepard'
  | 'sub-bass'
  | 'pitch-tracker'
  | 'dc-offset'
  | 'simple-amp'
  | 'splitter'
  | 'utility'
  | 'ambience'
  | 'dub-delay'
  | 'auto-pan'
  | 'freq-mod'
  | 'freq-shifter'
  | 'hx-dimension'
  | 'leslie'
  | 'ring-mod'
  | 'tz-flanger'
  | 'tremolo'
  | 'bitcrusher'
  | 'decimator'
  | 'degrade'
  | 'dither'
  | 'hx-bitcrusher'
  | 'vinyl'
  | 'pro-clipper'
  | 'pro-comp'
  | 'ott'
  | 'sidechain'
  | 'exciter'
  | 'guitar-amp'
  | 'megaphone'
  | 'overdrive'
  | 'wave-shaper'
  | 'eq-5'
  | 'eq-8'
  | 'biquad-filter'
  | 'multi-filter'
  | 'formant-filter'
  | 'lp-hp'
  | 'auto-filter'
  | 'resonant-filter'
  | 'wahwah'
  | 'mb-distortion'
  | 'parametric-eq'
  | 'graphic-eq'
  | 'compressor'
  | 'multiband-comp'
  | 'limiter'
  | 'gate'
  | 'expander'
  | 'de-esser'
  | 'transient-shaper'
  | 'saturation'
  | 'distortion'
  | 'clipper'
  | 'reverb'
  | 'delay'
  | 'ping-pong-delay'
  | 'chorus'
  | 'flanger'
  | 'phaser'
  | 'stereo-widener'
  | 'stereo-imager'
  | 'pitch-correction'
  | 'auto-pitch'
  | 'pitch-shifter'
  | 'formant-shifter'
  | 'doubler'
  | 'vocal-enhancer'
  | 'autotune';

export type EffectCategory =
  | 'eq'
  | 'dynamics'
  | 'time'
  | 'modulation'
  | 'vocal'
  | 'distortion';

export interface EffectParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
}

export interface EffectCatalogEntry {
  type: EffectType;
  name: string;
  nameAr: string;
  category: EffectCategory;
  params: EffectParamDef[];
}

export interface EffectInstance {
  id: string;
  type: EffectType;
  name: string;
  enabled: boolean;
  params: Record<string, number>;
  activeSlot?: 'A' | 'B';
  slotA?: Record<string, number>;
  slotB?: Record<string, number>;
}

export interface MidiNote {
  id: string;
  pitch: number;
  startBeat: number;
  durationBeats: number;
  velocity: number;
  /** Fine pitch above `pitch` in cents; 50 is a quarter tone (maqam notes). */
  cents?: number;
}

export interface AutomationPoint {
  id: string;
  beat: number;
  value: number;
}

export interface StepCell {
  active: boolean;
  velocity: number;
  pitchOffset: number;
  panOffset: number;
  probability: number;
  flam: boolean;
  rollCount: number;
  /** Extra semitone intervals played together with the step. */
  chord?: number[];
}

export type DrumVoiceMethod =
  | 'kick'
  | '808'
  | 'snare'
  | 'clap'
  | 'hihat'
  | 'openhat'
  | 'rim-wood'
  | 'perc-wood'
  | 'perc-metal'
  | 'darbuka-tak'
  | 'tabla-roll'
  | 'sagat'
  | 'shaker';

export interface DrumLaneVoiceSpec {
  method: DrumVoiceMethod;
  startHz?: number;
  endHz?: number;
  glidePeakHz?: number;
  pitchDecaySec?: number;
  attackSec?: number;
  decaySec?: number;
  bodyGain?: number;
  clickFreqHz?: number;
  clickQ?: number;
  clickGain?: number;
  noiseFilterType?: BiquadFilterType;
  noiseFreqHz?: number;
  noiseQ?: number;
  noiseGain?: number;
  harmonicRatio?: number;
  harmonicGain?: number;
  drive?: number;
  toneLPHz?: number;
  metalFreqs?: number[];
  metalGain?: number;
  clapSpreadSec?: number;
  gain?: number;
}

export interface DrumLane {
  id: string;
  name: string;
  sampleType: DrumSampleType;
  mute: boolean;
  solo: boolean;
  volume: number;
  pan: number;
  pitch: number;
  customAudioId?: string;
  voice?: DrumLaneVoiceSpec;
  steps: StepCell[];
}

export interface Pattern {
  id: string;
  name: string;
  stepsCount: 16 | 32 | 64;
  lanes: DrumLane[];
  kitId?: string;
  kitVoiceVersion?: number;
  isAiGenerated?: boolean;
  aiBeatGenId?: string;
  aiBeatNumber?: number;
}

export interface VocalTake {
  id: string;
  name: string;
  createdAt: number;
  durationSec: number;
  startBeat: number;
  audioAssetId: string;
  waveformPeaks: number[];
}

export interface CompRegion {
  id: string;
  takeId: string;
  startSec: number;
  endSec: number;
}

export interface Clip {
  id: string;
  trackId: string;
  name: string;
  type: 'midi' | 'audio' | 'pattern' | 'automation';
  startBeat: number;
  durationBeats: number;
  color: string;
  notes?: MidiNote[];
  patternId?: string;
  audioAssetId?: string;
  audioStartOffsetSec?: number;
  /** Per-clip sound settings for audio clips. */
  gain?: number;
  pan?: number;
  speed?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  waveformPeaks?: number[];
  automationTarget?: 'volume' | 'pan';
  automationPoints?: AutomationPoint[];
  isAiGenerated?: boolean;
  aiBeatGenId?: string;
  aiBeatNumber?: number;
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  color: string;
  instrument: InstrumentId;
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  armed: boolean;
  inputGain: number;
  directMonitor: boolean;
  sendReverb: number;
  sendDelay: number;
  busTarget: BusId | 'master';
  synthCutoff?: number;
  synthAttack?: number;
  synthRelease?: number;
  synthDetune?: number;
  effects: EffectInstance[];
  takes: VocalTake[];
  compRegions: CompRegion[];
  isAiGenerated?: boolean;
  aiBeatGenId?: string;
}

export interface InstrumentControlSettings {
  volume?: number;
  attack?: number;
  release?: number;
  cutoff?: number;
  reverbSend?: number;
  toneA?: number;
  toneB?: number;
}

export interface ProjectState {
  id: string;
  name: string;
  genre?: string;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  timeSignature: [number, number];
  sampleRate: 44100 | 48000 | 96000;
  bitDepth: 16 | 24;
  swing: number;
  quantize: QuantizeGrid;
  snapToGrid: boolean;
  loopEnabled: boolean;
  loopStartBeat: number;
  loopEndBeat: number;
  metronomeEnabled: boolean;
  punchEnabled: boolean;
  punchInBeat: number;
  punchOutBeat: number;
  selectedTrackId: string;
  selectedClipId: string | null;
  activePatternId: string;
  masterVolume: number;
  masterEffects: EffectInstance[];
  busVolumes?: Record<BusId, number>;
  busMutes?: Record<BusId, boolean>;
  busSolos?: Record<BusId, boolean>;
  busEffects?: Record<BusId, EffectInstance[]>;
  collapsedBusGroups?: Partial<Record<BusId, boolean>>;
  sendReverbVolume?: number;
  sendReverbDecay: number;
  sendDelayVolume?: number;
  sendDelayTimeBeats: number;
  sendDelayFeedback: number;
  instrumentSettings?: Partial<Record<CanonicalInstrumentId, InstrumentControlSettings>>;
  tracks: Track[];
  clips: Clip[];
  patterns: Pattern[];
}

export type AudioAssetStatus = 'ready' | 'loading' | 'missing' | 'error';

export type TempoConfidenceLevel = 'high' | 'medium' | 'low';

export interface TempoCandidate {
  bpm: number;
  score: number;
  relation: 'primary' | 'half' | 'double' | 'alternate';
}

export interface TempoDetectionResult {
  bpm: number | null;
  confidence: TempoConfidenceLevel;
  confidenceScore: number;
  uncertain: boolean;
  candidates: TempoCandidate[];
  tempoChanges: boolean;
  firstBeatOffsetSec: number;
  durationSec: number;
  shortTrack: boolean;
  analyzedAt: number;
  analysisMs?: number;
  algorithmVersion: number;
}

export interface AudioAssetRecord {
  id: string;
  name: string;
  sampleRate: number;
  channels: Float32Array[];
  durationSec: number;
  peaks: number[];
  createdAt: number;
  storageVersion?: number;
  fileName?: string;
  mimeType?: string;
  encodedBytes?: ArrayBuffer;
  encodedByteLength?: number;
  channelCount?: number;
  status?: AudioAssetStatus;
  errorMessage?: string;
  tempoAnalysis?: TempoDetectionResult;
}

export interface UserPresetRecord {
  id: string;
  name: string;
  kind: 'effects' | 'master' | 'vocal';
  effects: EffectInstance[];
  createdAt: number;
}

// ---------------------------------------------------------------------------
// AI studio types (type definitions only; nothing here runs)
// ---------------------------------------------------------------------------

export type AIMode = 'auto' | 'online' | 'offline';
export type AILanguagePreference = 'app' | 'en' | 'ar';
export type AIToolId = 'beat' | 'assistant' | 'audio' | 'ping';
export type AIProviderId = 'local-engine' | 'gemini-free';
export type AIErrorCode =
  | 'blocked' | 'cancelled' | 'forbidden' | 'invalid' | 'invalid_key'
  | 'offline' | 'quota' | 'rate_limit' | 'timeout' | 'unavailable' | 'unknown';

export type ValidationResult<T = any> =
  | { ok: true; data: T; errors?: string[] }
  | { ok: false; errors: string[]; data?: undefined };

export interface AIRequestLogEntry {
  id: string;
  ts: number;
  tool: AIToolId;
  mode: AIMode;
  status: 'ok' | 'error' | 'fallback' | 'cancelled';
  latencyMs: number;
  validationErrors: string | null;
  errorCode: AIErrorCode | null;
}

export interface AISettingsState {
  mode: AIMode;
  language: AILanguagePreference;
  creativity: number;
  dailyDate: string;
  dailyCounts: Record<AIToolId, number>;
  lastQuotaError: string | null;
  lastQuotaErrorAt: number | null;
}

export interface AIProviderInfo {
  id: AIProviderId;
  name: string;
  nameAr: string;
  modelLabel: string;
  costBadge: string;
  costBadgeAr: string;
  description: string;
  descriptionAr: string;
  offlineCapable: boolean;
}

export type BeatGenre =
  | 'old-school-boombap' | 'boombap' | '90s-hip-hop' | 'east-coast' | 'west-coast'
  | 'trap' | 'drill' | 'egyptian-trap' | 'mahraganat' | 'shaabi' | 'lofi' | 'house'
  | 'rnb' | 'pop' | 'reggaeton' | 'afrobeat' | 'khaleeji';
export type BeatMood =
  | 'dark'
  | 'sad'
  | 'energetic'
  | 'chill'
  | 'epic'
  | 'happy'
  | 'romantic'
  | 'mysterious'
  | 'aggressive'
  | 'dreamy';
export type BeatRhythmStyle = 'straight' | 'bounce' | 'syncopated' | 'maqsoum' | 'halftime';
export type BeatLayerKind = 'drums' | 'bass' | 'melody' | 'chords' | 'counterMelody' | 'arpeggio';

export interface BeatGenConfig {
  genre: BeatGenre;
  bpm: number;
  keyRoot: number;
  scaleId: ScaleId;
  mood: BeatMood;
  energy: number;
  swing: number;
  complexity: number;
  rhythmStyle: BeatRhythmStyle;
  bars: number;
  layers: Record<BeatLayerKind, boolean>;
  lockedParts?: Partial<Record<BeatLayerKind, boolean>>;
  seed?: number;
  prompt?: string;
}

export type BeatFieldOverrideKey = keyof BeatGenConfig;
export type BeatFieldOverrides = Partial<Record<BeatFieldOverrideKey, boolean>>;

export interface GeneratedBeatResult {
  config: BeatGenConfig;
  pattern: Pattern;
  tracks: {
    bassNotes: MidiNote[];
    melodyNotes: MidiNote[];
    chordNotes: MidiNote[];
    counterMelodyNotes: MidiNote[];
    arpeggioNotes: MidiNote[];
  };
  instruments: any;
  seed: number;
  source: string;
  sourceLabel: string;
  promptMatchStatus?: any;
  interpretedSpec?: string;
  requestId?: string;
  fallbackReason?: string;
  unmatchedNotice?: string;
  conflictNote?: string;
  modelId?: string;
  modelDisagreementNote?: string;
  /** Requested full-song length; the loop is arranged to fill it. */
  songSeconds?: number;
}

export type AIProposalAction =
  | { kind: 'set-bpm'; bpm: number }
  | { kind: 'add-beat-arrangement'; beat: GeneratedBeatResult; replaceExistingPattern: boolean }
  | {
      kind: 'add-midi-layer';
      trackName: string;
      instrument: any;
      busTarget: BusId;
      notes: MidiNote[];
      color: string;
    }
  | {
      kind: 'update-track-effects';
      trackId: string;
      trackName: string;
      effects: EffectInstance[];
      volume?: number;
      pan?: number;
    }
  | { kind: 'update-master-effects'; effects: EffectInstance[]; masterVolume?: number }
  | { kind: 'update-mixer'; changes: any[] };

export interface AIProposal {
  id: string;
  status: 'pending' | 'applied' | 'rejected';
  provider: AIProviderId;
  source: string;
  modelLabel: string;
  title: string;
  titleAr: string;
  summary: string;
  summaryAr: string;
  tips: string[];
  tipsAr: string[];
  actions: AIProposalAction[];
  editableConfig?: BeatGenConfig;
}

export interface AIChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  streaming?: boolean;
  cancelled?: boolean;
  modelId?: string;
  source?: string;
  sourceLabel?: string;
  proposal?: AIProposal;
}

export interface AITask {
  id: string;
  title: string;
  titleAr: string;
  category: 'beat' | 'assistant' | 'audio' | 'mix' | 'master' | 'vocal';
  provider: AIProviderId;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  createdAt: number;
  error?: string;
}

export interface AIProjectContextSnapshot {
  bpm: number;
  timeSignature: [number, number];
  trackCount: number;
  totalMidiNotes: number;
  hasAudioTakes: boolean;
  estimatedRoot: number;
  estimatedScaleId: ScaleId;
  trackNames: string[];
  tracks: Array<{
    id: string;
    name: string;
    type: TrackType;
    instrument: string;
    busTarget: BusId | 'master';
    volume: number;
    pan: number;
    mute: boolean;
    solo: boolean;
    effectTypes: EffectType[];
  }>;
  masterVolume: number;
  masterEffectTypes: EffectType[];
  patternNames: string[];
  detectedChords: any;
  genre?: string;
}

export interface AIChordSegment {
  symbol: string;
  root: number;
  startSec: number;
  endSec: number;
}

export interface AIAudioAnalysisResult {
  bpm: number | null;
  tempo: TempoDetectionResult;
  keyRoot: number;
  keyScaleId: ScaleId;
  keyLabel: string;
  keyConfidence: number;
  dynamicRangeDb: number;
  peakDb: number;
  lufs: number;
  shortTermLufs?: number | null;
  truePeakDb?: number | null;
  dcOffset?: number | null;
  clippedSamples?: number | null;
  chords: AIChordSegment[];
  transcribedNotes: MidiNote[];
}

export interface AIAudioExplainResult {
  summary: string;
  actions: any[];
  warnings: string[];
  source: string;
  sourceLabel: string;
  fallbackReason?: string;
  modelId?: string;
}

export interface AIMixMetrics {
  lufs: number;
  shortTermLufs?: number | null;
  momentaryLufs?: number | null;
  peakDb: number;
  truePeakDb?: number | null;
  dcOffset?: number | null;
  clippedSamples?: number | null;
  rmsDb: number;
  crestFactorDb: number;
  subDb: number;
  lowBassDb: number;
  midDb: number;
  highDb: number;
  stereoWidthPct: number;
  stereoCorrelation: number;
}

export interface AIMixIssue {
  id: string;
  severity: 'critical' | 'warn' | 'good';
  issue: string;
  issueAr: string;
  cause: string;
  causeAr: string;
  solution: string;
  solutionAr: string;
  trackId?: string;
}

export interface AIMixTrackAdjustment {
  trackId: string;
  volume?: number;
  pan?: number;
  eqPatch?: any;
  addCompressor?: boolean;
}

export interface AIMixReport {
  masterMetrics: AIMixMetrics;
  vocalLevelDb: number | null;
  beatLevelDb: number | null;
  issues: AIMixIssue[];
  adjustments: AIMixTrackAdjustment[];
  masterEffects: EffectInstance[];
}

export interface AIMasterReport {
  summary: string;
  summaryAr: string;
  currentMetrics: AIMixMetrics;
  targetLufs: number;
  targetCeilingDb: number;
  recommendedExport: { sampleRate: 44100 | 48000 | 96000; bitDepth: 16 | 24 };
  masterEffects: EffectInstance[];
  masterVolume?: number;
}

export interface AIVocalPitchStats {
  averageHz: number;
  minHz: number;
  maxHz: number;
  stabilityPct: number;
  inScalePct: number;
  detected: boolean;
}

export interface AIVocalOptions {
  autoTuneEnabled: boolean;
  autoTuneAmount: number;
  scaleRoot: number;
  scaleId: ScaleId;
  noiseRemovalEnabled: boolean;
  noiseThresholdDb: number;
  vocalCleanEnabled: boolean;
  deEsserEnabled: boolean;
  deEssAmount: number;
  enhanceEnabled: boolean;
  enhanceAmount: number;
  doublerEnabled: boolean;
  doublerWidth: number;
  harmonyEnabled: boolean;
  harmonyInterval: 'third' | 'fifth' | 'third-and-fifth';
  adlibsEnabled: boolean;
  timingCorrectionEnabled: boolean;
  timingStrength: number;
}
