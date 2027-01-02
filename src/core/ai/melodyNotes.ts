import { MidiNote } from '../types';

/** Turns the server's reply into safe piano-roll notes inside [from, totalBeats]. */
export function toMidiNotes(raw: unknown, from: number, totalBeats: number): MidiNote[] {
  if (!Array.isArray(raw)) return [];
  const stamp = Date.now().toString(36);
  return raw.flatMap((n: any, i) => {
    const pitch = Math.round(Number(n?.pitch));
    const start = Number(n?.start);
    const duration = Number(n?.duration);
    if (![pitch, start, duration].every(Number.isFinite) || duration <= 0) return [];
    if (pitch < 36 || pitch > 96 || start < from || start >= totalBeats) return [];
    const velocity = Number(n?.velocity);
    return [{
      id: `ai-melody-${stamp}-${i}`,
      pitch,
      startBeat: start,
      durationBeats: Math.min(duration, totalBeats - start),
      velocity: Number.isFinite(velocity) ? Math.max(1, Math.min(127, Math.round(velocity))) : 90,
    }];
  });
}
