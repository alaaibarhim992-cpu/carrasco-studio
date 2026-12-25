import { getQuantizeStepBeats } from './musicTheory';
import { MidiNote, QuantizeGrid } from './types';

export function snapBeatValue(
  beat: number,
  grid: QuantizeGrid,
  snapEnabled = true
): number {
  if (!snapEnabled || grid === 'off' || (grid as string) === 'none') {
    return Math.max(0, Number(beat.toFixed(4)));
  }
  const step = getQuantizeStepBeats(grid);
  if (step <= 0) return Math.max(0, Number(beat.toFixed(4)));
  return Math.max(0, Number((Math.round(beat / step) * step).toFixed(4)));
}

export function moveMidiNote(
  notes: MidiNote[],
  noteId: string,
  targetPitch: number,
  targetStartBeat: number,
  minPitch = 24,
  maxPitch = 108
): MidiNote[] {
  const clampedPitch = Math.max(minPitch, Math.min(maxPitch, Math.round(targetPitch)));
  const clampedStart = Math.max(0, Number(targetStartBeat.toFixed(4)));
  return notes.map((n) =>
    n.id === noteId ? { ...n, pitch: clampedPitch, startBeat: clampedStart } : n
  );
}

export function trimLeftMidiNote(
  notes: MidiNote[],
  noteId: string,
  nextStartBeat: number,
  minDuration = 0.25
): MidiNote[] {
  return notes.map((n) => {
    if (n.id !== noteId) return n;
    const endBeat = n.startBeat + n.durationBeats;
    const clampedStart = Math.max(0, Math.min(endBeat - minDuration, nextStartBeat));
    return {
      ...n,
      startBeat: Number(clampedStart.toFixed(4)),
      durationBeats: Math.max(minDuration, Number((endBeat - clampedStart).toFixed(4))),
    };
  });
}

export function moveSelectedMidiNotes(
  notes: MidiNote[],
  selectedIds: Set<string>,
  pitchDelta: number,
  beatDelta: number,
  minPitch = 24,
  maxPitch = 108
): MidiNote[] {
  return notes.map((n) => {
    if (!selectedIds.has(n.id)) return n;
    return {
      ...n,
      pitch: Math.max(minPitch, Math.min(maxPitch, Math.round(n.pitch + pitchDelta))),
      startBeat: Math.max(0, Number((n.startBeat + beatDelta).toFixed(4))),
    };
  });
}

export function resizeMidiNote(
  notes: MidiNote[],
  noteId: string,
  nextDurationBeats: number,
  minDuration = 0.125
): MidiNote[] {
  const dur = Math.max(minDuration, Number(nextDurationBeats.toFixed(4)));
  return notes.map((n) => (n.id === noteId ? { ...n, durationBeats: dur } : n));
}

export function resizeSelectedMidiNotes(
  notes: MidiNote[],
  selectedIds: Set<string>,
  durationDelta: number,
  minDuration = 0.25
): MidiNote[] {
  return notes.map((n) => {
    if (!selectedIds.has(n.id)) return n;
    return {
      ...n,
      durationBeats: Math.max(
        minDuration,
        Number((n.durationBeats + durationDelta).toFixed(4))
      ),
    };
  });
}

export function updateMidiNoteVelocity(
  notes: MidiNote[],
  noteId: string,
  velocity: number
): MidiNote[] {
  const vel = Math.max(1, Math.min(127, Math.round(velocity)));
  return notes.map((n) => (n.id === noteId ? { ...n, velocity: vel } : n));
}

export function updateSelectedNotesVelocity(
  notes: MidiNote[],
  selectedIds: Set<string>,
  velocity: number
): MidiNote[] {
  const vel = Math.max(1, Math.min(127, Math.round(velocity)));
  return notes.map((n) => (selectedIds.has(n.id) ? { ...n, velocity: vel } : n));
}

export function selectNotesInRect(
  notes: MidiNote[],
  beatMin: number,
  beatMax: number,
  pitchMin: number,
  pitchMax: number
): string[] {
  const b0 = Math.min(beatMin, beatMax);
  const b1 = Math.max(beatMin, beatMax);
  const p0 = Math.min(pitchMin, pitchMax);
  const p1 = Math.max(pitchMin, pitchMax);
  return notes
    .filter((n) => {
      const nEnd = n.startBeat + n.durationBeats;
      return n.pitch >= p0 && n.pitch <= p1 && nEnd >= b0 && n.startBeat <= b1;
    })
    .map((n) => n.id);
}

export function computeAutoScrollTop(
  notes: MidiNote[],
  minPitch: number,
  maxPitch: number,
  rowHeight: number,
  visibleHeightPx: number
): number {
  const totalRows = Math.max(1, maxPitch - minPitch + 1);
  const maxScroll = Math.max(0, totalRows * rowHeight - visibleHeightPx);
  let targetPitch = Math.round((minPitch + maxPitch) / 2);
  if (notes.length > 0) {
    const sortedPitches = notes.map((n) => n.pitch).sort((a, b) => a - b);
    targetPitch = sortedPitches[Math.floor(sortedPitches.length / 2)];
  }
  const rowIndex = Math.max(0, maxPitch - targetPitch);
  const centerTop = rowIndex * rowHeight - visibleHeightPx * 0.5 + rowHeight * 0.5;
  return Math.max(0, Math.min(maxScroll, Math.round(centerTop)));
}

export function splitMidiNoteAtBeat(
  notes: MidiNote[],
  noteId: string,
  splitBeat: number,
  minDuration = 0.125,
  makeRightId?: () => string
): MidiNote[] {
  const idx = notes.findIndex((n) => n.id === noteId);
  if (idx === -1) return notes;
  const target = notes[idx];
  const endBeat = target.startBeat + target.durationBeats;
  if (splitBeat <= target.startBeat + minDuration || splitBeat >= endBeat - minDuration) {
    return notes;
  }
  const leftDur = Number((splitBeat - target.startBeat).toFixed(4));
  const rightDur = Number((endBeat - splitBeat).toFixed(4));
  const rightId =
    makeRightId?.() ?? `${target.id}-split-${Math.random().toString(36).slice(2, 6)}`;
  const leftNote: MidiNote = { ...target, durationBeats: leftDur };
  const rightNote: MidiNote = {
    ...target,
    id: rightId,
    startBeat: Number(splitBeat.toFixed(4)),
    durationBeats: rightDur,
  };
  const next = notes.slice();
  next.splice(idx, 1, leftNote, rightNote);
  return next;
}

export function volumeToDbLabel(gain: number): string {
  if (gain <= 0.0001) return '-∞ dB';
  const db = 20 * Math.log10(gain);
  const rounded = Math.abs(db) < 0.05 ? 0 : db;
  return `${rounded.toFixed(1)} dB`;
}

export interface TwoFingerState {
  dx: number;
  dy: number;
  midX: number;
  midY: number;
}

export function computeTwoFingerTransform(
  prev: TwoFingerState,
  curr: TwoFingerState
): { scaleX: number; scaleY: number; panDeltaX: number; panDeltaY: number } {
  const safeRatio = (a: number, b: number) => {
    if (a < 8 || b < 8) return 1;
    return Math.max(0.5, Math.min(2.0, b / a));
  };
  return {
    scaleX: safeRatio(prev.dx, curr.dx),
    scaleY: safeRatio(prev.dy, curr.dy),
    panDeltaX: prev.midX - curr.midX,
    panDeltaY: prev.midY - curr.midY,
  };
}
