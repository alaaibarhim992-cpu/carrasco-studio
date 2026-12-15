import { ScaleId } from '../musicTheory';
import {
  BusId,
  EffectInstance,
  InstrumentId,
  MidiNote,
  Pattern,
  TempoDetectionResult,
} from '../types';

export type AIProviderId = 'local-engine' | 'gemini-free';

export type AIMode = 'auto' | 'online' | 'offline';
export type AILanguagePreference = 'app' | 'en' | 'ar';
export type AIToolId = 'beat' | 'assistant' | 'audio' | 'ping';

export type AIErrorCode =
  | 'offline'
  | 'invalid_key'
  | 'quota'
  | 'rate_limit'
  | 'timeout'
  | 'blocked'
  | 'invalid'
  | 'unavailable'
  | 'forbidden'
  | 'cancelled'
  | 'unknown';

export type AIResultSource =
  | 'online-ai'
  | 'online-ai-varied'
  | 'offline-generator'
  | 'offline-fallback';

export interface AISettingsState {
  mode: AIMode;
  language: AILanguagePreference;
  creativity: number;
  dailyDate: string;
  dailyCounts: Record<AIToolId, number>;
  lastQuotaError: string | null;
  lastQuotaErrorAt: number | null;
}

export interface AIRequestLogEntry {
  id: string;
  ts: number;
  tool: AIToolId;
  mode: 'online' | 'offline';
  status: 'ok' | 'error' | 'fallback' | 'cancelled';
  latencyMs: number;
  validationErrors: string | null;
  errorCode: AIErrorCode | null;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: string[] };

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

export type AITaskCategory = 'assistant' | 'beat' | 'vocal' | 'mix' | 'master' | 'analysis';
export type AITaskStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface AITask {
  id: string;
  title: string;
  titleAr: string;
  category: AITaskCategory;
  provider: AIProviderId;
  status: AITaskStatus;
  progress: number;
  createdAt: number;
  error?: string;
}

export type BeatGenre =
  | 'old-school-boombap'
  | '90s-hip-hop'
  | 'east-coast'
  | 'west-coast'
  | 'trap'
  | 'drill'
  | 'egyptian-trap'
  | 'mahraganat'
  | 'shaabi'
  | 'lofi'
  | 'house'
  | 'rnb'
  | 'pop'
  | 'reggaeton'
  | 'afrobeat'
  | 'khaleeji'
  | 'boombap';

export type BeatMood = 'dark' | 'sad' | 'energetic' | 'chill' | 'epic';

export type BeatRhythmStyle = 'straight' | 'bounce' | 'syncopated' | 'maqsoum' | 'halftime';

export type BeatLayerKind =
  | 'drums'
  | 'bass'
  | 'melody'
  | 'chords'
  | 'counterMelody'
  | 'arpeggio';

export interface BeatGenConfig {
  genre: BeatGenre;
  bpm: number;
  keyRoot: number;
  scaleId: ScaleId;
  mood: BeatMood;
  energy: number;
  rhythmStyle: BeatRhythmStyle;
  bars: number;
  swing?: number;
  complexity?: number;
  seed?: number;
  lockedParts?: Partial<Record<BeatLayerKind, boolean>>;
  layers: Record<BeatLayerKind, boolean>;
}

export type BeatFieldOverrideKey =
  | 'genre'
  | 'bpm'
  | 'keyRoot'
  | 'scaleId'
  | 'mood'
  | 'bars'
  | 'rhythmStyle';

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
  instruments: {
    melody: InstrumentId;
    chords: InstrumentId;
    bass: InstrumentId;
    counter: InstrumentId;
    arp: InstrumentId;
  };
  seed?: number;
  requestId?: string;
  source?: AIResultSource;
  sourceLabel?: string;
  modelId?: string;
  fallbackReason?: string;
  promptMatchStatus?: 'exact' | 'inferred' | 'fallback-closest';
  interpretedSpec?: string;
  unmatchedNotice?: string;
  conflictNote?: string;
  modelDisagreementNote?: string;
}

