import { FX_CATALOG } from './fxDsp';
import { LOFI_CATALOG } from './lofiDsp';
import { MOD_CATALOG } from './modDsp';
import { SPACE_CATALOG } from './spaceDsp';
import { UTIL_CATALOG } from './utilDsp';
import { PITCH_CATALOG } from './pitchDsp';
import { AURA_CATALOG } from './auraDsp';
import { RHYTHM_CATALOG } from './rhythmDsp';
import {
  Clip,
  DrumLane,
  DrumSampleType,
  EffectCatalogEntry,
  EffectCategory,
  EffectInstance,
  EffectType,
  InstrumentId,
  MidiNote,
  Pattern,
  ProjectState,
  StepCell,
  Track,
} from './types';

export const EFFECT_CATEGORIES: { id: EffectCategory; label: string; labelAr: string }[] = [
  { id: 'eq', label: 'EQ', labelAr: 'معادل الترددات' },
  { id: 'dynamics', label: 'Dynamics', labelAr: 'الديناميكس' },
  { id: 'time', label: 'Time/Space', labelAr: 'الزمن والمساحة' },
  { id: 'modulation', label: 'Modulation', labelAr: 'التعديل' },
  { id: 'vocal', label: 'Vocal', labelAr: 'الفوكال' },
  { id: 'distortion', label: 'Distortion', labelAr: 'التشبع والتشويه' },
];

import {
  DRUM_SAMPLER_PADS,
  getInstrumentDefinition,
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_MIGRATION_MAP,
  INSTRUMENT_REGISTRY,
  resolveInstrumentId,
} from './instruments/registry';
import { cloneLaneVoiceSpec, DRUM_KIT_VOICE_SPECS } from './instruments/drumKitVoices';

export {
  DRUM_SAMPLER_PADS,
  getInstrumentDefinition,
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_MIGRATION_MAP,
  INSTRUMENT_REGISTRY,
  resolveInstrumentId,
};

export interface InstrumentCatalogItem {
  id: InstrumentId;
  iconKey: import('./types').CanonicalInstrumentId;
  name: string;
  nameEn: string;
  nameAr: string;
  family: string;
  category: import('./types').InstrumentCategory;
  kind: import('./types').InstrumentKind;
  synthMethod: import('./types').SynthMethod;
  minMidi: number;
  maxMidi: number;
  defaultOctave: number;
  defaultAttack: number;
  defaultRelease: number;
  defaultCutoffHz: number;
}

export const INSTRUMENTS: InstrumentCatalogItem[] = INSTRUMENT_REGISTRY.map((def) => ({
  id: def.id,
  iconKey: def.iconKey,
  name: def.name,
  nameEn: def.nameEn,
  nameAr: def.nameAr,
  family: def.family,
  category: def.category,
  kind: def.kind,
  synthMethod: def.synthMethod,
  minMidi: def.minMidi,
  maxMidi: def.maxMidi,
  defaultOctave: def.defaultOctave,
  defaultAttack: def.defaultAttack,
  defaultRelease: def.defaultRelease,
  defaultCutoffHz: def.defaultCutoffHz,
}));

