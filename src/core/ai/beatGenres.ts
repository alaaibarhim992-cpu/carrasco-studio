import { MOODS } from './beatMoods';
import { NOTE_NAMES, ScaleId } from '../musicTheory';
import { CanonicalInstrumentId } from '../types';
import { BeatGenConfig, BeatGenre, BeatMood, BeatRhythmStyle } from '../types';

export type HihatGrammarMode =
  | 'boom-swing'
  | 'eighths'
  | 'sixteenths'
  | 'trap-roll'
  | 'drill-skip'
  | 'offbeat'
  | 'dembow'
  | 'afro-shaker';

export type ChordVoicingMode = 'triad' | 'seventh' | 'ninth' | 'power' | 'arabic-modal';
export type ChordRhythmMode = 'whole' | 'half' | 'stab-offbeat' | 'syncopated' | 'strum';
export type BassStyleMode =
  | '808-glide'
  | 'boombap-finger'
  | 'gfunk-synth'
  | 'house-pump'
  | 'afro-log'
  | 'dembow-sub'
  | 'rnb-warm';

export interface GenreDrumGrammar {
  kickAnchor: number[];
  kickOptional: Array<[number, number]>;
  snareAnchor: number[];
  snareOptional: Array<[number, number]>;
  snareGhost: Array<[number, number]>;
  clapAnchor: number[];
  clapOptional: Array<[number, number]>;
  hihatMode: HihatGrammarMode;
  hatRollChance: number;
  openhatAnchor: number[];
  openhatOptional: Array<[number, number]>;
  tomAnchor: number[];
  tomOptional: Array<[number, number]>;
  rimAnchor: number[];
  rimOptional: Array<[number, number]>;
  crashDownbeat: boolean;
}

export interface BeatGenreProfile {
  id: BeatGenre;
  label: string;
  labelAr: string;
  bpm: number;
  bpmRange: [number, number];
  scaleId: ScaleId;
  preferredScales: ScaleId[];
  defaultMood: BeatMood;
  rhythmStyle: BeatRhythmStyle;
  defaultSwing: number;
  defaultEnergy: number;
  defaultComplexity: number;
  melodyPool: CanonicalInstrumentId[];
  chordPool: CanonicalInstrumentId[];
  bassPool: CanonicalInstrumentId[];
  counterPool: CanonicalInstrumentId[];
  arpPool: CanonicalInstrumentId[];
  melodyInst: CanonicalInstrumentId;
  chordInst: CanonicalInstrumentId;
  bassInst: CanonicalInstrumentId;
  counterInst: CanonicalInstrumentId;
  arpInst: CanonicalInstrumentId;
  drumGrammar: GenreDrumGrammar;
  chordProgressions: number[][];
  chordVoicing: ChordVoicingMode;
  chordRhythm: ChordRhythmMode;
  bassStyle: BassStyleMode;
}

export const SELECTABLE_BEAT_GENRES: BeatGenre[] = [
  'old-school-boombap',
  'boombap',
  '90s-hip-hop',
  'east-coast',
  'west-coast',
  'trap',
  'drill',
  'egyptian-trap',
  'mahraganat',
  'shaabi',
  'lofi',
  'house',
  'rnb',
  'pop',
  'reggaeton',
  'afrobeat',
  'khaleeji',
];

const OLD_SCHOOL_BOOMBAP_PROFILE: BeatGenreProfile = {
  id: 'old-school-boombap',
  label: 'Old School Boom Bap',
  labelAr: 'أولد سكول بوم باب',
  bpm: 90,
  bpmRange: [82, 96],
  scaleId: 'dorian',
  preferredScales: ['dorian', 'natural-minor', 'pentatonic-minor'],
  defaultMood: 'chill',
  rhythmStyle: 'straight',
  defaultSwing: 0.58,
  defaultEnergy: 68,
  defaultComplexity: 0.55,
  melodyPool: ['electric-piano', 'vibraphone', 'saxophone', 'flute'],
  chordPool: ['wurlitzer', 'grand-piano', 'electric-piano'],
  bassPool: ['double-bass', 'electric-bass', 'bass'],
  counterPool: ['trumpet', 'nylon-guitar', 'vibraphone'],
  arpPool: ['clavichord', 'electric-guitar', 'pluck'],
  melodyInst: 'electric-piano',
  chordInst: 'wurlitzer',
  bassInst: 'double-bass',
  counterInst: 'trumpet',
  arpInst: 'clavichord',
  drumGrammar: {
    kickAnchor: [0, 10],
    kickOptional: [[2, 0.35], [7, 0.52], [8, 0.28], [11, 0.44], [14, 0.38]],
    snareAnchor: [4, 12],
    snareOptional: [[15, 0.18]],
    snareGhost: [[7, 0.42], [9, 0.35], [14, 0.3]],
    clapAnchor: [],
    clapOptional: [[12, 0.25]],
    hihatMode: 'boom-swing',
    hatRollChance: 0.08,
    openhatAnchor: [14],
    openhatOptional: [[6, 0.45]],
    tomAnchor: [],
    tomOptional: [[13, 0.25], [15, 0.4]],
    rimAnchor: [9],
    rimOptional: [[2, 0.35], [14, 0.3]],
    crashDownbeat: false,
  },
  chordProgressions: [
    [0, 3, 5, 4],
    [0, 5, 3, 1],
    [1, 4, 0, 5],
    [0, 2, 3, 6],
  ],
  chordVoicing: 'seventh',
  chordRhythm: 'stab-offbeat',
  bassStyle: 'boombap-finger',
};

const BOOMBAP_MODERN_PROFILE: BeatGenreProfile = {
  id: 'boombap',
  label: 'Boom Bap (Modern)',
  labelAr: 'بوم باب حديث',
  bpm: 94,
  bpmRange: [86, 100],
  scaleId: 'natural-minor',
  preferredScales: ['natural-minor', 'harmonic-minor', 'dorian'],
  defaultMood: 'dark',
  rhythmStyle: 'bounce',
  defaultSwing: 0.48,
  defaultEnergy: 76,
  defaultComplexity: 0.62,
  melodyPool: ['grand-piano', 'brass-section', 'saxophone', 'electric-guitar'],
  chordPool: ['grand-piano', 'electric-piano', 'string-ensemble'],
  bassPool: ['electric-bass', 'double-bass', 'sub-bass'],
  counterPool: ['brass-section', 'cello', 'trumpet'],
  arpPool: ['pluck', 'harpsichord', 'nylon-guitar'],
  melodyInst: 'grand-piano',
  chordInst: 'electric-piano',
  bassInst: 'electric-bass',
  counterInst: 'brass-section',
  arpInst: 'pluck',
  drumGrammar: {
    kickAnchor: [0, 7, 10],
    kickOptional: [[3, 0.44], [8, 0.32], [11, 0.4], [14, 0.5]],
    snareAnchor: [4, 12],
    snareOptional: [[14, 0.2]],
    snareGhost: [[6, 0.34], [9, 0.38], [15, 0.32]],
    clapAnchor: [],
    clapOptional: [[4, 0.35], [12, 0.42]],
    hihatMode: 'eighths',
    hatRollChance: 0.14,
    openhatAnchor: [6],
    openhatOptional: [[14, 0.55]],
    tomAnchor: [],
    tomOptional: [[13, 0.35], [15, 0.48]],
    rimAnchor: [2, 10],
    rimOptional: [[14, 0.36]],
    crashDownbeat: true,
  },
  chordProgressions: [
    [0, 5, 3, 4],
    [0, 3, 6, 4],
    [0, 4, 3, 5],
  ],
  chordVoicing: 'seventh',
  chordRhythm: 'syncopated',
  bassStyle: 'boombap-finger',
};

