import { MidiNote, QuantizeGrid } from './types';

export type ScaleId =
  | 'chromatic'
  | 'major'
  | 'natural-minor'
  | 'harmonic-minor'
  | 'dorian'
  | 'phrygian'
  | 'hijaz'
  | 'bayati'
  | 'rast'
  | 'pentatonic-minor'
  | 'hijaz-kar'
  | 'saba'
  | 'nawa-athar'
  | 'nikriz'
  | 'melodic-minor'
  | 'lydian'
  | 'mixolydian'
  | 'pentatonic-major'
  | 'blues';

export type ChordType =
  | 'single'
  | 'maj'
  | 'min'
  | 'min7'
  | 'maj7'
  | 'dom7'
  | 'sus2'
  | 'sus4'
  | 'dim'
  | 'aug'
  | 'power';

export interface ScaleDef {
  id: ScaleId;
  name: string;
  nameAr: string;
  intervals: number[];
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const SCALES: ScaleDef[] = [
  { id: 'natural-minor', name: 'Natural Minor', nameAr: 'نهاوند / مينور طبيعي', intervals: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'harmonic-minor', name: 'Harmonic Minor', nameAr: 'نهاوند هارمونيك', intervals: [0, 2, 3, 5, 7, 8, 11] },
  { id: 'major', name: 'Major (Ionian)', nameAr: 'عجم / ميجور', intervals: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'dorian', name: 'Dorian', nameAr: 'دوريان', intervals: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'phrygian', name: 'Phrygian / Kurd', nameAr: 'كرد / فريجيان', intervals: [0, 1, 3, 5, 7, 8, 10] },
  { id: 'hijaz', name: 'Hijaz (Maqam)', nameAr: 'مقام حجاز', intervals: [0, 1, 4, 5, 7, 8, 10] },
  { id: 'bayati', name: 'Bayati (Maqam)', nameAr: 'مقام بياتي', intervals: [0, 1, 3, 5, 7, 8, 10] },
  { id: 'rast', name: 'Rast (Maqam)', nameAr: 'مقام راست', intervals: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'pentatonic-minor', name: 'Minor Pentatonic', nameAr: 'خماسي مينور', intervals: [0, 3, 5, 7, 10] },
  { id: 'hijaz-kar', name: 'Hijaz Kar (Maqam)', nameAr: 'مقام حجاز كار', intervals: [0, 1, 4, 5, 7, 8, 11] },
  { id: 'saba', name: 'Saba (Maqam)', nameAr: 'مقام صبا', intervals: [0, 1, 3, 4, 7, 8, 10] },
  { id: 'nawa-athar', name: 'Nawa Athar (Maqam)', nameAr: 'مقام نوا أثر', intervals: [0, 2, 3, 6, 7, 8, 11] },
  { id: 'nikriz', name: 'Nikriz (Maqam)', nameAr: 'مقام نكريز', intervals: [0, 2, 3, 6, 7, 9, 10] },
  { id: 'melodic-minor', name: 'Melodic Minor', nameAr: 'مينور ميلوديك', intervals: [0, 2, 3, 5, 7, 9, 11] },
  { id: 'lydian', name: 'Lydian', nameAr: 'ليديان', intervals: [0, 2, 4, 6, 7, 9, 11] },
  { id: 'mixolydian', name: 'Mixolydian', nameAr: 'ميكسوليديان', intervals: [0, 2, 4, 5, 7, 9, 10] },
  { id: 'pentatonic-major', name: 'Major Pentatonic', nameAr: 'خماسي ميجور', intervals: [0, 2, 4, 7, 9] },
  { id: 'blues', name: 'Blues', nameAr: 'بلوز', intervals: [0, 3, 5, 6, 7, 10] },
  { id: 'chromatic', name: 'Chromatic (All Notes)', nameAr: 'كروماتيك', intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
];

const CHORD_INTERVALS: Record<ChordType, number[]> = {
  single: [0],
  maj: [0, 4, 7],
  min: [0, 3, 7],
  min7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  dom7: [0, 4, 7, 10],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  power: [0, 7],
};

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi: number): string {
  const safe = Math.max(0, Math.min(127, Math.round(midi)));
  const pc = ((safe % 12) + 12) % 12;
  const octave = Math.floor(safe / 12) - 1;
  return `${NOTE_NAMES[pc]}${octave}`;
}

export function isMidiInScale(midi: number, root: number, scaleId: ScaleId): boolean {
  if (scaleId === 'chromatic') return true;
  const scale = SCALES.find((s) => s.id === scaleId);
  if (!scale) return true;
  const pc = (((Math.round(midi) - root) % 12) + 12) % 12;
  return scale.intervals.includes(pc);
}

export function buildChordNotes(
  rootPitch: number,
  chordType: ChordType,
  startBeat: number,
  durationBeats: number,
  velocity = 100,
  idPrefix = 'note'
): MidiNote[] {
  const intervals = CHORD_INTERVALS[chordType] ?? [0];
  const now = Date.now().toString(36);
  const clampedVel = Math.max(1, Math.min(127, Math.round(velocity)));
  return intervals
    .map((iv, idx) => {
      const pitch = Math.max(12, Math.min(115, rootPitch + iv));
      return {
        id: `${idPrefix}-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        pitch,
        startBeat: Math.max(0, startBeat),
        durationBeats: Math.max(0.0625, durationBeats),
        velocity: clampedVel,
      };
    });
}

export function getQuantizeStepBeats(grid: QuantizeGrid | '1/8T' | '1/16T' | 'none'): number {
  switch (grid) {
    case '1/4':
      return 1;
    case '1/8':
      return 0.5;
    case '1/16':
      return 0.25;
    case '1/32':
      return 0.125;
    case '1/8T':
      return 1 / 3;
    case '1/16T':
      return 1 / 6;
    case 'off':
    case 'none':
    default:
      return 0;
  }
}

export function quantizeBeat(beat: number, grid: QuantizeGrid): number {
  const step = getQuantizeStepBeats(grid);
  if (step <= 0) return Math.max(0, Number(beat.toFixed(4)));
  return Math.max(0, Number((Math.round(beat / step) * step).toFixed(4)));
}

export function quantizeNotes(notes: MidiNote[], grid: QuantizeGrid): MidiNote[] {
  const step = getQuantizeStepBeats(grid);
  if (step <= 0) return notes.map((n) => ({ ...n }));
  return notes.map((n) => {
    const startBeat = Math.max(0, Number((Math.round(n.startBeat / step) * step).toFixed(4)));
    const qDur = Math.max(step, Number((Math.round(n.durationBeats / step) * step).toFixed(4)));
    return {
      ...n,
      startBeat,
      durationBeats: qDur,
    };
  });
}

export function humanizeNotes(
  notes: MidiNote[],
  maxTimingOffsetBeats = 0.025,
  maxVelOffset = 14,
  seed = 42
): MidiNote[] {
  let state = (seed >>> 0) || 1337;
  const nextRand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
  return notes.map((n) => {
    const dt = nextRand() * maxTimingOffsetBeats;
    const dv = Math.round(nextRand() * maxVelOffset);
    // Avoid zero-change by nudging tiny values cleanly
    const adjustedDt = Math.abs(dt) < 0.0005 ? (maxTimingOffsetBeats > 0 ? maxTimingOffsetBeats * 0.37 : 0) : dt;
    return {
      ...n,
      startBeat: Math.max(0, Number((n.startBeat + adjustedDt).toFixed(4))),
      velocity: Math.max(15, Math.min(127, Math.round(n.velocity + dv))),
    };
  });
}

export function getStepTimeWithSwing(
  stepIndex: number,
  bpm: number,
  swingAmount = 0
): number {
  const safeBpm = Math.max(40, Math.min(300, bpm || 120));
  const stepDur = 60 / safeBpm / 4; // 16th note duration in seconds
  const clampedSwing = Math.max(0, Math.min(1, swingAmount));
  const isOdd = Math.abs(stepIndex % 2) === 1;
  const swingDelay = isOdd ? stepDur * clampedSwing * 0.45 : 0;
  return stepIndex * stepDur + swingDelay;
}

export function formatTimecode(
  currentBeat: number,
  bpm: number,
  timeSignature: [number, number] = [4, 4]
): string {
  const safeBeat = Math.max(0, currentBeat);
  const beatsPerBar = Math.max(1, timeSignature[0] || 4);
  const bar = Math.floor(safeBeat / beatsPerBar) + 1;
  const beatInBar = Math.floor(safeBeat % beatsPerBar) + 1;
  const sixteenth = Math.floor((safeBeat - Math.floor(safeBeat)) * 4) + 1;
  const totalSec = (safeBeat * 60) / Math.max(40, Math.min(300, bpm || 120));
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((totalSec - Math.floor(totalSec)) * 10);
  return `${String(bar).padStart(3, '0')}:${beatInBar}:${sixteenth} · ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}