export const EFFECT_CATALOG: EffectCatalogEntry[] = [
  ...FX_CATALOG,
  ...LOFI_CATALOG,
  ...MOD_CATALOG,
  ...SPACE_CATALOG,
  ...UTIL_CATALOG,
  ...PITCH_CATALOG,
  ...AURA_CATALOG,
  ...RHYTHM_CATALOG,
  {
    type: 'eq-5',
    name: 'Parametric EQ 5',
    nameAr: 'Parametric EQ 5',
    category: 'eq',
    params: [
      { key: 'f0', label: 'f0', min: 20, max: 20000, step: 0.01, defaultValue: 50 },
      { key: 'g0', label: 'g0', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'q0', label: 'q0', min: 0.1, max: 10, step: 0.01, defaultValue: 1.4 },
      { key: 't0', label: 't0', min: 0, max: 2, step: 0.01, defaultValue: 0 },
      { key: 'f1', label: 'f1', min: 20, max: 20000, step: 0.01, defaultValue: 130 },
      { key: 'g1', label: 'g1', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'q1', label: 'q1', min: 0.1, max: 10, step: 0.01, defaultValue: 1.4 },
      { key: 't1', label: 't1', min: 0, max: 2, step: 0.01, defaultValue: 1 },
      { key: 'f2', label: 'f2', min: 20, max: 20000, step: 0.01, defaultValue: 800 },
      { key: 'g2', label: 'g2', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'q2', label: 'q2', min: 0.1, max: 10, step: 0.01, defaultValue: 1.4 },
      { key: 't2', label: 't2', min: 0, max: 2, step: 0.01, defaultValue: 1 },
      { key: 'f3', label: 'f3', min: 20, max: 20000, step: 0.01, defaultValue: 3200 },
      { key: 'g3', label: 'g3', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'q3', label: 'q3', min: 0.1, max: 10, step: 0.01, defaultValue: 1.4 },
      { key: 't3', label: 't3', min: 0, max: 2, step: 0.01, defaultValue: 1 },
      { key: 'f4', label: 'f4', min: 20, max: 20000, step: 0.01, defaultValue: 12000 },
      { key: 'g4', label: 'g4', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'q4', label: 'q4', min: 0.1, max: 10, step: 0.01, defaultValue: 1.4 },
      { key: 't4', label: 't4', min: 0, max: 2, step: 0.01, defaultValue: 2 },
    ],
  },
  {
    type: 'eq-8',
    name: '8 Band Equalizer',
    nameAr: '8 Band Equalizer',
    category: 'eq',
    params: [
      { key: 'g0', label: 'g0', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'g1', label: 'g1', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'g2', label: 'g2', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'g3', label: 'g3', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'g4', label: 'g4', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'g5', label: 'g5', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'g6', label: 'g6', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'g7', label: 'g7', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'q', label: 'q', min: 0.3, max: 6, step: 0.01, defaultValue: 1 },
      { key: 'mix', label: 'mix', min: 0, max: 100, step: 0.01, defaultValue: 100 },
    ],
  },
  {
    type: 'biquad-filter',
    name: 'Biquad Filter',
    nameAr: 'Biquad Filter',
    category: 'eq',
    params: [
      { key: 'mode', label: 'mode', min: 0, max: 5, step: 0.01, defaultValue: 4 },
      { key: 'freq', label: 'freq', min: 20, max: 20000, step: 0.01, defaultValue: 1200 },
      { key: 'q', label: 'q', min: 0.1, max: 10, step: 0.01, defaultValue: 0.71 },
      { key: 'gain', label: 'gain', min: -12, max: 12, step: 0.01, defaultValue: 4 },
      { key: 'mix', label: 'mix', min: 0, max: 100, step: 0.01, defaultValue: 100 },
    ],
  },
  {
    type: 'multi-filter',
    name: 'Filter',
    nameAr: 'Filter',
    category: 'eq',
    params: [
      { key: 'mode', label: 'mode', min: 0, max: 3, step: 0.01, defaultValue: 0 },
      { key: 'slope', label: 'slope', min: 12, max: 48, step: 0.01, defaultValue: 24 },
      { key: 'freq', label: 'freq', min: 20, max: 20000, step: 0.01, defaultValue: 1240 },
      { key: 'res', label: 'res', min: 0, max: 100, step: 0.01, defaultValue: 40 },
      { key: 'drive', label: 'drive', min: 0, max: 18, step: 0.01, defaultValue: 0 },
      { key: 'mix', label: 'mix', min: 0, max: 100, step: 0.01, defaultValue: 100 },
      { key: 'mod', label: 'mod', min: 0, max: 100, step: 0.01, defaultValue: 0 },
      { key: 'rate', label: 'rate', min: 0.05, max: 10, step: 0.01, defaultValue: 0.5 },
    ],
  },
  {
    type: 'formant-filter',
    name: 'Formant Filter',
    nameAr: 'Formant Filter',
    category: 'eq',
    params: [
      { key: 'vowel', label: 'vowel', min: 0, max: 4, step: 0.01, defaultValue: 0 },
      { key: 'shift', label: 'shift', min: -12, max: 12, step: 0.01, defaultValue: 0 },
      { key: 'res', label: 'res', min: 0, max: 100, step: 0.01, defaultValue: 68 },
      { key: 'mix', label: 'mix', min: 0, max: 100, step: 0.01, defaultValue: 100 },
    ],
  },
  {
    type: 'lp-hp',
    name: 'Low Pass High Pass',
    nameAr: 'Low Pass High Pass',
    category: 'eq',
    params: [
      { key: 'lpf', label: 'lpf', min: 20, max: 20000, step: 0.01, defaultValue: 8000 },
      { key: 'lpr', label: 'lpr', min: 0, max: 100, step: 0.01, defaultValue: 18 },
      { key: 'lps', label: 'lps', min: 12, max: 48, step: 0.01, defaultValue: 12 },
      { key: 'hpf', label: 'hpf', min: 20, max: 20000, step: 0.01, defaultValue: 90 },
      { key: 'hpr', label: 'hpr', min: 0, max: 100, step: 0.01, defaultValue: 12 },
      { key: 'hps', label: 'hps', min: 12, max: 48, step: 0.01, defaultValue: 24 },
    ],
  },
  {
    type: 'auto-filter',
    name: 'Auto Filter',
    nameAr: 'Auto Filter',
    category: 'eq',
    params: [
      { key: 'filterType', label: 'filterType', min: 0, max: 3, step: 0.01, defaultValue: 0 },
      { key: 'freq', label: 'freq', min: 20, max: 20000, step: 0.01, defaultValue: 120 },
      { key: 'gain', label: 'gain', min: -12, max: 12, step: 0.01, defaultValue: 6 },
      { key: 'res', label: 'res', min: 0, max: 100, step: 0.01, defaultValue: 18 },
      { key: 'q', label: 'q', min: 0.1, max: 10, step: 0.01, defaultValue: 0.71 },
      { key: 'drive', label: 'drive', min: 0, max: 100, step: 0.01, defaultValue: 12 },
      { key: 'rate', label: 'rate', min: 0.05, max: 8, step: 0.01, defaultValue: 0.5 },
      { key: 'depth', label: 'depth', min: 0, max: 100, step: 0.01, defaultValue: 30 },
    ],
  },
  {
    type: 'resonant-filter',
    name: 'Resonant Filter',
    nameAr: 'Resonant Filter',
    category: 'eq',
    params: [
      { key: 'freq', label: 'freq', min: 20, max: 20000, step: 0.01, defaultValue: 1020 },
      { key: 'res', label: 'res', min: 0, max: 100, step: 0.01, defaultValue: 42 },
      { key: 'mode', label: 'mode', min: 0, max: 2, step: 1, defaultValue: 1 },
      { key: 'drive', label: 'drive', min: 0, max: 18, step: 0.01, defaultValue: 3.2 },
      { key: 'mix', label: 'mix', min: 0, max: 100, step: 0.01, defaultValue: 80 },
    ],
  },
  {
    type: 'wahwah',
    name: 'WahWah',
    nameAr: 'WahWah',
    category: 'eq',
    params: [
      { key: 'freq', label: 'freq', min: 300, max: 3000, step: 0.01, defaultValue: 1200 },
      { key: 'rate', label: 'rate', min: 0.05, max: 8, step: 0.01, defaultValue: 0.4 },
      { key: 'depth', label: 'depth', min: 0, max: 100, step: 0.01, defaultValue: 65 },
      { key: 'mix', label: 'mix', min: 0, max: 100, step: 0.01, defaultValue: 100 },
    ],
  },
  {
    type: 'mb-distortion',
    name: 'MB Distortion',
    nameAr: 'MB Distortion',
    category: 'distortion',
    params: [
      { key: 'lowGain', label: 'lowGain', min: -12, max: 12, step: 0.01, defaultValue: -2.4 },
      { key: 'lowMidGain', label: 'lowMidGain', min: -12, max: 12, step: 0.01, defaultValue: 1.8 },
      { key: 'highMidGain', label: 'highMidGain', min: -12, max: 12, step: 0.01, defaultValue: 4.2 },
      { key: 'highGain', label: 'highGain', min: -12, max: 12, step: 0.01, defaultValue: 2.7 },
      { key: 'drive', label: 'drive', min: 0, max: 100, step: 0.01, defaultValue: 35 },
    ],
  },
  {
    type: 'parametric-eq',
    name: '8-Band Parametric EQ',
    nameAr: 'معادل ترددات 8 نطاقات',
    category: 'eq',
    params: [
      { key: 'b1Freq', label: 'B1 Freq', min: 20, max: 300, step: 1, defaultValue: 35, unit: 'Hz' },
      { key: 'b2Freq', label: 'Low Freq', min: 40, max: 500, step: 2, defaultValue: 80, unit: 'Hz' },
      { key: 'b2Gain', label: 'Low Gain', min: -18, max: 18, step: 0.5, defaultValue: 0, unit: 'dB' },
      { key: 'b4Freq', label: 'Mid Freq', min: 200, max: 6000, step: 10, defaultValue: 1000, unit: 'Hz' },
      { key: 'b4Gain', label: 'Mid Gain', min: -18, max: 18, step: 0.5, defaultValue: 0, unit: 'dB' },
      { key: 'b7Gain', label: 'High Gain', min: -18, max: 18, step: 0.5, defaultValue: 0, unit: 'dB' },
    ],
  },
  {
    type: 'graphic-eq',
    name: '5-Band Graphic EQ',
    nameAr: 'معادل جرافيك 5 نطاقات',
    category: 'eq',
    params: [
      { key: 'b60', label: '60 Hz', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'dB' },
      { key: 'b250', label: '250 Hz', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'dB' },
      { key: 'b1k', label: '1 kHz', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'dB' },
      { key: 'b4k', label: '4 kHz', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'dB' },
      { key: 'b12k', label: '12 kHz', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'dB' },
    ],
  },
  {
    type: 'compressor',
    name: 'Studio VCA Compressor',
    nameAr: 'ضاغط ديناميكي احترافي',
    category: 'dynamics',
    params: [
      { key: 'inputGain', label: 'Input', min: -12, max: 18, step: 0.5, defaultValue: 0, unit: 'dB' },
      { key: 'threshold', label: 'Thresh', min: -48, max: 0, step: 0.5, defaultValue: -18, unit: 'dB' },
      { key: 'ratio', label: 'Ratio', min: 1, max: 20, step: 0.5, defaultValue: 4, unit: ':1' },
      { key: 'attack', label: 'Attack', min: 1, max: 120, step: 1, defaultValue: 12, unit: 'ms' },
      { key: 'release', label: 'Release', min: 20, max: 800, step: 5, defaultValue: 160, unit: 'ms' },
      { key: 'knee', label: 'Knee', min: 0, max: 24, step: 1, defaultValue: 6, unit: 'dB' },
      { key: 'makeup', label: 'Makeup', min: 0, max: 24, step: 0.5, defaultValue: 3, unit: 'dB' },
    ],
  },
  {
    type: 'multiband-comp',
    name: '3-Band Multiband Comp',
    nameAr: 'ضاغط متعدد النطاقات',
    category: 'dynamics',
    params: [
      { key: 'lowThresh', label: 'Low Thr', min: -42, max: 0, step: 0.5, defaultValue: -20, unit: 'dB' },
      { key: 'midThresh', label: 'Mid Thr', min: -42, max: 0, step: 0.5, defaultValue: -18, unit: 'dB' },
      { key: 'highThresh', label: 'High Thr', min: -42, max: 0, step: 0.5, defaultValue: -16, unit: 'dB' },
      { key: 'ratio', label: 'Ratio', min: 1.5, max: 12, step: 0.5, defaultValue: 3.5, unit: ':1' },
    ],
  },
  {
    type: 'limiter',
    name: 'True-Peak Mastering Limiter',
    nameAr: 'ليميتر ماسترينغ True-Peak',
    category: 'dynamics',
    params: [
      { key: 'inputGain', label: 'Drive', min: -6, max: 18, step: 0.5, defaultValue: 2.5, unit: 'dB' },
      { key: 'threshold', label: 'Thresh', min: -24, max: 0, step: 0.2, defaultValue: -3, unit: 'dB' },
      { key: 'ceiling', label: 'Ceiling', min: -6, max: 0, step: 0.1, defaultValue: -0.3, unit: 'dB' },
      { key: 'release', label: 'Release', min: 15, max: 400, step: 5, defaultValue: 60, unit: 'ms' },
      { key: 'lookahead', label: 'Lookahead', min: 0, max: 10, step: 0.5, defaultValue: 3, unit: 'ms' },
      { key: 'truePeak', label: 'True Peak', min: 0, max: 1, step: 1, defaultValue: 1 },
      { key: 'outputGain', label: 'Out Gain', min: -12, max: 6, step: 0.2, defaultValue: 0, unit: 'dB' },
    ],
  },
  {
    type: 'gate',
    name: 'Noise Gate',
    nameAr: 'بوابة عزل الضوضاء',
    category: 'dynamics',
    params: [
      { key: 'threshold', label: 'Thresh', min: -70, max: -10, step: 1, defaultValue: -45, unit: 'dB' },
      { key: 'reduction', label: 'Range', min: 0.1, max: 1, step: 0.05, defaultValue: 0.85 },
    ],
  },
  {
    type: 'expander',
    name: 'Dynamic Expander',
    nameAr: 'موسّع ديناميكي',
    category: 'dynamics',
    params: [
      { key: 'threshold', label: 'Thresh', min: -60, max: -6, step: 1, defaultValue: -30, unit: 'dB' },
      { key: 'range', label: 'Depth', min: 0.1, max: 0.9, step: 0.05, defaultValue: 0.45 },
    ],
  },
  {
    type: 'de-esser',
    name: 'Precision De-Esser',
    nameAr: 'مخفف حدة السين والشين',
    category: 'vocal',
    params: [
      { key: 'freq', label: 'Freq', min: 3000, max: 11000, step: 100, defaultValue: 6500, unit: 'Hz' },
      { key: 'threshold', label: 'Thresh', min: -45, max: -4, step: 0.5, defaultValue: -24, unit: 'dB' },
      { key: 'amount', label: 'Amount', min: 0, max: 18, step: 0.5, defaultValue: 6, unit: 'dB' },
      { key: 'attack', label: 'Attack', min: 1, max: 25, step: 1, defaultValue: 4, unit: 'ms' },
      { key: 'release', label: 'Release', min: 20, max: 250, step: 5, defaultValue: 75, unit: 'ms' },
    ],
  },
  {
    type: 'transient-shaper',
    name: 'Transient Shaper',
    nameAr: 'تشكيل الهجوم والذيل',
    category: 'dynamics',
    params: [
      { key: 'attack', label: 'Attack', min: -12, max: 12, step: 0.5, defaultValue: 4, unit: 'dB' },
      { key: 'sustain', label: 'Sustain', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'dB' },
    ],
  },
  {
    type: 'saturation',
    name: 'Analog Tape Saturation',
    nameAr: 'تشبع الشريط الدافئ',
    category: 'distortion',
    params: [
      { key: 'distType', label: 'Mode', min: 0, max: 4, step: 1, defaultValue: 0 },
      { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, defaultValue: 28, unit: '%' },
      { key: 'tone', label: 'Tone', min: 1800, max: 16000, step: 100, defaultValue: 9500, unit: 'Hz' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 60, unit: '%' },
      { key: 'outputGain', label: 'Output', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'dB' },
    ],
  },
  {
    type: 'distortion',
    name: 'Harmonic Distortion',
    nameAr: 'ديستورشن هارمونيك',
    category: 'distortion',
    params: [
      { key: 'distType', label: 'Mode', min: 0, max: 4, step: 1, defaultValue: 2 },
      { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, defaultValue: 45, unit: '%' },
      { key: 'tone', label: 'Tone', min: 1200, max: 14000, step: 100, defaultValue: 5500, unit: 'Hz' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 60, unit: '%' },
      { key: 'outputGain', label: 'Output', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'dB' },
    ],
  },
  {
    type: 'clipper',
    name: 'Soft Clipper',
    nameAr: 'كليبر ناعم',
    category: 'distortion',
    params: [
      { key: 'drive', label: 'Drive', min: 0, max: 18, step: 0.5, defaultValue: 3, unit: 'dB' },
      { key: 'ceiling', label: 'Ceiling', min: -12, max: 0, step: 0.2, defaultValue: -0.5, unit: 'dB' },
    ],
  },
  {
    type: 'reverb',
    name: 'Studio Hall Reverb',
    nameAr: 'ريفيرب قاعة ستوديو',
    category: 'time',
    params: [
      { key: 'preDelay', label: 'Pre-Delay', min: 0, max: 120, step: 1, defaultValue: 16, unit: 'ms' },
      { key: 'decay', label: 'Decay', min: 0.3, max: 5, step: 0.1, defaultValue: 1.8, unit: 's' },
      { key: 'roomSize', label: 'Size', min: 10, max: 100, step: 1, defaultValue: 55, unit: '%' },
      { key: 'damping', label: 'Damping', min: 1500, max: 16000, step: 100, defaultValue: 6500, unit: 'Hz' },
      { key: 'earlyRef', label: 'Early', min: 0, max: 100, step: 1, defaultValue: 45, unit: '%' },
      { key: 'width', label: 'Width', min: 0, max: 200, step: 5, defaultValue: 110, unit: '%' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 28, unit: '%' },
    ],
  },
  {
    type: 'delay',
    name: 'Stereo Tape Delay',
    nameAr: 'ديلي ستيريو',
    category: 'time',
    params: [
      { key: 'syncBpm', label: 'BPM Sync', min: 0, max: 1, step: 1, defaultValue: 1 },
      { key: 'syncDiv', label: 'Division', min: 0.25, max: 1, step: 0.25, defaultValue: 0.5 },
      { key: 'timeMs', label: 'Time', min: 40, max: 1200, step: 10, defaultValue: 320, unit: 'ms' },
      { key: 'feedback', label: 'Feedback', min: 0, max: 85, step: 1, defaultValue: 35, unit: '%' },
      { key: 'filterHz', label: 'Tone LP', min: 800, max: 14000, step: 100, defaultValue: 4800, unit: 'Hz' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 25, unit: '%' },
    ],
  },
  {
    type: 'ping-pong-delay',
    name: 'Ping-Pong Stereo Delay',
    nameAr: 'ديلي بينج بونج',
    category: 'time',
    params: [
      { key: 'syncBpm', label: 'BPM Sync', min: 0, max: 1, step: 1, defaultValue: 1 },
      { key: 'syncDiv', label: 'Division', min: 0.25, max: 1, step: 0.25, defaultValue: 0.5 },
      { key: 'timeMs', label: 'Time', min: 40, max: 1200, step: 10, defaultValue: 280, unit: 'ms' },
      { key: 'feedback', label: 'Feedback', min: 0, max: 85, step: 1, defaultValue: 42, unit: '%' },
      { key: 'filterHz', label: 'Tone LP', min: 800, max: 14000, step: 100, defaultValue: 4400, unit: 'Hz' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 30, unit: '%' },
    ],
  },
  {
    type: 'chorus',
    name: 'Ensemble Chorus',
    nameAr: 'كورَس ستيريو',
    category: 'modulation',
    params: [
      { key: 'rate', label: 'Rate', min: 0.1, max: 6, step: 0.1, defaultValue: 1.2, unit: 'Hz' },
      { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, defaultValue: 50, unit: '%' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 35, unit: '%' },
    ],
  },
  {
    type: 'flanger',
    name: 'Jet Flanger',
    nameAr: 'فلانجر',
    category: 'modulation',
    params: [
      { key: 'rate', label: 'Rate', min: 0.1, max: 5, step: 0.1, defaultValue: 0.7, unit: 'Hz' },
      { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, defaultValue: 55, unit: '%' },
      { key: 'feedback', label: 'Feedback', min: 0, max: 80, step: 1, defaultValue: 40, unit: '%' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 35, unit: '%' },
    ],
  },
  {
    type: 'phaser',
    name: '4-Stage Phaser',
    nameAr: 'فيزر رباعي',
    category: 'modulation',
    params: [
      { key: 'freq', label: 'Center', min: 200, max: 4000, step: 50, defaultValue: 900, unit: 'Hz' },
      { key: 'rate', label: 'Rate', min: 0.1, max: 6, step: 0.1, defaultValue: 0.8, unit: 'Hz' },
      { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, defaultValue: 60, unit: '%' },
    ],
  },
  {
    type: 'stereo-widener',
    name: 'Mid/Side Stereo Widener',
    nameAr: 'موسّع الستيريو M/S',
    category: 'time',
    params: [
      { key: 'width', label: 'Width', min: 0, max: 200, step: 2, defaultValue: 135, unit: '%' },
      { key: 'balance', label: 'Balance', min: -100, max: 100, step: 2, defaultValue: 0, unit: '%' },
      { key: 'monoCheck', label: 'Mono Check', min: 0, max: 1, step: 1, defaultValue: 0 },
    ],
  },
  {
    type: 'stereo-imager',
    name: 'Dual-Band Stereo Imager',
    nameAr: 'مصمم المجال الستيريو',
    category: 'time',
    params: [
      { key: 'width', label: 'Master Width', min: 0, max: 200, step: 2, defaultValue: 100, unit: '%' },
      { key: 'lowWidth', label: 'Low Width', min: 0, max: 150, step: 2, defaultValue: 50, unit: '%' },
      { key: 'highWidth', label: 'High Width', min: 0, max: 200, step: 2, defaultValue: 145, unit: '%' },
      { key: 'balance', label: 'Balance', min: -100, max: 100, step: 2, defaultValue: 0, unit: '%' },
      { key: 'monoCheck', label: 'Mono Check', min: 0, max: 1, step: 1, defaultValue: 0 },
    ],
  },
  {
    type: 'pitch-correction',
    name: 'Natural Pitch Correction',
    nameAr: 'تصحيح طبقة الصوت الطبيعي',
    category: 'vocal',
    params: [
      { key: 'retune', label: 'Retune', min: 0, max: 100, step: 1, defaultValue: 65, unit: '%' },
      { key: 'humanize', label: 'Humanize', min: 0, max: 100, step: 1, defaultValue: 25, unit: '%' },
    ],
  },
  {
    type: 'auto-pitch',
    name: 'Auto-Pitch Studio',
    nameAr: 'أوتو بيتش ستوديو',
    category: 'vocal',
    params: [
      { key: 'amount', label: 'Tightness', min: 0, max: 100, step: 1, defaultValue: 82, unit: '%' },
      { key: 'bright', label: 'Air Bright', min: -6, max: 10, step: 0.5, defaultValue: 3, unit: 'dB' },
    ],
  },
  {
    type: 'autotune',
    name: 'Carrasco Auto-Tune Pro',
    nameAr: 'أوتوتيون كاراسكو برو',
    category: 'vocal',
    params: [
      { key: 'key', label: 'Key', min: 0, max: 11, step: 1, defaultValue: 0 },
      { key: 'scale', label: 'Scale', min: 0, max: 10, step: 1, defaultValue: 0 },
      { key: 'retune', label: 'Retune', min: 0, max: 400, step: 1, defaultValue: 25, unit: 'ms' },
      { key: 'humanize', label: 'Humanize', min: 0, max: 100, step: 1, defaultValue: 20, unit: '%' },
      { key: 'amount', label: 'Amount', min: 0, max: 100, step: 1, defaultValue: 100, unit: '%' },
      { key: 'transpose', label: 'Transpose', min: -12, max: 12, step: 1, defaultValue: 0, unit: 'st' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, unit: '%' },
    ],
  },
  {
    type: 'pitch-shifter',
    name: 'Granular Pitch Shifter',
    nameAr: 'مغيّر الطبقة الصوتية',
    category: 'vocal',
    params: [
      { key: 'semitones', label: 'Semitones', min: -12, max: 12, step: 1, defaultValue: 0, unit: 'st' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, unit: '%' },
    ],
  },
  {
    type: 'formant-shifter',
    name: 'Vocal Formant Shifter',
    nameAr: 'مغيّر الفورمانت الصوتي',
    category: 'vocal',
    params: [
      { key: 'shift', label: 'Formant', min: -12, max: 12, step: 0.5, defaultValue: 0, unit: 'st' },
      { key: 'body', label: 'Body', min: -6, max: 8, step: 0.5, defaultValue: 1.5, unit: 'dB' },
    ],
  },
  {
    type: 'doubler',
    name: 'Vocal Stereo Doubler',
    nameAr: 'مضاعف الفوكال الستيريو',
    category: 'modulation',
    params: [
      { key: 'spread', label: 'Spread', min: 6, max: 45, step: 1, defaultValue: 22, unit: 'ms' },
      { key: 'rate', label: 'Mod Rate', min: 0.2, max: 4, step: 0.1, defaultValue: 1.1, unit: 'Hz' },
      { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, defaultValue: 40, unit: '%' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 38, unit: '%' },
    ],
  },
  {
    type: 'vocal-enhancer',
    name: 'Vocal Presence Enhancer',
    nameAr: 'محسّن حضور ووضوح الفوكال',
    category: 'vocal',
    params: [
      { key: 'warmth', label: 'Warmth', min: -6, max: 8, step: 0.5, defaultValue: 2.5, unit: 'dB' },
      { key: 'clarity', label: 'Clarity', min: -6, max: 10, step: 0.5, defaultValue: 4, unit: 'dB' },
      { key: 'air', label: 'Air', min: -6, max: 10, step: 0.5, defaultValue: 3.5, unit: 'dB' },
    ],
  },
];