export const BEAT_GENRE_PROFILES: Record<BeatGenre, BeatGenreProfile> = {
  'old-school-boombap': OLD_SCHOOL_BOOMBAP_PROFILE,
  boombap: BOOMBAP_MODERN_PROFILE,
  '90s-hip-hop': {
    id: '90s-hip-hop',
    label: '90s Hip-Hop',
    labelAr: 'هيب هوب التسعينات',
    bpm: 96,
    bpmRange: [88, 104],
    scaleId: 'natural-minor',
    preferredScales: ['natural-minor', 'pentatonic-minor', 'dorian'],
    defaultMood: 'energetic',
    rhythmStyle: 'bounce',
    defaultSwing: 0.46,
    defaultEnergy: 74,
    defaultComplexity: 0.58,
    melodyPool: ['grand-piano', 'analog-lead', 'electric-guitar', 'saxophone'],
    chordPool: ['grand-piano', 'electric-piano', 'warm-pad'],
    bassPool: ['electric-bass', 'bass', 'sub-bass'],
    counterPool: ['brass-section', 'string-ensemble', 'electric-guitar'],
    arpPool: ['pluck', 'harpsichord', 'arp'],
    melodyInst: 'grand-piano',
    chordInst: 'electric-piano',
    bassInst: 'electric-bass',
    counterInst: 'brass-section',
    arpInst: 'pluck',
    drumGrammar: {
      kickAnchor: [0, 8],
      kickOptional: [[3, 0.55], [6, 0.42], [10, 0.62], [13, 0.3]],
      snareAnchor: [4, 12],
      snareOptional: [[10, 0.16]],
      snareGhost: [[5, 0.28], [14, 0.35]],
      clapAnchor: [4, 12],
      clapOptional: [],
      hihatMode: 'eighths',
      hatRollChance: 0.15,
      openhatAnchor: [6],
      openhatOptional: [[14, 0.6]],
      tomAnchor: [],
      tomOptional: [[11, 0.25], [15, 0.45]],
      rimAnchor: [2],
      rimOptional: [[11, 0.4]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 5, 3, 4],
      [0, 3, 6, 4],
      [0, 4, 5, 2],
    ],
    chordVoicing: 'seventh',
    chordRhythm: 'syncopated',
    bassStyle: 'boombap-finger',
  },
  'east-coast': {
    id: 'east-coast',
    label: 'East Coast Hip-Hop',
    labelAr: 'إيست كوست هيب هوب',
    bpm: 91,
    bpmRange: [84, 96],
    scaleId: 'harmonic-minor',
    preferredScales: ['harmonic-minor', 'natural-minor', 'dorian'],
    defaultMood: 'dark',
    rhythmStyle: 'straight',
    defaultSwing: 0.52,
    defaultEnergy: 76,
    defaultComplexity: 0.62,
    melodyPool: ['grand-piano', 'violin', 'cello', 'trumpet'],
    chordPool: ['grand-piano', 'string-ensemble', 'pipe-organ'],
    bassPool: ['double-bass', 'electric-bass', 'sub-bass'],
    counterPool: ['cello', 'saxophone', 'harp'],
    arpPool: ['harp', 'harpsichord', 'pluck'],
    melodyInst: 'grand-piano',
    chordInst: 'string-ensemble',
    bassInst: 'double-bass',
    counterInst: 'saxophone',
    arpInst: 'harp',
    drumGrammar: {
      kickAnchor: [0, 7, 10],
      kickOptional: [[2, 0.3], [8, 0.35], [14, 0.45]],
      snareAnchor: [4, 12],
      snareOptional: [],
      snareGhost: [[7, 0.35], [11, 0.45], [15, 0.3]],
      clapAnchor: [],
      clapOptional: [[12, 0.3]],
      hihatMode: 'boom-swing',
      hatRollChance: 0.12,
      openhatAnchor: [14],
      openhatOptional: [[2, 0.3]],
      tomAnchor: [],
      tomOptional: [[13, 0.35], [15, 0.5]],
      rimAnchor: [],
      rimOptional: [[6, 0.4], [10, 0.35]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 5, 3, 6],
      [0, 1, 4, 0],
      [0, 3, 4, 5],
    ],
    chordVoicing: 'ninth',
    chordRhythm: 'stab-offbeat',
    bassStyle: 'boombap-finger',
  },
  'west-coast': {
    id: 'west-coast',
    label: 'West Coast G-Funk',
    labelAr: 'ويست كوست جي فانك',
    bpm: 98,
    bpmRange: [90, 105],
    scaleId: 'dorian',
    preferredScales: ['dorian', 'natural-minor', 'pentatonic-minor'],
    defaultMood: 'chill',
    rhythmStyle: 'bounce',
    defaultSwing: 0.42,
    defaultEnergy: 72,
    defaultComplexity: 0.56,
    melodyPool: ['analog-lead', 'theremin', 'clavichord', 'electric-guitar'],
    chordPool: ['electric-piano', 'clavichord', 'warm-pad'],
    bassPool: ['bass', 'sub-bass', 'electric-bass'],
    counterPool: ['electric-guitar', 'brass-section', 'analog-lead'],
    arpPool: ['clavichord', 'pluck', 'arp'],
    melodyInst: 'analog-lead',
    chordInst: 'electric-piano',
    bassInst: 'bass',
    counterInst: 'electric-guitar',
    arpInst: 'clavichord',
    drumGrammar: {
      kickAnchor: [0, 10],
      kickOptional: [[3, 0.5], [6, 0.45], [14, 0.5]],
      snareAnchor: [4, 12],
      snareOptional: [],
      snareGhost: [[9, 0.3], [15, 0.28]],
      clapAnchor: [4, 12],
      clapOptional: [],
      hihatMode: 'sixteenths',
      hatRollChance: 0.14,
      openhatAnchor: [6, 14],
      openhatOptional: [],
      tomAnchor: [14],
      tomOptional: [[11, 0.4], [15, 0.4]],
      rimAnchor: [2, 10],
      rimOptional: [[7, 0.4]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 3, 4, 3],
      [0, 6, 5, 4],
      [0, 2, 5, 4],
    ],
    chordVoicing: 'ninth',
    chordRhythm: 'syncopated',
    bassStyle: 'gfunk-synth',
  },
  trap: {
    id: 'trap',
    label: 'Modern Trap',
    labelAr: 'تراب عصري',
    bpm: 140,
    bpmRange: [128, 156],
    scaleId: 'natural-minor',
    preferredScales: ['natural-minor', 'phrygian', 'harmonic-minor'],
    defaultMood: 'dark',
    rhythmStyle: 'bounce',
    defaultSwing: 0.08,
    defaultEnergy: 80,
    defaultComplexity: 0.65,
    melodyPool: ['fm-bell', 'pluck', 'grand-piano', 'flute'],
    chordPool: ['velvet-pad', 'warm-pad', 'choir'],
    bassPool: ['808-sub', 'sub-bass'],
    counterPool: ['arp', 'fm-bell', 'string-ensemble'],
    arpPool: ['arp', 'pluck', 'celesta'],
    melodyInst: 'fm-bell',
    chordInst: 'velvet-pad',
    bassInst: '808-sub',
    counterInst: 'analog-lead',
    arpInst: 'arp',
    drumGrammar: {
      kickAnchor: [0, 10],
      kickOptional: [[3, 0.6], [7, 0.5], [14, 0.55]],
      snareAnchor: [8],
      snareOptional: [[14, 0.25]],
      snareGhost: [[5, 0.22], [11, 0.3], [15, 0.32]],
      clapAnchor: [8],
      clapOptional: [[12, 0.18]],
      hihatMode: 'trap-roll',
      hatRollChance: 0.48,
      openhatAnchor: [6],
      openhatOptional: [[14, 0.65]],
      tomAnchor: [],
      tomOptional: [[13, 0.3], [15, 0.45]],
      rimAnchor: [3],
      rimOptional: [[11, 0.55]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 5, 3, 4],
      [0, 1, 5, 4],
      [0, 6, 5, 3],
    ],
    chordVoicing: 'triad',
    chordRhythm: 'whole',
    bassStyle: '808-glide',
  },
  drill: {
    id: 'drill',
    label: 'UK / Arabic Drill',
    labelAr: 'دريل',
    bpm: 142,
    bpmRange: [136, 148],
    scaleId: 'phrygian',
    preferredScales: ['phrygian', 'harmonic-minor', 'hijaz'],
    defaultMood: 'dark',
    rhythmStyle: 'syncopated',
    defaultSwing: 0.06,
    defaultEnergy: 84,
    defaultComplexity: 0.7,
    melodyPool: ['grand-piano', 'violin', 'choir', 'cello'],
    chordPool: ['string-ensemble', 'choir', 'velvet-pad'],
    bassPool: ['808-sub', 'sub-bass'],
    counterPool: ['fm-bell', 'violin', 'harp'],
    arpPool: ['pluck', 'harpsichord', 'arp'],
    melodyInst: 'grand-piano',
    chordInst: 'string-ensemble',
    bassInst: '808-sub',
    counterInst: 'fm-bell',
    arpInst: 'pluck',
    drumGrammar: {
      kickAnchor: [0, 10],
      kickOptional: [[3, 0.72], [6, 0.35], [13, 0.52]],
      snareAnchor: [4, 11],
      snareOptional: [[15, 0.25]],
      snareGhost: [[7, 0.3], [14, 0.42]],
      clapAnchor: [4, 11],
      clapOptional: [],
      hihatMode: 'drill-skip',
      hatRollChance: 0.55,
      openhatAnchor: [7],
      openhatOptional: [[15, 0.6]],
      tomAnchor: [],
      tomOptional: [[12, 0.35], [14, 0.45]],
      rimAnchor: [1, 9],
      rimOptional: [[6, 0.5], [13, 0.4]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 1, 0, 6],
      [0, 5, 1, 4],
      [0, 3, 1, 0],
    ],
    chordVoicing: 'triad',
    chordRhythm: 'half',
    bassStyle: '808-glide',
  },
  'egyptian-trap': {
    id: 'egyptian-trap',
    label: 'Egyptian Trap',
    labelAr: 'تراب مصري',
    bpm: 138,
    bpmRange: [128, 146],
    scaleId: 'hijaz',
    preferredScales: ['hijaz', 'phrygian', 'bayati', 'harmonic-minor'],
    defaultMood: 'dark',
    rhythmStyle: 'bounce',
    defaultSwing: 0.14,
    defaultEnergy: 80,
    defaultComplexity: 0.66,
    melodyPool: ['plucks', 'oud', 'qanun', 'ney'],
    chordPool: ['velvet-pad', 'string-ensemble', 'oud'],
    bassPool: ['808-sub', 'sub-bass'],
    counterPool: ['fm-bell', 'ney', 'violin'],
    arpPool: ['qanun', 'plucks', 'arp'],
    melodyInst: 'plucks',
    chordInst: 'velvet-pad',
    bassInst: '808-sub',
    counterInst: 'ney',
    arpInst: 'qanun',
    drumGrammar: {
      kickAnchor: [0, 3, 10],
      kickOptional: [[6, 0.48], [7, 0.4], [14, 0.55]],
      snareAnchor: [8],
      snareOptional: [[12, 0.32]],
      snareGhost: [[5, 0.3], [11, 0.36], [15, 0.35]],
      clapAnchor: [8],
      clapOptional: [[4, 0.25], [12, 0.35]],
      hihatMode: 'trap-roll',
      hatRollChance: 0.44,
      openhatAnchor: [6],
      openhatOptional: [[14, 0.62]],
      tomAnchor: [13],
      tomOptional: [[2, 0.45], [7, 0.4], [15, 0.5]],
      rimAnchor: [2, 9],
      rimOptional: [[5, 0.4], [13, 0.5]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 1, 6, 0],
      [0, 3, 1, 0],
      [0, 5, 1, 4],
    ],
    chordVoicing: 'arabic-modal',
    chordRhythm: 'half',
    bassStyle: '808-glide',
  },
  mahraganat: {
    id: 'mahraganat',
    label: 'Mahraganat',
    labelAr: 'مهرجانات',
    bpm: 132,
    bpmRange: [122, 142],
    scaleId: 'bayati',
    preferredScales: ['bayati', 'hijaz', 'rast'],
    defaultMood: 'energetic',
    rhythmStyle: 'maqsoum',
    defaultSwing: 0.1,
    defaultEnergy: 92,
    defaultComplexity: 0.72,
    melodyPool: ['mizmar', 'super-saw', 'analog-lead', 'accordion'],
    chordPool: ['super-saw', 'string-ensemble', 'accordion'],
    bassPool: ['808-sub', 'bass'],
    counterPool: ['plucks', 'mizmar', 'brass-section'],
    arpPool: ['arp', 'qanun', 'pluck'],
    melodyInst: 'mizmar',
    chordInst: 'super-saw',
    bassInst: '808-sub',
    counterInst: 'accordion',
    arpInst: 'arp',
    drumGrammar: {
      kickAnchor: [0, 3, 6, 8],
      kickOptional: [[10, 0.55], [12, 0.7], [14, 0.45]],
      snareAnchor: [4, 12],
      snareOptional: [[10, 0.45], [14, 0.5]],
      snareGhost: [[7, 0.4], [15, 0.5]],
      clapAnchor: [4, 12],
      clapOptional: [[2, 0.3], [10, 0.4]],
      hihatMode: 'sixteenths',
      hatRollChance: 0.35,
      openhatAnchor: [6, 14],
      openhatOptional: [],
      tomAnchor: [2, 10],
      tomOptional: [[5, 0.55], [13, 0.65], [15, 0.7]],
      rimAnchor: [1, 5, 9, 13],
      rimOptional: [[7, 0.5], [15, 0.5]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 1, 6, 0],
      [0, 6, 5, 0],
      [0, 3, 6, 0],
    ],
    chordVoicing: 'power',
    chordRhythm: 'syncopated',
    bassStyle: '808-glide',
  },
  shaabi: {
    id: 'shaabi',
    label: 'Shaabi / Maqsoum',
    labelAr: 'شعبي / مقسوم',
    bpm: 118,
    bpmRange: [106, 130],
    scaleId: 'bayati',
    preferredScales: ['bayati', 'hijaz', 'rast', 'harmonic-minor'],
    defaultMood: 'energetic',
    rhythmStyle: 'maqsoum',
    defaultSwing: 0.16,
    defaultEnergy: 84,
    defaultComplexity: 0.64,
    melodyPool: ['accordion', 'oud', 'mizmar', 'violin'],
    chordPool: ['string-ensemble', 'accordion', 'oud'],
    bassPool: ['electric-bass', 'bass', '808-sub'],
    counterPool: ['qanun', 'ney', 'violin'],
    arpPool: ['qanun', 'plucks', 'marimba'],
    melodyInst: 'accordion',
    chordInst: 'string-ensemble',
    bassInst: 'electric-bass',
    counterInst: 'oud',
    arpInst: 'qanun',
    drumGrammar: {
      kickAnchor: [0, 6, 8],
      kickOptional: [[3, 0.65], [12, 0.65]],
      snareAnchor: [4, 10],
      snareOptional: [[14, 0.55]],
      snareGhost: [[7, 0.35], [15, 0.4]],
      clapAnchor: [4, 12],
      clapOptional: [],
      hihatMode: 'eighths',
      hatRollChance: 0.18,
      openhatAnchor: [6, 14],
      openhatOptional: [],
      tomAnchor: [2, 5, 13],
      tomOptional: [[7, 0.55], [10, 0.5], [15, 0.65]],
      rimAnchor: [2, 7, 13],
      rimOptional: [[11, 0.45]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 1, 6, 0],
      [0, 3, 1, 0],
      [0, 4, 1, 0],
    ],
    chordVoicing: 'arabic-modal',
    chordRhythm: 'strum',
    bassStyle: 'boombap-finger',
  },
  lofi: {
    id: 'lofi',
    label: 'Lo-Fi Chill',
    labelAr: 'لو فاي هادئ',
    bpm: 78,
    bpmRange: [68, 86],
    scaleId: 'major',
    preferredScales: ['major', 'dorian', 'natural-minor'],
    defaultMood: 'chill',
    rhythmStyle: 'halftime',
    defaultSwing: 0.56,
    defaultEnergy: 46,
    defaultComplexity: 0.48,
    melodyPool: ['electric-piano', 'kalimba', 'nylon-guitar', 'vibraphone'],
    chordPool: ['wurlitzer', 'electric-piano', 'warm-pad'],
    bassPool: ['sub-bass', 'electric-bass', 'double-bass'],
    counterPool: ['flute', 'celesta', 'nylon-guitar'],
    arpPool: ['kalimba', 'harp', 'celesta'],
    melodyInst: 'electric-piano',
    chordInst: 'wurlitzer',
    bassInst: 'sub-bass',
    counterInst: 'nylon-guitar',
    arpInst: 'kalimba',
    drumGrammar: {
      kickAnchor: [0],
      kickOptional: [[6, 0.55], [10, 0.68], [14, 0.25]],
      snareAnchor: [8],
      snareOptional: [],
      snareGhost: [[5, 0.3], [13, 0.35]],
      clapAnchor: [],
      clapOptional: [[8, 0.3]],
      hihatMode: 'boom-swing',
      hatRollChance: 0.05,
      openhatAnchor: [14],
      openhatOptional: [],
      tomAnchor: [],
      tomOptional: [[15, 0.2]],
      rimAnchor: [4, 12],
      rimOptional: [[10, 0.35]],
      crashDownbeat: false,
    },
    chordProgressions: [
      [3, 4, 2, 5],
      [0, 5, 1, 4],
      [0, 3, 4, 0],
    ],
    chordVoicing: 'ninth',
    chordRhythm: 'strum',
    bassStyle: 'rnb-warm',
  },
  house: {
    id: 'house',
    label: 'House / Club',
    labelAr: 'هاوس / كلوب',
    bpm: 124,
    bpmRange: [118, 130],
    scaleId: 'dorian',
    preferredScales: ['dorian', 'harmonic-minor', 'natural-minor', 'major'],
    defaultMood: 'energetic',
    rhythmStyle: 'straight',
    defaultSwing: 0.14,
    defaultEnergy: 84,
    defaultComplexity: 0.6,
    melodyPool: ['super-saw', 'analog-lead', 'piano' as CanonicalInstrumentId, 'grand-piano'].filter((x) => x !== 'piano') as CanonicalInstrumentId[],
    chordPool: ['grand-piano', 'hammond-organ', 'warm-pad'],
    bassPool: ['bass', 'sub-bass', 'analog-lead'],
    counterPool: ['pluck', 'fm-bell', 'super-saw'],
    arpPool: ['arp', 'pluck', 'fm-bell'],
    melodyInst: 'analog-lead',
    chordInst: 'grand-piano',
    bassInst: 'bass',
    counterInst: 'pluck',
    arpInst: 'arp',
    drumGrammar: {
      kickAnchor: [0, 4, 8, 12],
      kickOptional: [[15, 0.16]],
      snareAnchor: [],
      snareOptional: [[4, 0.4], [12, 0.45]],
      snareGhost: [[14, 0.25]],
      clapAnchor: [4, 12],
      clapOptional: [],
      hihatMode: 'offbeat',
      hatRollChance: 0.12,
      openhatAnchor: [2, 6, 10, 14],
      openhatOptional: [],
      tomAnchor: [],
      tomOptional: [[11, 0.35], [14, 0.4], [15, 0.45]],
      rimAnchor: [3, 11],
      rimOptional: [[6, 0.35], [14, 0.35]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 5, 3, 4],
      [0, 3, 5, 4],
      [0, 2, 3, 6],
    ],
    chordVoicing: 'seventh',
    chordRhythm: 'stab-offbeat',
    bassStyle: 'house-pump',
  },
  rnb: {
    id: 'rnb',
    label: 'R&B Soul',
    labelAr: 'آر أند بي',
    bpm: 92,
    bpmRange: [76, 104],
    scaleId: 'dorian',
    preferredScales: ['dorian', 'natural-minor', 'major'],
    defaultMood: 'sad',
    rhythmStyle: 'halftime',
    defaultSwing: 0.34,
    defaultEnergy: 62,
    defaultComplexity: 0.6,
    melodyPool: ['electric-piano', 'wurlitzer', 'nylon-guitar', 'saxophone'],
    chordPool: ['electric-piano', 'velvet-pad', 'warm-pad'],
    bassPool: ['sub-bass', '808-sub', 'electric-bass'],
    counterPool: ['electric-guitar', 'string-ensemble', 'flute'],
    arpPool: ['harp', 'celesta', 'pluck'],
    melodyInst: 'electric-piano',
    chordInst: 'velvet-pad',
    bassInst: 'sub-bass',
    counterInst: 'electric-guitar',
    arpInst: 'harp',
    drumGrammar: {
      kickAnchor: [0, 10],
      kickOptional: [[3, 0.42], [7, 0.4], [14, 0.35]],
      snareAnchor: [8],
      snareOptional: [[12, 0.25]],
      snareGhost: [[5, 0.25], [14, 0.3]],
      clapAnchor: [8],
      clapOptional: [],
      hihatMode: 'eighths',
      hatRollChance: 0.2,
      openhatAnchor: [14],
      openhatOptional: [[6, 0.4]],
      tomAnchor: [],
      tomOptional: [[13, 0.3], [15, 0.35]],
      rimAnchor: [4, 12],
      rimOptional: [[2, 0.3], [10, 0.3]],
      crashDownbeat: false,
    },
    chordProgressions: [
      [0, 5, 3, 1],
      [1, 4, 0, 5],
      [0, 3, 4, 2],
    ],
    chordVoicing: 'ninth',
    chordRhythm: 'strum',
    bassStyle: 'rnb-warm',
  },
  pop: {
    id: 'pop',
    label: 'Pop',
    labelAr: 'بوب',
    bpm: 112,
    bpmRange: [98, 126],
    scaleId: 'major',
    preferredScales: ['major', 'natural-minor'],
    defaultMood: 'energetic',
    rhythmStyle: 'straight',
    defaultSwing: 0.08,
    defaultEnergy: 78,
    defaultComplexity: 0.52,
    melodyPool: ['pluck', 'grand-piano', 'acoustic-guitar', 'super-saw'],
    chordPool: ['grand-piano', 'warm-pad', 'acoustic-guitar'],
    bassPool: ['electric-bass', 'bass', 'sub-bass'],
    counterPool: ['analog-lead', 'marimba', 'string-ensemble'],
    arpPool: ['arp', 'pluck', 'glockenspiel'],
    melodyInst: 'pluck',
    chordInst: 'grand-piano',
    bassInst: 'electric-bass',
    counterInst: 'analog-lead',
    arpInst: 'arp',
    drumGrammar: {
      kickAnchor: [0, 4, 8, 12],
      kickOptional: [[6, 0.3], [14, 0.35]],
      snareAnchor: [4, 12],
      snareOptional: [],
      snareGhost: [[14, 0.25]],
      clapAnchor: [4, 12],
      clapOptional: [],
      hihatMode: 'eighths',
      hatRollChance: 0.12,
      openhatAnchor: [6, 14],
      openhatOptional: [],
      tomAnchor: [],
      tomOptional: [[13, 0.3], [15, 0.45]],
      rimAnchor: [],
      rimOptional: [[2, 0.35], [10, 0.35]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 4, 5, 3],
      [5, 3, 0, 4],
      [0, 3, 5, 4],
    ],
    chordVoicing: 'triad',
    chordRhythm: 'syncopated',
    bassStyle: 'house-pump',
  },
  reggaeton: {
    id: 'reggaeton',
    label: 'Reggaeton / Dembow',
    labelAr: 'ريغيتون / ديمبو',
    bpm: 96,
    bpmRange: [88, 106],
    scaleId: 'harmonic-minor',
    preferredScales: ['harmonic-minor', 'natural-minor', 'phrygian'],
    defaultMood: 'energetic',
    rhythmStyle: 'syncopated',
    defaultSwing: 0.12,
    defaultEnergy: 82,
    defaultComplexity: 0.56,
    melodyPool: ['marimba', 'pluck', 'nylon-guitar', 'analog-lead'],
    chordPool: ['nylon-guitar', 'warm-pad', 'marimba'],
    bassPool: ['808-sub', 'sub-bass'],
    counterPool: ['flute', 'trumpet', 'pluck'],
    arpPool: ['kalimba', 'marimba', 'pluck'],
    melodyInst: 'marimba',
    chordInst: 'nylon-guitar',
    bassInst: '808-sub',
    counterInst: 'flute',
    arpInst: 'kalimba',
    drumGrammar: {
      kickAnchor: [0, 4, 8, 12],
      kickOptional: [[14, 0.22]],
      snareAnchor: [3, 6, 11, 14],
      snareOptional: [],
      snareGhost: [[15, 0.2]],
      clapAnchor: [4, 12],
      clapOptional: [],
      hihatMode: 'dembow',
      hatRollChance: 0.1,
      openhatAnchor: [14],
      openhatOptional: [[6, 0.4]],
      tomAnchor: [6, 14],
      tomOptional: [[10, 0.35]],
      rimAnchor: [3, 6, 11, 14],
      rimOptional: [],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 5, 3, 4],
      [0, 3, 4, 4],
      [0, 6, 5, 4],
    ],
    chordVoicing: 'triad',
    chordRhythm: 'stab-offbeat',
    bassStyle: 'dembow-sub',
  },
  afrobeat: {
    id: 'afrobeat',
    label: 'Afrobeat / Amapiano',
    labelAr: 'أفروبيت / أمابيانو',
    bpm: 108,
    bpmRange: [98, 118],
    scaleId: 'major',
    preferredScales: ['major', 'dorian', 'pentatonic-minor'],
    defaultMood: 'chill',
    rhythmStyle: 'syncopated',
    defaultSwing: 0.38,
    defaultEnergy: 76,
    defaultComplexity: 0.62,
    melodyPool: ['kalimba', 'marimba', 'electric-guitar', 'saxophone'],
    chordPool: ['electric-piano', 'warm-pad', 'nylon-guitar'],
    bassPool: ['sub-bass', '808-sub', 'electric-bass'],
    counterPool: ['flute', 'trumpet', 'marimba'],
    arpPool: ['kalimba', 'pluck', 'marimba'],
    melodyInst: 'kalimba',
    chordInst: 'electric-piano',
    bassInst: 'sub-bass',
    counterInst: 'saxophone',
    arpInst: 'marimba',
    drumGrammar: {
      kickAnchor: [0, 10],
      kickOptional: [[3, 0.45], [6, 0.55], [14, 0.4]],
      snareAnchor: [6],
      snareOptional: [[12, 0.45]],
      snareGhost: [[9, 0.3], [15, 0.3]],
      clapAnchor: [12],
      clapOptional: [[4, 0.3]],
      hihatMode: 'afro-shaker',
      hatRollChance: 0.14,
      openhatAnchor: [14],
      openhatOptional: [[6, 0.35]],
      tomAnchor: [3, 11],
      tomOptional: [[7, 0.5], [14, 0.5]],
      rimAnchor: [3, 6, 12],
      rimOptional: [[9, 0.45], [15, 0.4]],
      crashDownbeat: false,
    },
    chordProgressions: [
      [0, 3, 5, 4],
      [0, 4, 3, 4],
      [1, 4, 0, 3],
    ],
    chordVoicing: 'seventh',
    chordRhythm: 'syncopated',
    bassStyle: 'afro-log',
  },
  khaleeji: {
    id: 'khaleeji',
    label: 'Khaleeji Fusion',
    labelAr: 'خليجي حديث',
    bpm: 112,
    bpmRange: [100, 122],
    scaleId: 'rast',
    preferredScales: ['rast', 'bayati', 'hijaz'],
    defaultMood: 'epic',
    rhythmStyle: 'maqsoum',
    defaultSwing: 0.24,
    defaultEnergy: 76,
    defaultComplexity: 0.62,
    melodyPool: ['oud', 'string-ensemble', 'violin', 'ney'],
    chordPool: ['string-ensemble', 'velvet-pad', 'oud'],
    bassPool: ['electric-bass', 'sub-bass', 'bass'],
    counterPool: ['qanun', 'nylon-guitar', 'flute'],
    arpPool: ['qanun', 'harp', 'plucks'],
    melodyInst: 'oud',
    chordInst: 'string-ensemble',
    bassInst: 'electric-bass',
    counterInst: 'qanun',
    arpInst: 'harp',
    drumGrammar: {
      kickAnchor: [0, 6, 10],
      kickOptional: [[3, 0.55], [12, 0.4]],
      snareAnchor: [4, 12],
      snareOptional: [[8, 0.35]],
      snareGhost: [[7, 0.3], [15, 0.35]],
      clapAnchor: [4, 8, 12],
      clapOptional: [],
      hihatMode: 'eighths',
      hatRollChance: 0.15,
      openhatAnchor: [14],
      openhatOptional: [[6, 0.45]],
      tomAnchor: [2, 9],
      tomOptional: [[5, 0.45], [14, 0.5]],
      rimAnchor: [3, 7, 11],
      rimOptional: [[14, 0.4]],
      crashDownbeat: true,
    },
    chordProgressions: [
      [0, 3, 6, 0],
      [0, 1, 5, 0],
      [0, 4, 3, 0],
    ],
    chordVoicing: 'arabic-modal',
    chordRhythm: 'strum',
    bassStyle: 'boombap-finger',
  },
};