export type AIProposalAction =
  | { kind: 'set-bpm'; bpm: number }
  | { kind: 'add-beat-arrangement'; beat: GeneratedBeatResult; replaceExistingPattern: boolean }
  | {
      kind: 'add-midi-layer';
      trackName: string;
      instrument: InstrumentId;
      busTarget: BusId;
      notes: MidiNote[];
      color?: string;
    }
  | {
      kind: 'update-track-effects';
      trackId?: string;
      trackName: string;
      effects: EffectInstance[];
      volume?: number;
      pan?: number;
    }
  | {
      kind: 'update-master-effects';
      effects: EffectInstance[];
      masterVolume?: number;
    }
  | {
      kind: 'update-mixer';
      changes: Array<{
        trackId?: string;
        trackName: string;
        volume?: number;
        pan?: number;
        mute?: boolean;
        solo?: boolean;
      }>;
    };

export interface AIProposal {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  provider: AIProviderId;
  modelLabel: string;
  source?: AIResultSource;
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
  source?: AIResultSource;
  sourceLabel?: string;
  modelId?: string;
  streaming?: boolean;
  cancelled?: boolean;
  proposalId?: string;
}

export interface AIProjectTrackSummary {
  id: string;
  name: string;
  type: import('../types').TrackType;
  instrument: string;
  busTarget: BusId | 'master';
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  effectTypes: string[];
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
  tracks?: AIProjectTrackSummary[];
  masterVolume?: number;
  masterEffectTypes?: string[];
  patternNames?: string[];
  detectedChords?: string[];
  genre?: string;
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

export interface AIVocalPitchStats {
  averageHz: number;
  minHz: number;
  maxHz: number;
  stabilityPct: number;
  inScalePct: number;
  detected?: boolean;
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
  busTarget?: BusId;
}

export interface AIMixMetrics {
  lufs: number;
  shortTermLufs?: number;
  momentaryLufs?: number;
  peakDb: number;
  truePeakDb?: number;
  dcOffset?: number;
  clippedSamples?: number;
  rmsDb: number;
  crestFactorDb: number;
  subDb: number;
  lowBassDb: number;
  midDb: number;
  highDb: number;
  stereoWidthPct: number;
  stereoCorrelation: number;
}

export interface AIMixTrackAdjustment {
  trackId: string;
  volume?: number;
  pan?: number;
  eqPatch?: Record<string, number>;
  addCompressor?: boolean;
}

export interface AIMixReport {
  masterMetrics: AIMixMetrics;
  vocalLevelDb: number | null;
  beatLevelDb: number | null;
  issues: AIMixIssue[];
  adjustments: AIMixTrackAdjustment[];
  masterEffects?: EffectInstance[];
}

export interface AIMasterReport {
  summary: string;
  summaryAr: string;
  currentMetrics: AIMixMetrics;
  targetLufs: number;
  targetCeilingDb: number;
  recommendedExport: {
    sampleRate: 44100 | 48000 | 96000;
    bitDepth: 16 | 24;
  };
  masterEffects: EffectInstance[];
  masterVolume: number;
}

export interface AIChordSegment {
  symbol: string;
  root: number;
  startSec: number;
  endSec: number;
}

export interface AIAudioAnalysisResult {
  bpm: number | null;
  tempo?: TempoDetectionResult;
  keyRoot: number;
  keyScaleId: ScaleId;
  keyLabel: string;
  keyConfidence: number;
  dynamicRangeDb: number;
  peakDb: number;
  lufs?: number;
  shortTermLufs?: number;
  truePeakDb?: number;
  dcOffset?: number;
  clippedSamples?: number;
  chords: AIChordSegment[];
  transcribedNotes: MidiNote[];
}

export interface AIAudioExplainResult {
  summary: string;
  actions: string[];
  warnings: string[];
  source: AIResultSource;
  sourceLabel: string;
  modelId?: string;
  fallbackReason?: string;
}
