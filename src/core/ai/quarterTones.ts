import type { ScaleId } from '../musicTheory';
import type { MidiNote } from '../types';

/** Semitone steps above the root (as listed in SCALES) that are really a quarter tone higher. */
const RAISED: Partial<Record<ScaleId, number[]>> = {
  rast: [3, 10],
  bayati: [1],
  saba: [1],
};

export function applyQuarterTones(notes: MidiNote[], keyRoot: number, scaleId: ScaleId): MidiNote[] {
  const raised = RAISED[scaleId] ?? [];
  return notes.map(({ cents: _old, ...n }) =>
    raised.includes((((n.pitch - keyRoot) % 12) + 12) % 12) ? { ...n, cents: 50 } : n
  );
}