export const BEAT_GENRE_DEFAULTS = BEAT_GENRE_PROFILES;

export function getGenreProfile(genre: BeatGenre): BeatGenreProfile {
  return BEAT_GENRE_PROFILES[genre] ?? BEAT_GENRE_PROFILES['90s-hip-hop'];
}

export interface ParsedPromptBeatSpec {
  config: BeatGenConfig;
  matchStatus: 'exact' | 'inferred' | 'fallback-closest';
  interpretedSpec: string;
  unmatchedNotice?: string;
  conflictNote?: string;
  extractedFields: Partial<Record<'genre' | 'bpm' | 'keyRoot' | 'scaleId' | 'mood' | 'bars' | 'rhythmStyle', boolean>>;
  preferredInstruments: Partial<Record<'melody' | 'chords' | 'bass' | 'counter' | 'arp', CanonicalInstrumentId>>;
}

const ARABIC_INDIC_ZERO = 0x0660;
const EXT_ARABIC_INDIC_ZERO = 0x06f0;

export function normalizeBeatPromptText(raw: string): string {
  let digitsNormalized = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      digitsNormalized += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXT_ARABIC_INDIC_ZERO && code <= EXT_ARABIC_INDIC_ZERO + 9) {
      digitsNormalized += String(code - EXT_ARABIC_INDIC_ZERO);
    } else {
      digitsNormalized += raw[i];
    }
  }
  return digitsNormalized
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // strip tashkeel & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

