import type { BeatMood, MidiNote } from '../types';

export interface MoodDef {
  id: BeatMood;
  label: string;
  labelAr: string;
  /** Added to the energy slider: changes how busy the drums, melody and arpeggio are. */
  energy: number;
  velocity: number;
  /** Note length multiplier: below 1 is short and punchy, above 1 is long and smooth. */
  gate: number;
  /** Melody register shift in octaves. */
  octave: -1 | 0 | 1;
  /** Keep every note (0), or drop every Nth melody note to leave space. */
  thin: number;
  words: string;
}

export const MOODS: MoodDef[] = [
  { id: 'dark', label: 'Dark', labelAr: 'مظلم', energy: 0, velocity: 1, gate: 1, octave: -1, thin: 0, words: 'dark|haunting|sinister|evil|مظلم|داكن' },
  { id: 'sad', label: 'Sad', labelAr: 'حزين', energy: -15, velocity: 0.85, gate: 1.4, octave: 0, thin: 3, words: 'sad|emotional|melancholic|حزين|عاطفي' },
  { id: 'energetic', label: 'Energetic', labelAr: 'حماسي', energy: 15, velocity: 1.08, gate: 0.8, octave: 0, thin: 0, words: 'energetic|hype|hard|club|حماسي|قوي|صاخب' },
  { id: 'chill', label: 'Chill', labelAr: 'رايق', energy: -15, velocity: 0.82, gate: 1.15, octave: 0, thin: 4, words: 'chill|calm|relax|laid[-\\s]?back|smooth|هادي|هادئ|رايق|ناعم' },
  { id: 'epic', label: 'Epic', labelAr: 'ملحمي', energy: 10, velocity: 1.1, gate: 1.3, octave: 1, thin: 0, words: 'epic|cinematic|heroic|ملحمي' },
  { id: 'happy', label: 'Happy', labelAr: 'مبسوط', energy: 8, velocity: 1.02, gate: 0.7, octave: 1, thin: 0, words: 'cheerful|joyful|فرحان|مبسوط' },
  { id: 'romantic', label: 'Romantic', labelAr: 'رومانسي', energy: -10, velocity: 0.8, gate: 1.6, octave: 0, thin: 4, words: 'romantic|love|رومانسي|رومانسية' },
  { id: 'mysterious', label: 'Mysterious', labelAr: 'غامض', energy: -8, velocity: 0.78, gate: 0.55, octave: -1, thin: 3, words: 'mysterious|mystery|غامض' },
  { id: 'aggressive', label: 'Aggressive', labelAr: 'عنيف', energy: 22, velocity: 1.18, gate: 0.5, octave: -1, thin: 0, words: 'aggressive|angry|عنيف|شرس' },
  { id: 'dreamy', label: 'Dreamy', labelAr: 'حالم', energy: -20, velocity: 0.72, gate: 2, octave: 1, thin: 2, words: 'dreamy|ambient|ethereal|حالم' },
];

export const isBeatMood = (value: unknown): value is BeatMood => MOODS.some((m) => m.id === value);

export const getMood = (id: BeatMood): MoodDef => MOODS.find((m) => m.id === id) ?? MOODS[0];

export function applyMoodToNotes(
  notes: MidiNote[],
  mood: MoodDef,
  totalBeats: number,
  opts: { lead?: boolean; clamp?: (pitch: number) => number } = {}
): MidiNote[] {
  return notes
    .filter((_, i) => !(opts.lead && mood.thin && i % mood.thin === mood.thin - 1))
    .map((n) => ({
      ...n,
      pitch: opts.lead && opts.clamp ? opts.clamp(n.pitch + mood.octave * 12) : n.pitch,
      durationBeats: Math.max(0.125, Math.min(n.durationBeats * mood.gate, totalBeats - n.startBeat)),
      velocity: Math.max(30, Math.min(127, Math.round(n.velocity * mood.velocity))),
    }));
}