export interface EffectFactoryPreset {
  id: string;
  name: string;
  nameAr: string;
  effectType: EffectType;
  params: Record<string, number>;
}

export const EFFECT_PLUGIN_PRESETS: EffectFactoryPreset[] = [
  {
    id: 'eq-vocal-clean',
    name: 'Clean Lead Vocal',
    nameAr: 'فوكال نقي وواضح',
    effectType: 'parametric-eq',
    params: { b1On: 1, b1Freq: 85, b2Gain: -1.5, b4Freq: 420, b4Gain: -2.5, b6Gain: 3, b7Gain: 3.5 },
  },
  {
    id: 'eq-808-tight',
    name: 'Tight 808 Sub',
    nameAr: 'ضبط باص 808',
    effectType: 'parametric-eq',
    params: { b1On: 1, b1Freq: 32, b2Freq: 60, b2Gain: 3.5, b4Freq: 300, b4Gain: -3, b7Gain: -2 },
  },
  {
    id: 'comp-vocal-glue',
    name: 'Vocal Punch & Glue',
    nameAr: 'ضغط فوكال متماسك',
    effectType: 'compressor',
    params: { threshold: -19, ratio: 4, attack: 8, release: 120, knee: 6, makeup: 4 },
  },
  {
    id: 'comp-drum-bus',
    name: 'Drum Bus Smack',
    nameAr: 'ضغط باص الدرامز',
    effectType: 'compressor',
    params: { threshold: -16, ratio: 4, attack: 22, release: 140, knee: 4, makeup: 3.5 },
  },
  {
    id: 'lim-streaming-14',
    name: 'Streaming -14 LUFS',
    nameAr: 'ماستر بث -14 LUFS',
    effectType: 'limiter',
    params: { inputGain: 2.5, threshold: -2.5, ceiling: -0.5, release: 65, lookahead: 3, truePeak: 1 },
  },
  {
    id: 'lim-club-loud',
    name: 'Club Loud -8 LUFS',
    nameAr: 'ماستر قوي للنادي',
    effectType: 'limiter',
    params: { inputGain: 5.5, threshold: -1.5, ceiling: -0.2, release: 45, lookahead: 4, truePeak: 1 },
  },
  {
    id: 'rev-arabic-hall',
    name: 'Golden Arabic Hall',
    nameAr: 'قاعة عربية ذهبية',
    effectType: 'reverb',
    params: { preDelay: 22, decay: 2.2, roomSize: 68, damping: 5800, earlyRef: 50, width: 120, mix: 32 },
  },
  {
    id: 'auto-trap-tight',
    name: 'Modern Trap Auto-Pitch',
    nameAr: 'أوتو بيتش تراب عصري',
    effectType: 'auto-pitch',
    params: { amount: 92, bright: 4 },
  },
  {
    id: 'autotune-natural',
    name: 'Natural Vocal Tune',
    nameAr: 'تصحيح طبيعي للصوت',
    effectType: 'autotune',
    params: { key: 0, scale: 0, retune: 40, humanize: 35, amount: 85, transpose: 0, mix: 100 },
  },
  {
    id: 'autotune-hard',
    name: 'Hard Tune (Robot)',
    nameAr: 'هارد تيون (روبوت)',
    effectType: 'autotune',
    params: { key: 0, scale: 0, retune: 0, humanize: 0, amount: 100, transpose: 0, mix: 100 },
  },
  {
    id: 'autotune-cairo-hijaz',
    name: 'Cairo Trap · Hijaz in D',
    nameAr: 'تراب القاهرة · حجاز على دو',
    effectType: 'autotune',
    params: { key: 2, scale: 7, retune: 12, humanize: 10, amount: 100, transpose: 0, mix: 100 },
  },
  {
    id: 'autotune-bayati',
    name: 'Bayati Maqam · D',
    nameAr: 'مقام بياتي · ري',
    effectType: 'autotune',
    params: { key: 2, scale: 9, retune: 45, humanize: 30, amount: 90, transpose: 0, mix: 100 },
  },
];