const WB_START = '(?:^|[^\\p{L}\\p{N}_])';
const WB_END = '(?=$|[^\\p{L}\\p{N}_])';

function wb(pattern: string): RegExp {
  return new RegExp(`${WB_START}(?:${pattern})${WB_END}`, 'iu');
}

// Note: more specific & trap rules MUST appear before generic hip-hop / pop rules.
const GENRE_KEYWORD_RULES: Array<[RegExp, BeatGenre]> = [
  [wb('egyptian\\s*trap|cairo\\s*trap|تراب\\s*مصري|مهرجان\\s*تراب'), 'egyptian-trap'],
  [wb('mahraganat|mahragan|electro\\s*shaabi|مهرجانات|مهرجان'), 'mahraganat'],
  [wb('shaabi|maqsoum|شعبي|مقسوم|طرب'), 'shaabi'],
  [wb('old\\s*school(?:\\s*boom\\s*bap)?|oldschool(?:\\s*boombap)?|dilla|اولد\\s*سكول(?:\\s*بوم\\s*باب)?'), 'old-school-boombap'],
  [wb('modern\\s*boom\\s*bap|boom\\s*bap|boombap|بوم\\s*باب'), 'boombap'],
  [wb('east\\s*coast|new\\s*york\\s*hip\\s*hop|ny\\s*hip\\s*hop|ايست\\s*كوست'), 'east-coast'],
  [wb('west\\s*coast|g[-\\s]?funk|ويست\\s*كوست|جي\\s*فانك'), 'west-coast'],
  [wb('trap|تراب|تراپ'), 'trap'],
  [wb('drill|دريل'), 'drill'],
  [wb('90s\\s*hip\\s*hop|hip[-\\s]?hop|golden\\s*era|هيب\\s*هوب|راب|الراب'), '90s-hip-hop'],
  [wb('reggaeton|dembow|latin|ريغيتون|ديمبو'), 'reggaeton'],
  [wb('afrobeat|afrobeats|amapiano|افروبيت|امابيانو'), 'afrobeat'],
  [wb('khaleeji|خليجي'), 'khaleeji'],
  [wb('lo[-\\s]?fi|lofi|chillhop|study\\s*beat|لو\\s*فاي|لوفاي'), 'lofi'],
  [wb('deep\\s*house|tech\\s*house|house|club|edm|هاوس|كلوب'), 'house'],
  [wb('r&b|rnb|neo[-\\s]?soul|soul|ار\\s*اند\\s*بي|سول'), 'rnb'],
  [wb('synth\\s*pop|dance\\s*pop|pop|بوب'), 'pop'],
];

