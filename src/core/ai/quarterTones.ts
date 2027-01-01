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

export const hasQuarterTones = (scaleId: ScaleId): boolean => scaleId in RAISED;

/**
 * For the piano roll: tunes notes that are new or were moved to another pitch.
 * Untouched notes keep whatever tuning they already have.
 */
export function tuneEditedNotes(
  before: MidiNote[],
  after: MidiNote[],
  keyRoot: number,
  scaleId: ScaleId
): MidiNote[] {
  if (!hasQuarterTones(scaleId)) return after;
  const oldPitch = new Map(before.map((n) => [n.id, n.pitch]));
  return after.map((n) => (oldPitch.get(n.id) === n.pitch ? n : applyQuarterTones([n], keyRoot, scaleId)[0]));
}