export function createEffectInstance(type: EffectType, idSuffix?: string): EffectInstance {
  const entry = EFFECT_CATALOG.find((e) => e.type === type);
  const params: Record<string, number> = {};
  if (entry) {
    for (const p of entry.params) {
      params[p.key] = p.defaultValue;
    }
  }
  return {
    id: `fx-${type}-${idSuffix ?? Math.random().toString(36).slice(2, 7)}`,
    type,
    name: entry?.name ?? type,
    enabled: true,
    params,
  };
}

function makeSteps(activeIndices: number[], accentIndices: number[] = []): StepCell[] {
  const activeSet = new Set(activeIndices);
  const accentSet = new Set(accentIndices);
  return Array.from({ length: 16 }, (_, idx) => ({
    active: activeSet.has(idx),
    velocity: accentSet.has(idx) ? 120 : activeSet.has(idx) ? 96 : 92,
    pitchOffset: 0,
    panOffset: 0,
    probability: 100,
    flam: false,
    rollCount: 1,
  }));
}

function makeLane(
  id: string,
  name: string,
  sampleType: DrumSampleType,
  activeSteps: number[],
  accentSteps: number[] = [],
  volume = 0.88
): DrumLane {
  return {
    id,
    name,
    sampleType,
    mute: false,
    solo: false,
    volume,
    pan: 0,
    pitch: 0,
    steps: makeSteps(activeSteps, accentSteps),
  };
}