const INSTRUMENT_KEYWORD_RULES: Array<[RegExp, 'melody' | 'chords' | 'bass' | 'counter', CanonicalInstrumentId]> = [
  [wb('oud|عود|العود'), 'melody', 'oud'],
  [wb('qanun|قانون|القانون'), 'melody', 'qanun'],
  [wb('ney|ناي|الناي'), 'melody', 'ney'],
  [wb('mizmar|مزمار|المزمار'), 'melody', 'mizmar'],
  [wb('rhodes|electric\\s*piano|رودس'), 'chords', 'electric-piano'],
  [wb('piano|بيانو'), 'chords', 'grand-piano'],
  [wb('violin|كمان'), 'melody', 'violin'],
  [wb('cello|تشيلو'), 'counter', 'cello'],
  [wb('flute|فلوت|ناي\\s*غربي'), 'melody', 'flute'],
  [wb('sax|saxophone|ساكس'), 'melody', 'saxophone'],
  [wb('trumpet|ترومبيت'), 'counter', 'trumpet'],
  [wb('guitar|جيتار'), 'melody', 'nylon-guitar'],
  [wb('808|808s'), 'bass', '808-sub'],
  [wb('double\\s*bass|upright|كونترباص'), 'bass', 'double-bass'],
  [wb('bell|bells|اجراس'), 'melody', 'fm-bell'],
  [wb('marimba|ماريمبا'), 'melody', 'marimba'],
  [wb('kalimba|كاليمبا'), 'melody', 'kalimba'],
  [wb('choir|كورال'), 'chords', 'choir'],
  [wb('brass|نحاسيات'), 'counter', 'brass-section'],
  [wb('strings|اوتار|وتريات'), 'chords', 'string-ensemble'],
];

