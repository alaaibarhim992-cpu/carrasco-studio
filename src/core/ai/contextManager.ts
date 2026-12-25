import { NOTE_NAMES } from '../musicTheory';
import { MidiNote, ProjectState } from '../types';
import { detectScaleFromNotes } from './musicTheoryAi';
import { AIProjectContextSnapshot } from '../types';

function summarizeDetectedChords(notes: MidiNote[]): string[] {
  if (notes.length < 3) return [];
  const buckets = new Map<number, Set<number>>();
  for (const n of notes) {
    const qBeat = Math.round(n.startBeat * 2) / 2;
    let set = buckets.get(qBeat);
    if (!set) {
      set = new Set<number>();
      buckets.set(qBeat, set);
    }
    set.add(((n.pitch % 12) + 12) % 12);
  }
  const labels: string[] = [];
  for (const [, pcs] of buckets) {
    if (pcs.size < 3) continue;
    const sorted = Array.from(pcs).sort((a, b) => a - b);
    const root = sorted[0];
    const hasMinor3 = sorted.includes((root + 3) % 12);
    const hasMajor3 = sorted.includes((root + 4) % 12);
    const symbol = `${NOTE_NAMES[root]}${hasMinor3 && !hasMajor3 ? 'm' : ''}`;
    if (labels[labels.length - 1] !== symbol) {
      labels.push(symbol);
    }
    if (labels.length >= 8) break;
  }
  return labels;
}

/**
 * Builds a compact, privacy-safe project metadata & MIDI summary for the AI Assistant.
 * Never reads or forwards audio buffers, waveforms, or imported audio binary bytes.
 */
export function buildProjectContextSnapshot(project: ProjectState): AIProjectContextSnapshot {
  const allNotes = project.clips.flatMap((c) => (c.type === 'midi' && c.notes ? c.notes : []));
  const scaleEst = detectScaleFromNotes(allNotes);
  const hasAudioTakes =
    project.tracks.some((tr) => tr.takes.length > 0) ||
    project.clips.some((c) => c.type === 'audio');

  return {
    bpm: project.bpm,
    timeSignature: project.timeSignature,
    trackCount: project.tracks.length,
    totalMidiNotes: allNotes.length,
    hasAudioTakes,
    estimatedRoot: scaleEst.detectedRoot,
    estimatedScaleId: scaleEst.detectedScaleId,
    trackNames: project.tracks.map((t) => t.name),
    tracks: project.tracks.slice(0, 16).map((t) => ({
      id: t.id,
      name: t.name,
      type: t.type,
      instrument: String(t.instrument),
      busTarget: t.busTarget,
      volume: Number(t.volume.toFixed(2)),
      pan: Number(t.pan.toFixed(2)),
      mute: Boolean(t.mute),
      solo: Boolean(t.solo),
      effectTypes: t.effects.filter((fx) => fx.enabled).map((fx) => fx.type),
    })),
    masterVolume: Number((project.masterVolume ?? 1).toFixed(2)),
    masterEffectTypes: project.masterEffects.filter((fx) => fx.enabled).map((fx) => fx.type),
    patternNames: project.patterns.slice(0, 8).map((p) => p.name),
    detectedChords: summarizeDetectedChords(allNotes),
    genre: project.genre,
  };
}