export interface DrumKitPreset {
  id: string;
  name: string;
  genre: string;
  bpm: number;
  kitVoiceVersion: number;
  lanes: DrumLane[];
}

const RAW_DRUM_KITS: Array<Omit<DrumKitPreset, 'kitVoiceVersion'>> = [
  {
    id: 'kit-trap',
    name: 'Obsidian 808 Trap Kit',
    genre: 'Trap',
    bpm: 140,
    lanes: [
      makeLane('ln-kick', 'Kick Punch', 'kick', [0, 3, 10], [0, 10], 0.94),
      makeLane('ln-808', '808 Sub', '808', [0, 6, 10, 14], [0], 0.92),
      makeLane('ln-snare', 'Trap Snare', 'snare', [4, 12], [4, 12], 0.88),
      makeLane('ln-clap', 'Layer Clap', 'clap', [4, 12], [], 0.82),
      makeLane('ln-hihat', 'Hi-Hat Roll', 'hihat', [0, 2, 4, 6, 7, 8, 10, 12, 13, 14, 15], [0, 8], 0.72),
      makeLane('ln-openhat', 'Open Hat', 'openhat', [2, 10], [], 0.65),
      makeLane('ln-perc', 'Rim Perc', 'perc', [7, 15], [], 0.7),
    ],
  },
  {
    id: 'kit-drill',
    name: 'UK / Cairo Drill Kit',
    genre: 'Drill',
    bpm: 142,
    lanes: [
      makeLane('ln-kick', 'Drill Kick', 'kick', [0, 6, 11], [0], 0.94),
      makeLane('ln-808', 'Slide 808', '808', [0, 3, 6, 10, 14], [0], 0.92),
      makeLane('ln-snare', 'Snare Rim', 'snare', [4, 13], [4, 13], 0.88),
      makeLane('ln-hihat', 'Syncopated Hat', 'hihat', [0, 2, 3, 6, 8, 9, 12, 14, 15], [], 0.72),
      makeLane('ln-openhat', 'Open Hat', 'openhat', [6, 14], [], 0.64),
      makeLane('ln-perc', 'Perc Accent', 'perc', [5, 11], [], 0.68),
    ],
  },
  {
    id: 'kit-shaabi',
    name: 'Mahraganat & Shaabi Kit',
    genre: 'Shaabi',
    bpm: 126,
    lanes: [
      makeLane('ln-kick', 'Maqsoum Kick', 'kick', [0, 3, 8, 12], [0, 8], 0.95),
      makeLane('ln-808', 'Shaabi Sub', '808', [0, 8, 12], [0], 0.86),
      makeLane('ln-snare', 'Darbuka Tak', 'snare', [2, 6, 10, 14], [6, 14], 0.88),
      makeLane('ln-clap', 'Shaabi Clap', 'clap', [4, 12], [4, 12], 0.85),
      makeLane('ln-hihat', 'Sagat 16th', 'hihat', [0, 2, 4, 6, 8, 10, 12, 14], [], 0.7),
      makeLane('ln-perc', 'Tabla Roll', 'perc', [3, 7, 11, 15], [], 0.76),
    ],
  },
  {
    id: 'kit-boombap',
    name: '90s Dusty Boom Bap',
    genre: 'Boom Bap',
    bpm: 92,
    lanes: [
      makeLane('ln-kick', 'Dusty Kick', 'kick', [0, 7, 10], [0], 0.94),
      makeLane('ln-snare', 'Vinyl Snare', 'snare', [4, 12], [4, 12], 0.9),
      makeLane('ln-hihat', 'Swing Hat', 'hihat', [0, 2, 4, 6, 8, 10, 12, 14], [], 0.68),
      makeLane('ln-openhat', 'Crash Hat', 'openhat', [14], [], 0.58),
      makeLane('ln-rim', 'Rimshot', 'rim', [3, 11], [], 0.64),
    ],
  },
  {
    id: 'kit-rnb',
    name: 'Midnight R&B / Pop Kit',
    genre: 'R&B / Pop',
    bpm: 104,
    lanes: [
      makeLane('ln-kick', 'Deep Kick', 'kick', [0, 6, 10], [0], 0.92),
      makeLane('ln-snare', 'Tight Rim Snare', 'snare', [4, 12], [4, 12], 0.86),
      makeLane('ln-clap', 'Soft Snap Clap', 'clap', [4, 12], [], 0.76),
      makeLane('ln-hihat', 'Crisp Hat', 'hihat', [0, 2, 4, 6, 8, 10, 12, 14], [], 0.66),
      makeLane('ln-perc', 'Shaker Perc', 'perc', [1, 5, 9, 13], [], 0.62),
    ],
  },
];