const KEY_NAME_MAP: Record<string, number> = {
  c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5,
  'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11,
};

function isValidExplicitBpm(n: number): boolean {
  return Number.isFinite(n) && n >= 40 && n <= 240;
}

export function extractPromptBpm(normalizedPrompt: string): number | undefined {
  // 1. Explicit number followed by BPM / Arabic tempo unit
  const suffixMatch = normalizedPrompt.match(
    /(?:^|[^\p{L}\p{N}_])(\d{2,3})\s*(?:bpm|بي\s*بي\s*ام|تيمبو|tempo)(?=$|[^\p{L}\p{N}_])/iu
  );
  if (suffixMatch?.[1]) {
    const n = Number(suffixMatch[1]);
    if (isValidExplicitBpm(n)) return n;
  }

  // 2. Tempo keyword followed by number (e.g. "بسرعة 120", "ايقاع 96", "tempo: 138")
  const prefixMatch = normalizedPrompt.match(
    /(?:^|[^\p{L}\p{N}_])(?:bpm|بي\s*بي\s*ام|ايقاع|تيمبو|سرعه|بسرعه|tempo|speed)\s*[:=\-]?\s*(\d{2,3})(?=$|[^\p{L}\p{N}_])/iu
  );
  if (prefixMatch?.[1]) {
    const n = Number(prefixMatch[1]);
    if (isValidExplicitBpm(n)) return n;
  }

  // 3. Contextual standalone number in 40..240 that is NOT bars, NOT 808/909/303/707, and NOT 90s/80s
  const strippedBars = normalizedPrompt.replace(
    /\d{1,3}\s*(?:bars?|bar|بار|بارات|موازير|steps?|step|خطوه)\b/giu,
    ' '
  );
  const candidates = strippedBars.matchAll(/(?:^|[^\p{L}\p{N}_])(\d{2,3})(?!s(?=$|[^\p{L}\p{N}_]))(?=$|[^\p{L}\p{N}_])/giu);
  for (const m of candidates) {
    const n = Number(m[1]);
    if (isValidExplicitBpm(n)) {
      return n;
    }
  }
  return undefined;
}