export const DRUM_KITS: DrumKitPreset[] = RAW_DRUM_KITS.map((kit) => ({
  ...kit,
  kitVoiceVersion: 2,
  lanes: kit.lanes.map((lane) => ({
    ...lane,
    voice: cloneLaneVoiceSpec(DRUM_KIT_VOICE_SPECS[kit.id]?.[lane.id]),
  })),
}));

export interface MelodicLoopPreset {
  id: string;
  name: string;
  genre: string;
  instrument: InstrumentId;
  optionalLayerInstrument?: InstrumentId;
  notes: MidiNote[];
}

export const MELODIC_LOOPS: MelodicLoopPreset[] = [
  {
    id: 'loop-hijaz-keys',
    name: 'Hijaz Midnight Keys',
    genre: 'Trap / Shaabi',
    instrument: 'grand-piano',
    notes: [
      { id: 'lh-1', pitch: 62, startBeat: 0, durationBeats: 1, velocity: 104 },
      { id: 'lh-2', pitch: 63, startBeat: 1, durationBeats: 0.5, velocity: 96 },
      { id: 'lh-3', pitch: 66, startBeat: 1.5, durationBeats: 1, velocity: 108 },
      { id: 'lh-4', pitch: 67, startBeat: 2.5, durationBeats: 1.5, velocity: 102 },
    ],
  },
  {
    id: 'loop-drill-808',
    name: 'Minor 808 Glide Bassline',
    genre: 'Drill / Trap',
    instrument: '808-sub',
    notes: [
      { id: 'l8-1', pitch: 38, startBeat: 0, durationBeats: 1.5, velocity: 118 },
      { id: 'l8-2', pitch: 41, startBeat: 1.5, durationBeats: 1, velocity: 110 },
      { id: 'l8-3', pitch: 38, startBeat: 2.5, durationBeats: 0.75, velocity: 112 },
      { id: 'l8-4', pitch: 45, startBeat: 3.25, durationBeats: 0.75, velocity: 115 },
    ],
  },
  {
    id: 'loop-oud-pluck',
    name: 'Cairo Oud & Pluck',
    genre: 'Shaabi / Trap',
    instrument: 'oud',
    optionalLayerInstrument: 'plucks',
    notes: [
      { id: 'lo-1', pitch: 60, startBeat: 0, durationBeats: 0.75, velocity: 100 },
      { id: 'lo-2', pitch: 61, startBeat: 0.75, durationBeats: 0.75, velocity: 95 },
      { id: 'lo-3', pitch: 64, startBeat: 1.5, durationBeats: 1, velocity: 106 },
      { id: 'lo-4', pitch: 67, startBeat: 2.5, durationBeats: 1.5, velocity: 102 },
    ],
  },
  {
    id: 'loop-rnb-ep',
    name: 'Silk Rhodes Chords',
    genre: 'R&B / Boom Bap',
    instrument: 'electric-piano',
    notes: [
      { id: 'le-1', pitch: 60, startBeat: 0, durationBeats: 2, velocity: 90 },
      { id: 'le-2', pitch: 63, startBeat: 0, durationBeats: 2, velocity: 88 },
      { id: 'le-3', pitch: 67, startBeat: 0, durationBeats: 2, velocity: 92 },
      { id: 'le-4', pitch: 70, startBeat: 0, durationBeats: 2, velocity: 86 },
      { id: 'le-5', pitch: 58, startBeat: 2, durationBeats: 2, velocity: 90 },
      { id: 'le-6', pitch: 62, startBeat: 2, durationBeats: 2, velocity: 88 },
      { id: 'le-7', pitch: 65, startBeat: 2, durationBeats: 2, velocity: 92 },
    ],
  },
];