function inferClosestGenreFromUnmatchedPrompt(
  norm: string,
  bpmExplicit?: number
): { genre: BeatGenre; inferred: boolean } {
  if (wb('jazz|vintage|vinyl|sample|dusty|جيز|فينتج').test(norm)) {
    return { genre: 'old-school-boombap', inferred: true };
  }
  if (wb('chill|study|sleep|rain|ambient|soft|هادئ|هادي|مطر|استرخاء|صباح').test(norm)) {
    return { genre: 'lofi', inferred: true };
  }
  if (wb('dance|party|club|festival|rave|electronic|حفله|رقص|نادي').test(norm)) {
    return { genre: 'house', inferred: true };
  }
  if (wb('arabic|oriental|desert|maqam|middle\\s*east|عربي|شرقي|مقام').test(norm)) {
    return { genre: bpmExplicit && bpmExplicit >= 122 ? 'egyptian-trap' : 'shaabi', inferred: true };
  }
  if (wb('dark|heavy|aggressive|hard|808|مظلم|عنيف').test(norm)) {
    return { genre: bpmExplicit && bpmExplicit < 110 ? 'boombap' : 'trap', inferred: true };
  }
  if (bpmExplicit) {
    if (bpmExplicit <= 84) return { genre: 'lofi', inferred: false };
    if (bpmExplicit <= 98) return { genre: '90s-hip-hop', inferred: false };
    if (bpmExplicit <= 116) return { genre: 'pop', inferred: false };
    if (bpmExplicit <= 130) return { genre: 'house', inferred: false };
    return { genre: 'trap', inferred: false };
  }
  return { genre: '90s-hip-hop', inferred: false };
}

export function parsePromptToBeatSpec(prompt: string, current: BeatGenConfig): ParsedPromptBeatSpec {
  const norm = normalizeBeatPromptText(prompt);
  let next: BeatGenConfig = {
    ...current,
    layers: { ...current.layers },
  };
  let matchStatus: ParsedPromptBeatSpec['matchStatus'] = 'fallback-closest';
  let matchedGenre: BeatGenre | null = null;
  const extractedFields: ParsedPromptBeatSpec['extractedFields'] = {};

  for (const [rx, genre] of GENRE_KEYWORD_RULES) {
    if (rx.test(norm)) {
      matchedGenre = genre;
      matchStatus = 'exact';
      extractedFields.genre = true;
      break;
    }
  }

  const explicitBpm = extractPromptBpm(norm);
  let unmatchedNotice: string | undefined;

  if (!matchedGenre) {
    const res = inferClosestGenreFromUnmatchedPrompt(norm, explicitBpm);
    matchedGenre = res.genre;
    matchStatus = res.inferred ? 'inferred' : 'fallback-closest';
    if (!res.inferred) {
      const pLabel = getGenreProfile(matchedGenre).label;
      unmatchedNotice = `Prompt did not name a genre; using closest profile (${pLabel})`;
    }
  }

  const profile = getGenreProfile(matchedGenre);
  next = {
    ...next,
    genre: matchedGenre,
    bpm: profile.bpm,
    scaleId: profile.scaleId,
    mood: profile.defaultMood,
    rhythmStyle: profile.rhythmStyle,
    swing: profile.defaultSwing,
    energy: profile.defaultEnergy,
    complexity: profile.defaultComplexity,
  };

  if (explicitBpm !== undefined && isValidExplicitBpm(explicitBpm)) {
    next.bpm = Math.round(explicitBpm);
    extractedFields.bpm = true;
  } else if (wb('very\\s*fast|double\\s*time|سريع\\s*جدا').test(norm)) {
    next.bpm = Math.min(240, Math.round(next.bpm * 1.12));
    extractedFields.bpm = true;
  } else if (wb('slow|half\\s*tempo|بطيء|هادي').test(norm)) {
    next.bpm = Math.max(40, Math.round(next.bpm * 0.86));
    extractedFields.bpm = true;
  }

  // Bars 1..32
  const barsMatch = norm.match(
    /(?:^|[^\p{L}\p{N}_])([1-9]|[12][0-9]|3[0-2])\s*(?:bars?|bar|بار|بارات|موازير)(?=$|[^\p{L}\p{N}_])/iu
  );
  if (barsMatch?.[1]) {
    const b = Number(barsMatch[1]);
    if (b >= 1 && b <= 32) {
      next.bars = b;
      extractedFields.bars = true;
    }
  }

  // Scale / Maqam
  const scaleRules: Array<[RegExp, ScaleId]> = [
    [wb('hijaz\\s*kar|حجاز\\s*كار'), 'hijaz-kar'],
    [wb('hijaz|حجاز|الحجاز'), 'hijaz'],
    [wb('saba|صبا|الصبا'), 'saba'],
    [wb('nawa\\s*athar|نوا\\s*أثر|نوا\\s*اثر'), 'nawa-athar'],
    [wb('nikriz|نكريز'), 'nikriz'],
    [wb('melodic\\s*minor|ميلوديك'), 'melodic-minor'],
    [wb('major\\s*pentatonic|خماسي\\s*ميجور'), 'pentatonic-major'],
    [wb('blues\\s*scale|سلم\\s*البلوز'), 'blues'],
    [wb('lydian|ليديان'), 'lydian'],
    [wb('mixolydian|ميكسوليديان'), 'mixolydian'],
    [wb('bayati|بياتي|البياتي'), 'bayati'],
    [wb('rast|راست|الراست'), 'rast'],
    [wb('kurd|phrygian|كرد|الكرد'), 'phrygian'],
    [wb('harmonic(?:\\s*minor)?|هارمونيك'), 'harmonic-minor'],
    [wb('dorian|دوريان'), 'dorian'],
    [wb('pentatonic|خماسي'), 'pentatonic-minor'],
    [wb('major|happy|عجم|مبهج'), 'major'],
    [wb('minor|nahawand|نهاوند|مينور'), 'natural-minor'],
  ];
  for (const [rx, scaleId] of scaleRules) {
    if (rx.test(norm)) {
      next.scaleId = scaleId;
      extractedFields.scaleId = true;
      break;
    }
  }

  // Musical key letter e.g. "in C# minor", "key F#", "D hijaz", "Am"
  const keyExplicit =
    norm.match(/\b(?:in|key\s*(?:of)?)\s*([a-g][#b]?)(?:\s*(?:major|minor|maj|min|m|hijaz|bayati|kurd|rast|dorian))?\b/i) ??
    norm.match(/\b([a-g][#b]?)\s*(?:major|minor|hijaz|bayati|phrygian|dorian|rast|scale)\b/i) ??
    norm.match(/\b([a-g][#b]?m)\b/);
  if (keyExplicit?.[1]) {
    const rawKey = keyExplicit[1].toLowerCase().replace(/m$/, '');
    if (rawKey in KEY_NAME_MAP) {
      next.keyRoot = KEY_NAME_MAP[rawKey];
      extractedFields.keyRoot = true;
    }
  }

  // Mood
  const moodRules: Array<[RegExp, BeatMood]> = MOODS.map((m) => [wb(m.words), m.id]);
  for (const [rx, mood] of moodRules) {
    if (rx.test(norm)) {
      next.mood = mood;
      extractedFields.mood = true;
      if (mood === 'chill') next.energy = Math.min(next.energy, 58);
      if (mood === 'energetic') next.energy = Math.max(next.energy, 84);
      break;
    }
  }

  if (wb('maqsoum|مقسوم').test(norm)) {
    next.rhythmStyle = 'maqsoum';
    extractedFields.rhythmStyle = true;
  } else if (wb('halftime|half\\s*time').test(norm)) {
    next.rhythmStyle = 'halftime';
    extractedFields.rhythmStyle = true;
  } else if (wb('swing|swung|bouncy|human|لايف|سوينج').test(norm)) {
    next.swing = Math.max(next.swing ?? 0.35, 0.5);
  }

  // Preferred instruments parsed from prompt
  const preferredInstruments: ParsedPromptBeatSpec['preferredInstruments'] = {};
  for (const [rx, slot, instId] of INSTRUMENT_KEYWORD_RULES) {
    if (rx.test(norm) && !preferredInstruments[slot]) {
      preferredInstruments[slot] = instId;
    }
  }

  let conflictNote: string | undefined;
  if (
    extractedFields.bpm &&
    (next.bpm < profile.bpmRange[0] || next.bpm > profile.bpmRange[1])
  ) {
    conflictNote = `Requested ${next.bpm} BPM is outside typical ${profile.label} range (${profile.bpmRange[0]}–${profile.bpmRange[1]} BPM); honoring ${next.bpm} BPM.`;
  }

  const keyName = NOTE_NAMES[((next.keyRoot % 12) + 12) % 12];
  const interpretedSpec = `${profile.label} · ${next.bpm} BPM · ${keyName} ${next.scaleId} · ${next.bars} bars · ${next.mood}`;

  return {
    config: next,
    matchStatus,
    interpretedSpec,
    unmatchedNotice,
    conflictNote,
    extractedFields,
    preferredInstruments,
  };
}

export interface EffectiveBeatResolution {
  config: BeatGenConfig;
  parsedSpec: ParsedPromptBeatSpec;
  interpretedSpec: string;
  unmatchedNotice?: string;
  conflictNote?: string;
}

/**
 * Resolves effective beat spec with strict precedence per field:
 * Manual field override > Prompt extracted field > Active genre profile default.
 */
export function resolveEffectiveBeatSpec(
  prompt: string,
  panelConfig: BeatGenConfig,
  manualFields: Partial<Record<'genre' | 'bpm' | 'keyRoot' | 'scaleId' | 'mood' | 'bars' | 'rhythmStyle', boolean>>
): EffectiveBeatResolution {
  const parsed = parsePromptToBeatSpec(prompt, panelConfig);
  const genre = manualFields.genre ? panelConfig.genre : parsed.config.genre;
  const profile = getGenreProfile(genre);

  const bpm = manualFields.bpm
    ? Math.max(40, Math.min(240, Math.round(panelConfig.bpm || profile.bpm)))
    : parsed.extractedFields.bpm
    ? parsed.config.bpm
    : profile.bpm;

  const scaleId = manualFields.scaleId
    ? panelConfig.scaleId
    : parsed.extractedFields.scaleId
    ? parsed.config.scaleId
    : profile.scaleId;

  const keyRoot = manualFields.keyRoot
    ? panelConfig.keyRoot
    : parsed.extractedFields.keyRoot
    ? parsed.config.keyRoot
    : panelConfig.keyRoot;

  const mood = manualFields.mood
    ? panelConfig.mood
    : parsed.extractedFields.mood
    ? parsed.config.mood
    : profile.defaultMood;

  const rhythmStyle = manualFields.rhythmStyle
    ? panelConfig.rhythmStyle
    : parsed.extractedFields.rhythmStyle
    ? parsed.config.rhythmStyle
    : profile.rhythmStyle;

  const bars = manualFields.bars
    ? panelConfig.bars
    : parsed.extractedFields.bars
    ? parsed.config.bars
    : panelConfig.bars;

  const effectiveConfig: BeatGenConfig = {
    ...panelConfig,
    genre,
    bpm,
    keyRoot,
    scaleId,
    mood,
    rhythmStyle,
    bars,
    swing: parsed.extractedFields.genre && !manualFields.genre ? parsed.config.swing : panelConfig.swing ?? profile.defaultSwing,
    energy: parsed.extractedFields.mood ? parsed.config.energy : panelConfig.energy,
    complexity: panelConfig.complexity ?? profile.defaultComplexity,
  };

  let conflictNote = parsed.conflictNote;
  if (!conflictNote && (bpm < profile.bpmRange[0] || bpm > profile.bpmRange[1])) {
    conflictNote = `Selected ${bpm} BPM is outside typical ${profile.label} range (${profile.bpmRange[0]}–${profile.bpmRange[1]} BPM); honoring ${bpm} BPM.`;
  }

  const keyName = NOTE_NAMES[((effectiveConfig.keyRoot % 12) + 12) % 12];
  const interpretedSpec = `${profile.label} · ${effectiveConfig.bpm} BPM · ${keyName} ${effectiveConfig.scaleId} · ${effectiveConfig.bars} bars · ${effectiveConfig.mood}`;

  return {
    config: effectiveConfig,
    parsedSpec: {
      ...parsed,
      config: effectiveConfig,
      interpretedSpec,
      conflictNote,
      unmatchedNotice: manualFields.genre ? undefined : parsed.unmatchedNotice,
    },
    interpretedSpec,
    unmatchedNotice: manualFields.genre ? undefined : parsed.unmatchedNotice,
    conflictNote,
  };
}

export interface CompactGenreBlueprint {
  genre: BeatGenre;
  label: string;
  typicalBpmRange: [number, number];
  kickAnchorSteps: number[];
  snareAnchorSteps: number[];
  clapAnchorSteps: number[];
  hihatStyle: HihatGrammarMode;
  chordRhythm: ChordRhythmMode;
  bassStyle: BassStyleMode;
  recommendedInstruments: {
    melody: CanonicalInstrumentId[];
    chords: CanonicalInstrumentId[];
    bass: CanonicalInstrumentId[];
    counter: CanonicalInstrumentId[];
  };
}

export function buildCompactGenreBlueprint(genre: BeatGenre): CompactGenreBlueprint {
  const p = getGenreProfile(genre);
  return {
    genre: p.id,
    label: p.label,
    typicalBpmRange: p.bpmRange,
    kickAnchorSteps: p.drumGrammar.kickAnchor,
    snareAnchorSteps: p.drumGrammar.snareAnchor,
    clapAnchorSteps: p.drumGrammar.clapAnchor,
    hihatStyle: p.drumGrammar.hihatMode,
    chordRhythm: p.chordRhythm,
    bassStyle: p.bassStyle,
    recommendedInstruments: {
      melody: p.melodyPool.slice(0, 3),
      chords: p.chordPool.slice(0, 3),
      bass: p.bassPool.slice(0, 3),
      counter: p.counterPool.slice(0, 3),
    },
  };
}