export function insertMelodicLoopIntoProject(
  prev: ProjectState,
  loopId: string,
  opts?: { includeOptionalLayer?: boolean; insertAtBeat?: number }
): ProjectState {
  const loop = MELODIC_LOOPS.find((l) => l.id === loopId);
  if (!loop) return prev;

  const stamp = Date.now().toString(36);
  let tracks = [...prev.tracks];
  let clips = [...prev.clips];

  const maxLoopBeat = loop.notes.reduce(
    (m, n) => Math.max(m, n.startBeat + n.durationBeats),
    4
  );
  const clipDuration = Math.max(4, Math.ceil(maxLoopBeat / 4) * 4);

  const insertIntoTrackForInstrument = (
    rawInstrument: InstrumentId,
    clipLabel: string,
    suffix: string,
    explicitStartBeat?: number
  ): { track: Track; clip: Clip } => {
    const canonical = resolveInstrumentId(rawInstrument);
    let target = tracks.find(
      (t) => t.type === 'midi' && resolveInstrumentId(t.instrument) === canonical
    );
    if (!target) {
      const def = getInstrumentDefinition(canonical);
      target = {
        id: `trk-midi-${stamp}-${suffix}-${Math.random().toString(36).slice(2, 5)}`,
        name: def.nameEn,
        type: 'midi',
        color: canonical === '808-sub' ? '#FF6B2B' : '#21ED5C',
        instrument: canonical,
        volume: 1.0,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        inputGain: 1.0,
        directMonitor: false,
        sendReverb: canonical === '808-sub' ? 0 : 0.16,
        sendDelay: 0,
        busTarget: canonical === '808-sub' ? 'drums' : 'music',
        synthCutoff: def.defaultCutoffHz ?? 4800,
        synthAttack: def.defaultAttack ?? 0.012,
        synthRelease: def.defaultRelease ?? 0.18,
        synthDetune: 6,
        effects: [],
        takes: [],
        compRegions: [],
      };
      tracks = [...tracks, target];
    }

    const startBeat =
      typeof explicitStartBeat === 'number' && Number.isFinite(explicitStartBeat)
        ? Math.max(0, explicitStartBeat)
        : clips
            .filter((c) => c.trackId === target!.id && c.type !== 'automation')
            .reduce((m, c) => Math.max(m, c.startBeat + c.durationBeats), 0);

    const clip: Clip = {
      id: `clip-loop-${stamp}-${suffix}-${Math.random().toString(36).slice(2, 5)}`,
      trackId: target.id,
      name: clipLabel,
      type: 'midi',
      startBeat,
      durationBeats: clipDuration,
      color: target.color,
      notes: loop.notes.map((n, idx) => ({
        ...n,
        id: `lp-${stamp}-${suffix}-${idx}`,
      })),
    };
    clips = [...clips, clip];
    return { track: target, clip };
  };

  const mainResult = insertIntoTrackForInstrument(
    loop.instrument,
    loop.name,
    'main',
    opts?.insertAtBeat
  );

  if (opts?.includeOptionalLayer && loop.optionalLayerInstrument) {
    insertIntoTrackForInstrument(
      loop.optionalLayerInstrument,
      `${loop.name} (Layer)`,
      'layer',
      mainResult.clip.startBeat
    );
  }

  return {
    ...prev,
    tracks,
    clips,
    selectedTrackId: mainResult.track.id,
    selectedClipId: mainResult.clip.id,
  };
}

export interface VocalChainPreset {
  id: string;
  name: string;
  genre: string;
  effects: EffectInstance[];
}

export const VOCAL_PRESETS: VocalChainPreset[] = [
  {
    id: 'vp-trap-star',
    name: 'Modern Trap Auto-Pitch Chain',
    genre: 'Trap / Drill',
    effects: [
      createEffectInstance('auto-pitch', 'vp1'),
      createEffectInstance('parametric-eq', 'vp2'),
      createEffectInstance('de-esser', 'vp3'),
      createEffectInstance('compressor', 'vp4'),
      createEffectInstance('reverb', 'vp5'),
    ],
  },
  {
    id: 'vp-clean-pop',
    name: 'Radio Pop & R&B Sheen',
    genre: 'Pop / R&B',
    effects: [
      createEffectInstance('pitch-correction', 'vp6'),
      createEffectInstance('vocal-enhancer', 'vp7'),
      createEffectInstance('de-esser', 'vp8'),
      createEffectInstance('compressor', 'vp9'),
      createEffectInstance('doubler', 'vp10'),
    ],
  },
  {
    id: 'vp-arabic-mawal',
    name: 'Arabic Tarab & Shaabi Air',
    genre: 'Shaabi / Arabic',
    effects: [
      createEffectInstance('parametric-eq', 'vp11'),
      createEffectInstance('compressor', 'vp12'),
      createEffectInstance('delay', 'vp13'),
      createEffectInstance('reverb', 'vp14'),
    ],
  },
];

export interface MasterChainPreset {
  id: string;
  name: string;
  genre: string;
  effects: EffectInstance[];
}

export const MASTER_PRESETS: MasterChainPreset[] = [
  {
    id: 'mp-streaming',
    name: 'Spotify / Apple -14 LUFS Clean',
    genre: 'Streaming',
    effects: [
      createEffectInstance('parametric-eq', 'mp1'),
      createEffectInstance('multiband-comp', 'mp2'),
      createEffectInstance('stereo-imager', 'mp3'),
      createEffectInstance('limiter', 'mp4'),
    ],
  },
  {
    id: 'mp-trap-heavy',
    name: 'Heavy Trap & 808 Punch',
    genre: 'Trap / Drill',
    effects: [
      createEffectInstance('parametric-eq', 'mp5'),
      createEffectInstance('saturation', 'mp6'),
      createEffectInstance('clipper', 'mp7'),
      createEffectInstance('limiter', 'mp8'),
    ],
  },
  {
    id: 'mp-warm-analog',
    name: 'Warm Analog Tape Master',
    genre: 'Boom Bap / R&B',
    effects: [
      createEffectInstance('saturation', 'mp9'),
      createEffectInstance('compressor', 'mp10'),
      createEffectInstance('stereo-widener', 'mp11'),
      createEffectInstance('limiter', 'mp12'),
    ],
  },
];

export interface ProjectTemplateMeta {
  id: string;
  name: string;
  genre: string;
  bpm: number;
  kitId: string;
}

export const PROJECT_TEMPLATES: ProjectTemplateMeta[] = [
  { id: 'tpl-trap', name: 'Midnight Trap 808', genre: 'Trap', bpm: 140, kitId: 'kit-trap' },
  { id: 'tpl-drill', name: 'Cairo Drill Session', genre: 'Drill', bpm: 142, kitId: 'kit-drill' },
  { id: 'tpl-shaabi', name: 'Mahraganat & Shaabi Hit', genre: 'Shaabi', bpm: 126, kitId: 'kit-shaabi' },
  { id: 'tpl-boombap', name: 'Dusty Boom Bap', genre: 'Boom Bap', bpm: 92, kitId: 'kit-boombap' },
  { id: 'tpl-romantic', name: 'Romantic Ballad', genre: 'Romantic / Pop', bpm: 78, kitId: 'kit-rnb' },
  { id: 'tpl-rnb', name: 'Velvet R&B Vocal', genre: 'R&B / Pop', bpm: 104, kitId: 'kit-rnb' },
];

export function createBlankProject(name = 'Untitled Project'): ProjectState {
  const now = Date.now();
  return {
    id: `proj-blank-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name,
    createdAt: now,
    updatedAt: now,
    bpm: 120,
    timeSignature: [4, 4],
    sampleRate: 48000,
    bitDepth: 24,
    swing: 0,
    quantize: '1/16',
    snapToGrid: true,
    loopEnabled: false,
    loopStartBeat: 0,
    loopEndBeat: 16,
    metronomeEnabled: false,
    punchEnabled: false,
    punchInBeat: 4,
    punchOutBeat: 12,
    selectedTrackId: '',
    selectedClipId: null,
    activePatternId: '',
    masterVolume: 1.0,
    masterEffects: [],
    busVolumes: { drums: 1, vocals: 1, guitars: 1, fx: 1, music: 1 },
    busMutes: { drums: false, vocals: false, guitars: false, fx: false, music: false },
    busSolos: { drums: false, vocals: false, guitars: false, fx: false, music: false },
    busEffects: { drums: [], vocals: [], guitars: [], fx: [], music: [] },
    sendReverbVolume: 0,
    sendReverbDecay: 1.8,
    sendDelayVolume: 0,
    sendDelayTimeBeats: 0.5,
    sendDelayFeedback: 0.35,
    tracks: [],
    clips: [],
    patterns: [],
  };
}

export function createProjectFromTemplate(templateId = 'tpl-trap'): ProjectState {
  const tpl = PROJECT_TEMPLATES.find((t) => t.id === templateId) ?? PROJECT_TEMPLATES[0];
  const kit = DRUM_KITS.find((k) => k.id === tpl.kitId) ?? DRUM_KITS[0];
  const now = Date.now();
  const patId = `pat-${tpl.id}`;

  const pattern: Pattern = {
    id: patId,
    name: `${kit.name} Pattern`,
    stepsCount: 16,
    kitId: kit.id,
    kitVoiceVersion: kit.kitVoiceVersion,
    lanes: kit.lanes.map((l) => ({
      ...l,
      voice: cloneLaneVoiceSpec(l.voice),
      steps: l.steps.map((s) => ({ ...s })),
    })),
  };

  // 6 tracks spanning all 5 buses (drums, music, guitars, fx, vocals)
  const tracks: Track[] = [
    {
      id: 'trk-drums',
      name: 'Drums Bus Kit',
      type: 'drum',
      color: '#14D8C0',
      instrument: 'drum-sampler',
      volume: 0.9,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0.1,
      sendDelay: 0,
      busTarget: 'drums',
      synthCutoff: 4800,
      synthAttack: 0.012,
      synthRelease: 0.18,
      synthDetune: 6,
      effects: [createEffectInstance('compressor', 'd1')],
      takes: [],
      compRegions: [],
    },
    {
      id: 'trk-keys',
      name: 'Studio Keys',
      type: 'midi',
      color: '#7C3AED',
      instrument: 'piano',
      volume: 0.84,
      pan: -0.1,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0.28,
      sendDelay: 0.14,
      busTarget: 'music',
      synthCutoff: 4800,
      synthAttack: 0.012,
      synthRelease: 0.18,
      synthDetune: 6,
      effects: [createEffectInstance('parametric-eq', 'k1')],
      takes: [],
      compRegions: [],
    },
    {
      id: 'trk-808',
      name: 'Sub 808 Glide',
      type: 'midi',
      color: '#FF6B2B',
      instrument: '808',
      volume: 0.9,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0,
      sendDelay: 0,
      busTarget: 'drums',
      synthCutoff: 4800,
      synthAttack: 0.012,
      synthRelease: 0.18,
      synthDetune: 6,
      effects: [createEffectInstance('saturation', 'b1')],
      takes: [],
      compRegions: [],
    },
    {
      id: 'trk-guitar',
      name: 'Studio Pluck / Guitar',
      type: 'midi',
      color: '#22C55E',
      instrument: 'guitar',
      volume: 0.78,
      pan: 0.18,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0.24,
      sendDelay: 0.18,
      busTarget: 'guitars',
      synthCutoff: 4800,
      synthAttack: 0.012,
      synthRelease: 0.18,
      synthDetune: 6,
      effects: [],
      takes: [],
      compRegions: [],
    },
    {
      id: 'trk-fx',
      name: 'Atmos FX Pad',
      type: 'midi',
      color: '#3B82F6',
      instrument: 'pads',
      volume: 0.72,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0.42,
      sendDelay: 0.22,
      busTarget: 'fx',
      synthCutoff: 4800,
      synthAttack: 0.012,
      synthRelease: 0.18,
      synthDetune: 6,
      effects: [createEffectInstance('reverb', 'fx1')],
      takes: [],
      compRegions: [],
    },
    {
      id: 'trk-vocal',
      name: 'Lead Vocal',
      type: 'audio',
      color: '#F43F5E',
      instrument: 'piano',
      volume: 0.88,
      pan: 0,
      mute: false,
      solo: false,
      armed: true,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0.25,
      sendDelay: 0.15,
      busTarget: 'vocals',
      synthCutoff: 4800,
      synthAttack: 0.012,
      synthRelease: 0.18,
      synthDetune: 6,
      effects: [
        createEffectInstance('parametric-eq', 'v1'),
        createEffectInstance('compressor', 'v2'),
      ],
      takes: [],
      compRegions: [],
    },
  ];

  const clips: Clip[] = [
    {
      id: 'clip-drums-1',
      trackId: 'trk-drums',
      name: `${kit.name} (1-4)`,
      type: 'pattern',
      startBeat: 0,
      durationBeats: 8,
      color: '#14D8C0',
      patternId: patId,
    },
    {
      id: 'clip-keys-1',
      trackId: 'trk-keys',
      name: 'Keys Progression A',
      type: 'midi',
      startBeat: 0,
      durationBeats: 4,
      color: '#7C3AED',
      notes: [
        { id: 'kn-1', pitch: 62, startBeat: 0, durationBeats: 2, velocity: 98 },
        { id: 'kn-2', pitch: 65, startBeat: 0, durationBeats: 2, velocity: 94 },
        { id: 'kn-3', pitch: 69, startBeat: 0, durationBeats: 2, velocity: 96 },
        { id: 'kn-4', pitch: 60, startBeat: 2, durationBeats: 2, velocity: 95 },
        { id: 'kn-5', pitch: 64, startBeat: 2, durationBeats: 2, velocity: 92 },
      ],
    },
    {
      id: 'clip-keys-2',
      trackId: 'trk-keys',
      name: 'Keys Progression B',
      type: 'midi',
      startBeat: 4,
      durationBeats: 4,
      color: '#7C3AED',
      notes: [
        { id: 'kn-6', pitch: 58, startBeat: 0, durationBeats: 2, velocity: 96 },
        { id: 'kn-7', pitch: 62, startBeat: 0, durationBeats: 2, velocity: 92 },
        { id: 'kn-8', pitch: 65, startBeat: 2, durationBeats: 2, velocity: 98 },
        { id: 'kn-9', pitch: 69, startBeat: 2, durationBeats: 2, velocity: 94 },
      ],
    },
    {
      id: 'clip-808-1',
      trackId: 'trk-808',
      name: '808 Sub Pattern',
      type: 'midi',
      startBeat: 0,
      durationBeats: 8,
      color: '#FF6B2B',
      notes: [
        { id: 'b8-1', pitch: 38, startBeat: 0, durationBeats: 1.5, velocity: 118 },
        { id: 'b8-2', pitch: 38, startBeat: 2.5, durationBeats: 1.5, velocity: 112 },
        { id: 'b8-3', pitch: 34, startBeat: 4, durationBeats: 2, velocity: 116 },
        { id: 'b8-4', pitch: 41, startBeat: 6, durationBeats: 2, velocity: 110 },
      ],
    },
  ];

  return {
    id: `proj-${tpl.id}-${now.toString(36)}`,
    name: tpl.name,
    genre: tpl.genre,
    createdAt: now,
    updatedAt: now,
    bpm: tpl.bpm,
    timeSignature: [4, 4],
    sampleRate: 48000,
    bitDepth: 24,
    swing: 0.08,
    quantize: '1/16',
    snapToGrid: true,
    loopEnabled: true,
    loopStartBeat: 0,
    loopEndBeat: 16,
    metronomeEnabled: false,
    punchEnabled: false,
    punchInBeat: 4,
    punchOutBeat: 12,
    selectedTrackId: 'trk-keys',
    selectedClipId: 'clip-keys-1',
    activePatternId: patId,
    masterVolume: 0.92,
    masterEffects: [
      createEffectInstance('parametric-eq', 'm-eq'),
      createEffectInstance('limiter', 'm-lim'),
    ],
    busVolumes: { drums: 1, vocals: 1, guitars: 1, fx: 1, music: 1 },
    busMutes: { drums: false, vocals: false, guitars: false, fx: false, music: false },
    busSolos: { drums: false, vocals: false, guitars: false, fx: false, music: false },
    busEffects: { drums: [], vocals: [], guitars: [], fx: [], music: [] },
    sendReverbVolume: 0.75,
    sendReverbDecay: 1.8,
    sendDelayVolume: 0.65,
    sendDelayTimeBeats: 0.5,
    sendDelayFeedback: 0.35,
    tracks,
    clips,
    patterns: [pattern],
  };
}
