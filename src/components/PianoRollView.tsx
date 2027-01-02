import { applyQuarterTones, tuneEditedNotes } from '../core/ai/quarterTones';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Layers,
  Maximize2,
  Minimize2,
  MousePointer,
  Music2,
  Pencil,
  Plus,
  Redo2,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  VolumeX,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PianoAssistant } from './PianoAssistant';
import { AIPianoRollTheoryBar } from './AIPianoRollTheoryBar';
import { AIMelodyBox } from './AIMelodyBox';
import { audioEngine } from '../core/audioEngine';
import { useLivePlayhead } from '../core/useAudioTelemetry';
import {
  buildChordNotes,
  ChordType,
  humanizeNotes,
  isMidiInScale,
  midiToNoteName,
  NOTE_NAMES,
  quantizeNotes,
  ScaleId,
  SCALES,
} from '../core/musicTheory';
import {
  computeAutoScrollTop,
  moveMidiNote,
  moveSelectedMidiNotes,
  resizeMidiNote,
  resizeSelectedMidiNotes,
  selectNotesInRect,
  snapBeatValue,
  splitMidiNoteAtBeat,
  trimLeftMidiNote,
  updateMidiNoteVelocity,
  updateSelectedNotesVelocity,
  volumeToDbLabel,
} from '../core/pianoRollLogic';
import { INSTRUMENT_CATEGORIES, INSTRUMENTS, resolveInstrumentId } from '../core/presets';
import { computePianoGridDimensions } from '../core/viewportLayout';
import { useMultiTouchZoom } from '../hooks/useMultiTouchZoom';
import { useViewportOrientation } from '../hooks/useViewportOrientation';
import {
  Clip,
  InstrumentId,
  Language,
  MidiNote,
  ProjectState,
  QuantizeGrid,
  Track,
} from '../core/types';
import { UI_TEXT } from '../core/i18n';

interface PianoRollPlayheadLineProps {
  isPlaying: boolean;
  clipStartBeat: number;
  totalBeats: number;
  pxPerBeat: number;
  fallbackBeat: number;
  showFlag?: boolean;
}

const PianoRollPlayheadLine: React.FC<PianoRollPlayheadLineProps> = React.memo(
  ({ isPlaying, clipStartBeat, totalBeats, pxPerBeat, fallbackBeat, showFlag = false }) => {
    const liveBeat = useLivePlayhead(isPlaying, fallbackBeat);
    if (!isPlaying) return null;
    const localBeat = Math.max(0, Math.min(totalBeats, liveBeat - clipStartBeat));
    return (
      <div
        className="absolute top-0 bottom-0 w-[2px] bg-[var(--studio-playhead)] pointer-events-none z-20 shadow-[0_0_8px_var(--studio-accent-glow)]"
        style={{ left: `${localBeat * pxPerBeat}px` }}
      >
        {showFlag && (
          <div
            style={{ borderTopColor: 'var(--studio-playhead)' }}
            className="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[7px] -translate-x-[4px]"
          />
        )}
      </div>
    );
  }
);

interface PianoRollViewProps {
  project: ProjectState;
  currentBeat?: number;
  isPlaying: boolean;
  lang: Language;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onToggleSnap?: () => void;
  onChangeQuantize?: (q: QuantizeGrid) => void;
  onSelectTrack: (trackId: string) => void;
  onSelectClip: (clipId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateClipNotes: (clipId: string, notes: MidiNote[]) => void;
  onUpdateClipDuration: (clipId: string, durationBeats: number) => void;
  onCreateMidiClip: (trackId: string) => void;
  externalPressedPitches?: number[];
}

export type PianoRollTool = 'select' | 'draw' | 'split' | 'erase';

const MIN_PITCH = 36; // C2
const MAX_PITCH = 84; // C6
const KEY_COL_WIDTH = 56;
const VELOCITY_LANE_HEIGHT = 56;

export const PianoRollView: React.FC<PianoRollViewProps> = React.memo(({
  project,
  currentBeat = 0,
  isPlaying,
  lang,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onToggleSnap,
  onChangeQuantize,
  onSelectTrack,
  onSelectClip,
  onUpdateTrack,
  onUpdateClipNotes: saveClipNotes,
  onUpdateClipDuration,
  onCreateMidiClip,
  externalPressedPitches = [],
}) => {
  const t = UI_TEXT[lang];
  const midiTracks = project.tracks.filter((tr) => tr.type === 'midi');
  const rackTracks = midiTracks.length > 0 ? midiTracks : project.tracks;

  const selectedClipCandidate = useMemo(
    () =>
      project.clips.find(
        (c) =>
          c.id === project.selectedClipId &&
          (c.type === 'midi' || (c.notes && c.notes.length > 0))
      ),
    [project.clips, project.selectedClipId]
  );

  const activeTrack =
    project.tracks.find((tr) => tr.id === project.selectedTrackId) ??
    (selectedClipCandidate
      ? project.tracks.find((tr) => tr.id === selectedClipCandidate.trackId)
      : undefined) ??
    midiTracks[0] ??
    project.tracks[0];

  const trackClips = useMemo(
    () =>
      project.clips.filter(
        (c) =>
          c.trackId === activeTrack?.id &&
          (c.type === 'midi' || (c.notes && c.notes.length > 0))
      ),
    [project.clips, activeTrack?.id]
  );

  const activeClip: Clip | undefined =
    (selectedClipCandidate && selectedClipCandidate.trackId === activeTrack?.id
      ? selectedClipCandidate
      : undefined) ??
    trackClips.find((c) => c.id === project.selectedClipId) ??
    trackClips[0] ??
    selectedClipCandidate;

  const viewport = useViewportOrientation();
  const [tool, setTool] = useState<PianoRollTool>('draw');
  const [scaleRoot, setScaleRoot] = useState(0); // C
  const [scaleId, setScaleId] = useState<ScaleId>('natural-minor');
  const [highlightScale, setHighlightScale] = useState(true);
  const [chordType, setChordType] = useState<ChordType>('single');
  const [assistOpen, setAssistOpen] = useState(false);
  const [assistRepeat, setAssistRepeat] = useState(1);
  const [noteLengthBeats, setNoteLengthBeats] = useState(0.5);
  const [pxPerBeat, setPxPerBeat] = useState<number>(() =>
    viewport.isCompactLandscape ? 90 : 108
  );
  const [rowHeight, setRowHeight] = useState<number>(() =>
    viewport.recommendedPianoRowHeight
  );
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const [showVelocityLane, setShowVelocityLane] = useState<boolean>(
    () => !viewport.isCompactLandscape
  );
  const [showTrackRack, setShowTrackRack] = useState<boolean>(
    () => viewport.width >= 900
  );
  const [showParameters, setShowParameters] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 780,
    height: 310,
  });
  const [marqueeBox, setMarqueeBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [pressedKeyPitch, setPressedKeyPitch] = useState<number | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const velInnerRef = useRef<HTMLDivElement>(null);
  const lastAutoScrolledClipRef = useRef<string | null>(null);
  const prevCompactLandscapeRef = useRef<boolean>(viewport.isCompactLandscape);
  const prevDesktopRackRef = useRef<boolean>(viewport.width >= 900);
  const keySlideActiveRef = useRef(false);

  useEffect(() => {
    setSelectedNoteIds(new Set());
  }, [activeClip?.id]);

  const { isMultiTouchActive, ...pinchDomHandlers } = useMultiTouchZoom((_factor, _cx, _cy, full) => {
    gridInteractionRef.current = null;
    noteDragRef.current = null;
    setMarqueeBox(null);

    if (full) {
      if (Math.abs(full.scaleX - 1) > 0.012) {
        setPxPerBeat((z) => Math.max(56, Math.min(240, Math.round(z * full.scaleX))));
      }
      if (Math.abs(full.scaleY - 1) > 0.012) {
        setRowHeight((h) => Math.max(16, Math.min(40, Math.round(h * full.scaleY))));
      }
      const sc = scrollContainerRef.current;
      if (sc) {
        sc.scrollLeft = Math.max(0, sc.scrollLeft + full.panDeltaX);
        sc.scrollTop = Math.max(0, sc.scrollTop + full.panDeltaY);
        if (velInnerRef.current) {
          velInnerRef.current.style.transform = `translate3d(-${sc.scrollLeft}px, 0, 0)`;
        }
      }
    }
  });

  const gridInteractionRef = useRef<{
    kind: 'draw-drag' | 'marquee' | 'erase-sweep';
    startX: number;
    startY: number;
    draftPitch?: number;
    draftBeat?: number;
    draftNoteIds?: string[];
  } | null>(null);

  const noteDragRef = useRef<{
    noteId: string;
    mode: 'move' | 'resize-right' | 'resize-left' | 'velocity';
    startX: number;
    startY: number;
    origPitch: number;
    origStartBeat: number;
    origDurationBeats: number;
    origVelocity: number;
    snapshotNotes: MidiNote[];
    multiSelected: boolean;
  } | null>(null);

  useEffect(() => {
    const clearKeySlide = () => {
      keySlideActiveRef.current = false;
      setPressedKeyPitch(null);
    };
    window.addEventListener('pointerup', clearKeySlide);
    window.addEventListener('pointercancel', clearKeySlide);
    return () => {
      window.removeEventListener('pointerup', clearKeySlide);
      window.removeEventListener('pointercancel', clearKeySlide);
    };
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const updateBounds = () => {
      setContainerSize((prev) => {
        const w = Math.round(el.clientWidth);
        const h = Math.round(el.clientHeight);
        return prev.width === w && prev.height === h ? prev : { width: w, height: h };
      });
    };
    updateBounds();

    const ro = new ResizeObserver(() => updateBounds());
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeClip?.id, showTrackRack, showParameters, showVelocityLane]);

  useEffect(() => {
    const isDesktopWide = viewport.width >= 900;
    if (prevDesktopRackRef.current !== isDesktopWide) {
      prevDesktopRackRef.current = isDesktopWide;
      setShowTrackRack(isDesktopWide);
    }
    if (prevCompactLandscapeRef.current !== viewport.isCompactLandscape) {
      prevCompactLandscapeRef.current = viewport.isCompactLandscape;
      setRowHeight(viewport.recommendedPianoRowHeight);
      if (viewport.isCompactLandscape) {
        setShowVelocityLane(false);
        setShowParameters(false);
      }
      lastAutoScrolledClipRef.current = null;
    }
  }, [viewport.width, viewport.isCompactLandscape, viewport.recommendedPianoRowHeight]);

  const notes = useMemo(() => activeClip?.notes ?? [], [activeClip?.notes]);
  const totalBeats = Math.max(4, activeClip?.durationBeats ?? 4);
  const availGridWidth = Math.max(0, containerSize.width - KEY_COL_WIDTH);
  const { gridWidthPx, displayBeats } = useMemo(
    () => computePianoGridDimensions(totalBeats, pxPerBeat, availGridWidth),
    [totalBeats, pxPerBeat, availGridWidth]
  );
  const stepsPerBeat = 4;
  const totalCols = Math.ceil(displayBeats * stepsPerBeat);

  const pitches = useMemo(() => {
    const arr: number[] = [];
    for (let p = MAX_PITCH; p >= MIN_PITCH; p--) arr.push(p);
    return arr;
  }, []);

  const primarySelectedId = useMemo(
    () => (selectedNoteIds.size > 0 ? Array.from(selectedNoteIds)[0] : null),
    [selectedNoteIds]
  );
  const selectedNote = notes.find((n) => n.id === primarySelectedId) ?? null;

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !activeClip) return;
    const key = `${activeClip.id}:${viewport.orientation}:${rowHeight}`;
    if (lastAutoScrolledClipRef.current === key) return;
    lastAutoScrolledClipRef.current = key;

    requestAnimationFrame(() => {
      const visibleH = Math.max(120, (el.clientHeight || containerSize.height || 280) - 24);
      const rawTop = computeAutoScrollTop(
        activeClip.notes ?? [],
        MIN_PITCH,
        MAX_PITCH,
        rowHeight,
        visibleH
      );
      el.scrollTop = Math.round(rawTop / rowHeight) * rowHeight;
    });
  }, [activeClip, rowHeight, viewport.orientation, containerSize.height]);

  useEffect(() => {
    const sc = scrollContainerRef.current;
    if (sc && velInnerRef.current) {
      velInnerRef.current.style.transform = `translate3d(-${sc.scrollLeft}px, 0, 0)`;
    }
  }, [showVelocityLane, gridWidthPx]);

  const onUpdateClipNotes = (clipId: string, next: MidiNote[]) =>
    saveClipNotes(clipId, tuneEditedNotes(notes, next, scaleRoot, scaleId));

  // The pitch to audition for a key in the current scale (a fraction is a quarter tone).
  const heard = (pitch: number) =>
    pitch + (applyQuarterTones([{ id: '', pitch, startBeat: 0, durationBeats: 1, velocity: 1 }], scaleRoot, scaleId)[0].cents ?? 0) / 100;

  const placeNoteBurstAt = (pitch: number, startBeat: number, durBeats: number): MidiNote[] => {
    if (!activeClip || !activeTrack) return [];
    const clampedPitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch));
    const neededEnd = startBeat + durBeats;
    if (neededEnd > totalBeats) {
      const nextBars = Math.min(32, Math.ceil(neededEnd / 4) * 4);
      if (nextBars > totalBeats) {
        onUpdateClipDuration(activeClip.id, nextBars);
      }
    }
    const parts = assistOpen ? assistRepeat : 1;
    const partDur = durBeats / parts;
    const newNotes = Array.from({ length: parts }, (_, i) =>
      buildChordNotes(clampedPitch, chordType, startBeat + i * partDur, partDur, 104, `pr${i}`)
    ).flat();
    onUpdateClipNotes(activeClip.id, [...notes, ...newNotes]);
    setSelectedNoteIds(new Set(newNotes.map((n) => n.id)));
    newNotes.forEach((n) => audioEngine.previewNote(activeTrack, heard(n.pitch), n.velocity, 0.25));
    return newNotes;
  };

  // Four bars, one chord each: I-V-vi-IV in major scales, i-VI-III-VII in minor ones
  const writeProgression = () => {
    if (!activeClip) return;
    const minor = isMidiInScale(60 + scaleRoot + 3, scaleRoot, scaleId) && scaleId !== 'chromatic';
    const chords: [number, ChordType][] = minor
      ? [[0, 'min'], [8, 'maj'], [3, 'maj'], [10, 'maj']]
      : [[0, 'maj'], [7, 'maj'], [9, 'min'], [5, 'maj']];
    if (totalBeats < 16) onUpdateClipDuration(activeClip.id, 16);
    const added = chords.flatMap(([degree, type], i) =>
      buildChordNotes(60 + scaleRoot + degree, type, i * 4, 4, 96, `prog${i}`)
    );
    onUpdateClipNotes(activeClip.id, [...notes, ...added]);
  };

  const splitTargetNote = (note: MidiNote, rawClickBeat: number) => {
    if (!activeClip) return;
    const snapped = snapBeatValue(rawClickBeat, project.quantize, project.snapToGrid);
    const minBeat = note.startBeat + 0.125;
    const maxBeat = note.startBeat + note.durationBeats - 0.125;
    const splitPoint =
      snapped > minBeat && snapped < maxBeat
        ? snapped
        : Number((note.startBeat + note.durationBeats * 0.5).toFixed(4));
    const updated = splitMidiNoteAtBeat(notes, note.id, splitPoint, 0.125);
    onUpdateClipNotes(activeClip.id, updated);
    if (activeTrack) {
      audioEngine.previewNote(activeTrack, note.pitch + (note.cents ?? 0) / 100, note.velocity, 0.18);
    }
  };

  const handleGridPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMultiTouchActive()) return;
    if ((e.button !== 0 && e.pointerType === 'mouse') || !activeClip || !activeTrack) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rowIdx = Math.floor(y / rowHeight);
    const pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, MAX_PITCH - rowIdx));
    const exactBeat = Math.max(0, x / pxPerBeat);
    const rawBeat = Math.floor(exactBeat * 4) / 4;
    const snappedBeat = Math.min(
      Math.max(0, displayBeats - 0.25),
      snapBeatValue(rawBeat, project.quantize, project.snapToGrid)
    );

    if (tool === 'select') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      gridInteractionRef.current = {
        kind: 'marquee',
        startX: x,
        startY: y,
      };
      setMarqueeBox({ x, y, w: 0, h: 0 });
      if (!e.shiftKey) setSelectedNoteIds(new Set());
      return;
    }

    const existing = notes.find(
      (n) =>
        n.pitch === pitch &&
        exactBeat >= n.startBeat - 0.04 &&
        exactBeat < n.startBeat + n.durationBeats
    );

    if (tool === 'split') {
      if (existing) {
        splitTargetNote(existing, exactBeat);
      }
      return;
    }

    if (tool === 'erase') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      gridInteractionRef.current = { kind: 'erase-sweep', startX: x, startY: y };
      if (existing) {
        onUpdateClipNotes(
          activeClip.id,
          notes.filter((n) => n.id !== existing.id)
        );
      }
      return;
    }

    if (existing) {
      onUpdateClipNotes(
        activeClip.id,
        notes.filter((n) => n.id !== existing.id)
      );
      setSelectedNoteIds((prev) => {
        const next = new Set(prev);
        next.delete(existing.id);
        return next;
      });
      return;
    }

    const created = placeNoteBurstAt(pitch, snappedBeat, noteLengthBeats);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    gridInteractionRef.current = {
      kind: 'draw-drag',
      startX: x,
      startY: y,
      draftPitch: pitch,
      draftBeat: snappedBeat,
      draftNoteIds: created.map((n) => n.id),
    };
  };

  const handleGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMultiTouchActive()) return;
    const st = gridInteractionRef.current;
    if (!st || !activeClip) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (st.kind === 'marquee') {
      const box = {
        x: Math.min(st.startX, x),
        y: Math.min(st.startY, y),
        w: Math.abs(x - st.startX),
        h: Math.abs(y - st.startY),
      };
      setMarqueeBox(box);
      const startBeat = box.x / pxPerBeat;
      const endBeat = (box.x + box.w) / pxPerBeat;
      const topPitch = MAX_PITCH - Math.floor(box.y / rowHeight);
      const bottomPitch = MAX_PITCH - Math.floor((box.y + box.h) / rowHeight);
      const matched = selectNotesInRect(notes, startBeat, endBeat, bottomPitch, topPitch);
      setSelectedNoteIds(new Set(matched));
      return;
    }

    if (st.kind === 'erase-sweep') {
      const rowIdx = Math.floor(y / rowHeight);
      const pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, MAX_PITCH - rowIdx));
      const beat = x / pxPerBeat;
      const hit = notes.find(
        (n) => n.pitch === pitch && beat >= n.startBeat && beat <= n.startBeat + n.durationBeats
      );
      if (hit) {
        onUpdateClipNotes(
          activeClip.id,
          notes.filter((n) => n.id !== hit.id)
        );
      }
      return;
    }

    if (st.kind === 'draw-drag' && st.draftNoteIds && st.draftBeat !== undefined) {
      const dragDeltaBeats = (x - st.startX) / pxPerBeat;
      if (Math.abs(x - st.startX) > 8) {
        const rawDur = Math.max(0.25, noteLengthBeats + dragDeltaBeats);
        const dur = project.snapToGrid
          ? Math.max(0.25, snapBeatValue(rawDur, project.quantize, true))
          : rawDur;
        const idSet = new Set(st.draftNoteIds);
        onUpdateClipNotes(
          activeClip.id,
          notes.map((n) => (idSet.has(n.id) ? { ...n, durationBeats: dur } : n))
        );
      }
    }
  };

  const handleGridPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    gridInteractionRef.current = null;
    setMarqueeBox(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const startNoteDrag = (
    e: React.PointerEvent<HTMLElement>,
    note: MidiNote,
    mode: 'move' | 'resize-right' | 'resize-left' | 'velocity'
  ) => {
    if (isMultiTouchActive()) return;
    e.stopPropagation();
    if (!activeClip) return;

    if (tool === 'erase' && mode === 'move') {
      onUpdateClipNotes(
        activeClip.id,
        notes.filter((n) => n.id !== note.id)
      );
      setSelectedNoteIds((prev) => {
        const next = new Set(prev);
        next.delete(note.id);
        return next;
      });
      return;
    }

    if (tool === 'split' && mode === 'move') {
      const noteEl = e.currentTarget.getBoundingClientRect();
      const relX = Math.max(0, e.clientX - noteEl.left);
      const clickBeat = note.startBeat + relX / pxPerBeat;
      splitTargetNote(note, clickBeat);
      return;
    }

    let isMulti = selectedNoteIds.has(note.id) && selectedNoteIds.size > 1;
    if (e.shiftKey) {
      const next = new Set(selectedNoteIds);
      if (next.has(note.id)) next.delete(note.id);
      else next.add(note.id);
      setSelectedNoteIds(next);
      isMulti = next.size > 1;
    } else if (!selectedNoteIds.has(note.id)) {
      setSelectedNoteIds(new Set([note.id]));
      isMulti = false;
    }

    if (mode === 'move' && activeTrack) {
      audioEngine.previewNote(activeTrack, note.pitch + (note.cents ?? 0) / 100, note.velocity, 0.22);
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    noteDragRef.current = {
      noteId: note.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origPitch: note.pitch,
      origStartBeat: note.startBeat,
      origDurationBeats: note.durationBeats,
      origVelocity: note.velocity,
      snapshotNotes: notes.map((n) => ({ ...n })),
      multiSelected: isMulti,
    };
  };

  const moveNoteDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (isMultiTouchActive()) return;
    const st = noteDragRef.current;
    if (!st || !activeClip) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;

    if (st.mode === 'move') {
      const dRows = -Math.round(dy / rowHeight);
      const rawBeat = Math.max(0, st.origStartBeat + dx / pxPerBeat);
      const snappedBeat = Math.min(
        Math.max(0, displayBeats - 0.25),
        snapBeatValue(rawBeat, project.quantize, project.snapToGrid)
      );
      const deltaBeat = snappedBeat - st.origStartBeat;
      if (st.multiSelected) {
        onUpdateClipNotes(
          activeClip.id,
          moveSelectedMidiNotes(st.snapshotNotes, selectedNoteIds, dRows, deltaBeat, MIN_PITCH, MAX_PITCH)
        );
      } else {
        const nextPitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, st.origPitch + dRows));
        onUpdateClipNotes(
          activeClip.id,
          moveMidiNote(st.snapshotNotes, st.noteId, nextPitch, snappedBeat, MIN_PITCH, MAX_PITCH)
        );
      }
    } else if (st.mode === 'resize-right') {
      const deltaBeat = dx / pxPerBeat;
      if (st.multiSelected) {
        onUpdateClipNotes(
          activeClip.id,
          resizeSelectedMidiNotes(st.snapshotNotes, selectedNoteIds, deltaBeat, 0.25)
        );
      } else {
        const rawDur = Math.max(0.25, st.origDurationBeats + deltaBeat);
        const snappedDur = project.snapToGrid
          ? Math.max(0.25, snapBeatValue(rawDur, project.quantize, true))
          : rawDur;
        onUpdateClipNotes(activeClip.id, resizeMidiNote(st.snapshotNotes, st.noteId, snappedDur, 0.125));
      }
    } else if (st.mode === 'resize-left') {
      const rawStart = Math.max(0, st.origStartBeat + dx / pxPerBeat);
      const snappedStart = project.snapToGrid
        ? snapBeatValue(rawStart, project.quantize, true)
        : rawStart;
      onUpdateClipNotes(
        activeClip.id,
        trimLeftMidiNote(st.snapshotNotes, st.noteId, snappedStart, 0.125)
      );
    } else if (st.mode === 'velocity') {
      const nextVel = Math.max(10, Math.min(127, Math.round(st.origVelocity - dy * 1.6)));
      if (st.multiSelected) {
        onUpdateClipNotes(
          activeClip.id,
          updateSelectedNotesVelocity(st.snapshotNotes, selectedNoteIds, nextVel)
        );
      } else {
        onUpdateClipNotes(activeClip.id, updateMidiNoteVelocity(st.snapshotNotes, st.noteId, nextVel));
      }
    }
  };

  const endNoteDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!noteDragRef.current) return;
    noteDragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handlePlayVerticalKey = (midiPitch: number) => {
    if (!activeTrack) return;
    setPressedKeyPitch(midiPitch);
    audioEngine.previewNote(activeTrack, heard(midiPitch), 108, 0.3);
    if (isPlaying && activeClip) {
      const liveBeat = audioEngine.getPlayheadBeat();
      const relBeat = Math.max(
        0,
        Math.round(((liveBeat - activeClip.startBeat) % activeClip.durationBeats) * 4) / 4
      );
      const recNote: MidiNote = {
        id: `live-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        pitch: midiPitch,
        startBeat: relBeat,
        durationBeats: 0.5,
        velocity: 108,
      };
      onUpdateClipNotes(activeClip.id, [...notes, recNote]);
    }
  };

  const handleGridScroll = () => {
    const sc = scrollContainerRef.current;
    if (sc && velInnerRef.current) {
      velInnerRef.current.style.transform = `translate3d(-${sc.scrollLeft}px, 0, 0)`;
    }
  };

  const beatsPerBar = project.timeSignature[0] || 4;
  const activeScaleObj = SCALES.find((s) => s.id === scaleId);

  return (
    <div
      dir="ltr"
      className={`${
        isFullscreen ? 'fixed inset-0 z-40' : 'flex-1 h-full min-h-0'
      } flex flex-col bg-[var(--studio-bg)] min-w-0`}
      data-testid="pianoroll-view"
      data-orientation={viewport.orientation}
    >
      <div
        data-testid="pianoroll-toolbar"
        className="h-[36px] shrink-0 px-2 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar"
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowTrackRack((v) => !v)}
            aria-label="Toggle Track Rack"
            aria-pressed={showTrackRack}
            data-testid="pianoroll-track-rack-toggle"
            className={`h-7 px-2 rounded-[8px] border text-xs font-semibold flex items-center gap-1 shrink-0 touch-hit-44 transition-colors ${
              showTrackRack
                ? 'bg-[var(--studio-accent)] border-[var(--studio-violet)] text-[var(--studio-accent-contrast)] active-violet-glow'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Rack</span>
          </button>

          <div
            role="group"
            aria-label="Piano Roll Editing Tools"
            className="flex items-center bg-[var(--studio-bg)] rounded-[8px] p-0.5 border border-[var(--studio-border)] shrink-0"
          >
            <button
              type="button"
              onClick={() => setTool('select')}
              data-testid="tool-select"
              aria-label="Select tool"
              aria-pressed={tool === 'select'}
              className={`h-6 w-7 rounded-[6px] flex items-center justify-center touch-hit-44 transition-colors ${
                tool === 'select'
                  ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                  : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              <MousePointer className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('draw')}
              data-testid="tool-draw"
              aria-label="Draw tool"
              aria-pressed={tool === 'draw'}
              className={`h-6 w-7 rounded-[6px] flex items-center justify-center touch-hit-44 transition-colors ${
                tool === 'draw'
                  ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                  : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('split')}
              data-testid="tool-split"
              aria-label="Split note tool"
              aria-pressed={tool === 'split'}
              className={`h-6 w-7 rounded-[6px] flex items-center justify-center touch-hit-44 transition-colors ${
                tool === 'split'
                  ? 'bg-[var(--studio-secondary)] text-white'
                  : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('erase')}
              data-testid="tool-erase"
              aria-label="Erase tool"
              aria-pressed={tool === 'erase'}
              className={`h-6 w-7 rounded-[6px] flex items-center justify-center touch-hit-44 transition-colors ${
                tool === 'erase'
                  ? 'bg-[var(--studio-rec)] text-white'
                  : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
          </div>

          <label className="flex items-center gap-1 text-[11px] text-[var(--studio-text-muted)] shrink-0">
            <span className="hidden sm:inline font-medium">Grid</span>
            <select
              aria-label="Grid snap division"
              data-testid="pianoroll-grid-select"
              value={project.snapToGrid ? project.quantize : 'off'}
              onChange={(e) => {
                const val = e.target.value as QuantizeGrid;
                if (val === 'off') {
                  if (project.snapToGrid && onToggleSnap) onToggleSnap();
                } else {
                  if (!project.snapToGrid && onToggleSnap) onToggleSnap();
                  onChangeQuantize?.(val);
                }
              }}
              className="h-7 rounded-[8px] bg-[var(--studio-bg)] border border-[var(--studio-border)] px-1.5 font-mono text-[11px] text-[var(--studio-text)] focus:outline-none touch-hit-44"
            >
              <option value="1/4">1/4</option>
              <option value="1/8">1/8</option>
              <option value="1/16">1/16</option>
              <option value="1/32">1/32</option>
              <option value="off">Off</option>
            </select>
          </label>

          <select
            aria-label="Scale or Maqam"
            value={scaleId}
            onChange={(e) => setScaleId(e.target.value as ScaleId)}
            className="h-7 rounded-[8px] bg-[var(--studio-bg)] border border-[var(--studio-border)] px-1.5 text-[11px] text-[var(--studio-text)] max-w-[92px] focus:outline-none touch-hit-44"
          >
            {SCALES.map((s) => (
              <option key={s.id} value={s.id}>
                {lang === 'ar' ? s.nameAr : s.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setAssistOpen((v) => !v)}
            aria-pressed={assistOpen}
            className={`h-7 px-2 rounded-[8px] border text-[11px] shrink-0 touch-hit-44 ${
              assistOpen
                ? 'studio-btn-primary border-[var(--studio-accent)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text)]'
            }`}
          >
            {lang === 'ar' ? 'المساعد' : 'Assistant'}
          </button>

          <select
            aria-label="Chord mode"
            value={chordType}
            onChange={(e) => setChordType(e.target.value as ChordType)}
            className="hidden md:block h-7 rounded-[8px] bg-[var(--studio-bg)] border border-[var(--studio-border)] px-1.5 text-[11px] text-[var(--studio-teal-text)] max-w-[82px] focus:outline-none"
          >
            <option value="single">Note</option>
            <option value="maj">Major</option>
            <option value="min">Minor</option>
            <option value="maj7">Maj7</option>
            <option value="min7">Min7</option>
            <option value="dom7">Dom7</option>
            <option value="sus4">Sus4</option>
            <option value="dim">Dim</option>
          </select>

          <button
            type="button"
            onClick={() => activeClip && onUpdateClipNotes(activeClip.id, quantizeNotes(notes, project.quantize))}
            aria-label={t.quantize}
            title={t.quantize}
            className="h-7 px-2 rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] text-[var(--studio-text)] flex items-center gap-1 shrink-0 touch-hit-44"
          >
            <Wand2 className="w-3.5 h-3.5 text-[var(--studio-blue)]" />
            <span className="hidden lg:inline">{t.quantize}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              activeClip &&
              onUpdateClipNotes(activeClip.id, humanizeNotes(notes, 0.025, 14, Date.now()))
            }
            aria-label={t.humanize}
            title={t.humanize}
            className="h-7 px-2 rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] text-[var(--studio-text)] flex items-center gap-1 shrink-0 touch-hit-44"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
            <span className="hidden xl:inline">{t.humanize}</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label={t.undo}
            data-testid="pianoroll-undo"
            className="w-7 h-7 flex items-center justify-center rounded-[8px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text)] hover:text-[var(--studio-text-strong)] disabled:opacity-35 shrink-0 touch-hit-44"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label={t.redo}
            data-testid="pianoroll-redo"
            className="w-7 h-7 flex items-center justify-center rounded-[8px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text)] hover:text-[var(--studio-text-strong)] disabled:opacity-35 shrink-0 touch-hit-44"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowVelocityLane((v) => !v)}
            aria-pressed={showVelocityLane}
            aria-label="Toggle Velocity Editor"
            data-testid="pianoroll-vel-toggle"
            className={`h-7 px-2 rounded-[8px] border text-[11px] font-semibold shrink-0 touch-hit-44 transition-colors ${
              showVelocityLane
                ? 'bg-[var(--studio-accent)] border-[var(--studio-violet)] text-[var(--studio-accent-contrast)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            Vel
          </button>

          <button
            type="button"
            onClick={() => setPxPerBeat((z) => Math.max(56, z - 18))}
            aria-label="Zoom out horizontally"
            className="w-7 h-7 flex items-center justify-center rounded-[8px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] shrink-0 touch-hit-44"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPxPerBeat((z) => Math.min(240, z + 18))}
            aria-label="Zoom in horizontally"
            className="w-7 h-7 flex items-center justify-center rounded-[8px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] shrink-0 touch-hit-44"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            aria-label={t.fullscreen}
            aria-pressed={isFullscreen}
            className={`w-7 h-7 flex items-center justify-center rounded-[8px] border shrink-0 touch-hit-44 ${
              isFullscreen
                ? 'bg-[var(--studio-accent)] border-[var(--studio-violet)] text-[var(--studio-accent-contrast)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowParameters((v) => !v)}
            aria-label="Toggle Parameters Drawer"
            aria-pressed={showParameters}
            data-testid="pianoroll-parameters-toggle"
            className={`h-7 px-2 rounded-[8px] border text-[11px] font-semibold flex items-center gap-1 shrink-0 touch-hit-44 transition-colors ${
              showParameters
                ? 'bg-[var(--studio-accent)] border-[var(--studio-violet)] text-[var(--studio-accent-contrast)] active-violet-glow'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Params</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {assistOpen && (
          <PianoAssistant
            lang={lang}
            chordType={chordType}
            onChordType={setChordType}
            repeat={assistRepeat}
            onRepeat={setAssistRepeat}
            root={scaleRoot}
            onRoot={setScaleRoot}
            scale={scaleId}
            onScale={setScaleId}
            onPreview={(pitch) => activeTrack && audioEngine.previewNote(activeTrack, heard(pitch), 100, 0.25)}
            onProgression={writeProgression}
            onClearAll={() => activeClip && onUpdateClipNotes(activeClip.id, [])}
            onClose={() => setAssistOpen(false)}
          />
        )}
        {showTrackRack && rackTracks.length > 0 && (
          <aside
            data-testid="pianoroll-track-rack"
            aria-label="Track Rack"
            className={`${
              viewport.width < 900
                ? 'absolute inset-y-0 left-0 z-40 w-56 shadow-2xl'
                : 'w-52 shrink-0 z-20'
            } border-r border-[var(--studio-border)] bg-[var(--studio-surface)] flex flex-col overflow-y-auto studio-scroll p-2 space-y-2`}
          >
            <div className="px-1 flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--studio-text-secondary)]">
                TRACK RACK
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-teal-text)]">
                {rackTracks.length} Tracks
              </span>
            </div>

            <div className="px-1 text-[9px] font-mono text-[var(--studio-text-muted)] flex items-center justify-between border-b border-[var(--studio-border)] pb-1">
              <span>Track / Mute · Solo</span>
              <span>Volume</span>
            </div>

            {rackTracks.map((tr) => {
              const isCur = tr.id === activeTrack?.id;
              const trNotesCount = project.clips
                .filter(
                  (c) =>
                    c.trackId === tr.id &&
                    (c.type === 'midi' || (c.notes && c.notes.length > 0))
                )
                .reduce((acc, c) => acc + (c.notes?.length ?? 0), 0);
              return (
                <div
                  key={tr.id}
                  onClick={() => onSelectTrack(tr.id)}
                  className={`studio-hw-card rounded-[12px] border p-2 cursor-pointer transition-colors space-y-1.5 ${
                    isCur
                      ? 'border-[var(--studio-violet)] bg-[var(--studio-elevated)] active-violet-glow'
                      : 'border-[var(--studio-border)] bg-[var(--studio-bg)] hover:border-[var(--studio-text-muted)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-1.5 h-6 rounded-full shrink-0"
                        style={{ backgroundColor: tr.color || 'var(--studio-violet)' }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--studio-text-strong)] truncate">{tr.name}</div>
                        <div className="text-[10px] font-mono text-[var(--studio-text-muted)]">
                          {trNotesCount} notes
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => onUpdateTrack(tr.id, { mute: !tr.mute })}
                      aria-label={`Mute ${tr.name}`}
                      className={`w-6 h-5 rounded text-[9px] font-bold flex items-center justify-center shrink-0 ${
                        tr.mute
                          ? 'bg-[var(--studio-meter-warn)] text-[var(--inst-key-white-text)]'
                          : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                      }`}
                    >
                      {tr.mute ? <VolumeX className="w-2.5 h-2.5" /> : 'M'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateTrack(tr.id, { solo: !tr.solo })}
                      aria-label={`Solo ${tr.name}`}
                      className={`w-6 h-5 rounded text-[9px] font-bold flex items-center justify-center shrink-0 ${
                        tr.solo
                          ? 'bg-[var(--studio-secondary)] text-white'
                          : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                      }`}
                    >
                      S
                    </button>
                    <input
                      type="range"
                      aria-label={`${tr.name} track volume`}
                      min={0}
                      max={1.25}
                      step={0.02}
                      value={tr.volume}
                      onChange={(e) => onUpdateTrack(tr.id, { volume: Number(e.target.value) })}
                      className="studio-slider flex-1 min-w-0"
                    />
                    <span
                      dir="ltr"
                      className="font-mono text-[9px] text-[var(--studio-text-secondary)] tabular-nums shrink-0 w-10 text-right"
                    >
                      {volumeToDbLabel(tr.volume)}
                    </span>
                  </div>
                </div>
              );
            })}
          </aside>
        )}

        {!activeClip ? (
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 text-center gap-3">
            <Music2 className="w-10 h-10 text-[var(--studio-text-muted)]" />
            <p className="text-sm text-[var(--studio-text-secondary)]">
              No MIDI clip on {activeTrack?.name ?? 'this track'} yet.
            </p>
            {activeTrack && (
              <button
                type="button"
                onClick={() => onCreateMidiClip(activeTrack.id)}
                className="h-10 px-4 rounded-[8px] studio-btn-primary text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Create 4-Beat MIDI Clip</span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            <div
              ref={scrollContainerRef}
              onScroll={handleGridScroll}
              {...pinchDomHandlers}
              className="flex-1 min-h-0 overflow-auto overscroll-contain studio-scroll relative isolate select-none"
              data-testid="pianoroll-scroll-container"
            >
              <div className="min-w-full w-max flex flex-col">
                <div className="sticky top-0 z-30 flex bg-[var(--studio-surface)] border-b border-[var(--studio-border)]">
                  <div
                    style={{ width: `${KEY_COL_WIDTH}px` }}
                    className="sticky left-0 z-40 shrink-0 h-6 px-1.5 flex items-center justify-between text-[10px] font-mono text-[var(--studio-text-muted)] bg-[var(--studio-surface)] border-r border-[var(--studio-border)]"
                  >
                    <span>KEYS</span>
                    <span dir="ltr" className="text-[var(--studio-teal-text)]">{totalBeats}B</span>
                  </div>
                  <div
                    className="relative h-6 bg-[var(--studio-surface)] overflow-hidden"
                    style={{ width: `${gridWidthPx}px` }}
                    data-testid="pianoroll-ruler"
                  >
                    {Array.from({ length: totalCols }, (_, cIdx) => {
                      const beat = cIdx / 4;
                      const isBar = cIdx % (4 * beatsPerBar) === 0;
                      const isBeat = cIdx % 4 === 0;
                      const barNum = Math.floor(beat / beatsPerBar) + 1;
                      const beatInBar = Math.floor(beat % beatsPerBar) + 1;
                      return (
                        <div
                          key={cIdx}
                          style={{ left: `${beat * pxPerBeat}px` }}
                          className={`absolute top-0 bottom-0 border-l ${
                            isBar
                              ? 'border-[var(--studio-text-muted)]'
                              : isBeat
                              ? 'border-[var(--studio-border)]'
                              : 'border-[var(--studio-border)]/45'
                          }`}
                        >
                          {isBar && (
                            <span
                              data-testid={`ruler-bar-${barNum}`}
                              className="ml-1.5 text-[10px] font-mono font-bold text-[var(--studio-text)] tabular-nums"
                            >
                              {barNum}
                            </span>
                          )}
                          {!isBar && isBeat && (
                            <span className="ml-1 text-[9px] font-mono text-[var(--studio-text-muted)] tabular-nums">
                              {barNum}.{beatInBar}
                            </span>
                          )}
                        </div>
                      );
                    })}
                    <PianoRollPlayheadLine
                      isPlaying={isPlaying}
                      clipStartBeat={activeClip.startBeat}
                      totalBeats={totalBeats}
                      pxPerBeat={pxPerBeat}
                      fallbackBeat={currentBeat}
                      showFlag
                    />
                  </div>
                </div>

                <div className="flex min-w-full w-max">
                  <div
                    style={{ width: `${KEY_COL_WIDTH}px` }}
                    className="shrink-0 sticky left-0 z-20 bg-[var(--studio-surface)] border-r border-[var(--studio-border)] select-none"
                    data-testid="pianoroll-vertical-keyboard"
                  >
                    {pitches.map((p) => {
                      const name = midiToNoteName(p);
                      const isSharp = name.includes('#');
                      const isC = p % 12 === 0;
                      const inScale = highlightScale && isMidiInScale(p, scaleRoot, scaleId);
                      const isPressed =
                        pressedKeyPitch === p || externalPressedPitches.includes(p);

                      return (
                        <button
                          key={p}
                          type="button"
                          data-pitch={p}
                          data-active={isPressed ? 'true' : undefined}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            keySlideActiveRef.current = true;
                            handlePlayVerticalKey(p);
                          }}
                          onPointerEnter={() => {
                            if (keySlideActiveRef.current) {
                              handlePlayVerticalKey(p);
                            }
                          }}
                          style={{ height: `${rowHeight}px` }}
                          aria-label={`Piano key ${name}`}
                          className={`w-full px-1.5 flex items-center justify-between text-[10px] font-mono border-b transition-colors touch-none ${
                            isC ? 'border-[var(--studio-violet)]/45 font-bold' : 'border-[var(--studio-border)]/60'
                          } ${
                            isPressed
                              ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)] ring-1 ring-inset ring-white/50 font-bold'
                              : isSharp
                              ? 'bg-[var(--studio-pr-key-black)] text-[var(--studio-pr-key-black-text)] hover:bg-[var(--studio-elevated)]'
                              : isC
                              ? 'bg-[var(--studio-pr-key-c-bg)] text-[var(--studio-pr-key-c-text)] hover:brightness-105'
                              : 'bg-[var(--inst-key-white)] text-[var(--inst-key-white-text)] hover:brightness-105'
                          }`}
                        >
                          <span className="truncate leading-none">{name}</span>
                          {inScale && scaleId !== 'chromatic' && (
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isSharp ? 'bg-[var(--studio-teal)]' : 'bg-[var(--studio-violet)]'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    onPointerDown={handleGridPointerDown}
                    onPointerMove={handleGridPointerMove}
                    onPointerUp={handleGridPointerUp}
                    onPointerCancel={handleGridPointerUp}
                    className={`relative overflow-hidden touch-none ${
                      tool === 'select'
                        ? 'cursor-default'
                        : tool === 'erase'
                        ? 'cursor-not-allowed'
                        : 'cursor-crosshair'
                    }`}
                    style={{
                      width: `${gridWidthPx}px`,
                      height: `${pitches.length * rowHeight}px`,
                    }}
                    data-testid="pianoroll-grid"
                  >
                    {pitches.map((p, rIdx) => {
                      const inScale = highlightScale && isMidiInScale(p, scaleRoot, scaleId);
                      const isSharp = NOTE_NAMES[p % 12].includes('#');
                      const isC = p % 12 === 0;
                      const isEvenRow = rIdx % 2 === 0;
                      return (
                        <div
                          key={p}
                          style={{ top: `${rIdx * rowHeight}px`, height: `${rowHeight}px` }}
                          className={`absolute left-0 right-0 border-b pointer-events-none ${
                            isC ? 'border-[var(--studio-violet)]/30' : 'border-[var(--studio-border)]/55'
                          } ${
                            isSharp
                              ? 'bg-[var(--studio-pr-sharp-row)]'
                              : inScale && scaleId !== 'chromatic'
                              ? isEvenRow
                                ? 'bg-[var(--studio-pr-scale-even)]'
                                : 'bg-[var(--studio-pr-scale-odd)]'
                              : isEvenRow
                              ? 'bg-[var(--studio-pr-even)]'
                              : 'bg-[var(--studio-pr-odd)]'
                          }`}
                        />
                      );
                    })}

                    {Array.from({ length: totalCols }, (_, cIdx) => {
                      const isBar = cIdx % (4 * beatsPerBar) === 0;
                      const isBeat = cIdx % 4 === 0;
                      return (
                        <div
                          key={cIdx}
                          style={{ left: `${(cIdx / 4) * pxPerBeat}px` }}
                          className={`absolute top-0 bottom-0 border-l pointer-events-none ${
                            isBar
                              ? 'border-[var(--studio-text-muted)]/55'
                              : isBeat
                              ? 'border-[var(--studio-border)]'
                              : 'border-[var(--studio-border)]/45'
                          }`}
                        />
                      );
                    })}

                    {gridWidthPx > totalBeats * pxPerBeat && (
                      <div
                        className="absolute top-0 bottom-0 right-0 bg-[var(--studio-well-bg)]/60 border-l border-[var(--studio-violet)]/45 pointer-events-none"
                        style={{ left: `${totalBeats * pxPerBeat}px` }}
                      />
                    )}

                    {notes.map((note) => {
                      const rowIdx = MAX_PITCH - note.pitch;
                      if (rowIdx < 0 || rowIdx >= pitches.length) return null;
                      const isSel = selectedNoteIds.has(note.id);
                      const velNorm = Math.max(0.25, Math.min(1, note.velocity / 127));
                      const velLightness = Math.round(40 + velNorm * 22);
                      const noteBg =
                        tool === 'erase'
                          ? 'color-mix(in srgb, var(--studio-rec) 85%, transparent)'
                          : isSel
                          ? `hsl(var(--studio-pr-note-sel-hue) 88% ${Math.min(60, velLightness + 6)}%)`
                          : `hsl(var(--studio-pr-note-hue) 84% ${velLightness}%)`;

                      return (
                        <div
                          key={note.id}
                          data-testid={`midi-note-${note.id}`}
                          onPointerDown={(e) => startNoteDrag(e, note, 'move')}
                          onPointerMove={moveNoteDrag}
                          onPointerUp={endNoteDrag}
                          onPointerCancel={endNoteDrag}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onUpdateClipNotes(
                              activeClip.id,
                              notes.filter((n) => n.id !== note.id)
                            );
                          }}
                          style={{
                            top: `${(rowIdx - (note.cents ? 0.5 : 0)) * rowHeight + 2}px`,
                            left: `${note.startBeat * pxPerBeat + 1}px`,
                            width: `${Math.max(18, note.durationBeats * pxPerBeat - 2)}px`,
                            height: `${Math.max(12, rowHeight - 4)}px`,
                            backgroundColor: noteBg,
                            opacity: 0.65 + velNorm * 0.35,
                          }}
                          className={`absolute rounded-[4px] pl-2 pr-2.5 flex items-center justify-between gap-1 text-[10px] font-mono border touch-none select-none transition-[box-shadow] ${
                            tool === 'erase'
                              ? 'cursor-not-allowed border-[var(--studio-rec)]/60 text-white'
                              : tool === 'split'
                              ? 'cursor-col-resize border-[var(--studio-blue)]/65 text-white'
                              : isSel
                              ? 'cursor-grab active:cursor-grabbing border-white text-[var(--studio-teal-contrast)] font-bold z-10 shadow-[0_0_8px_var(--studio-accent-glow)]'
                              : 'cursor-grab active:cursor-grabbing border-[var(--studio-accent-ring)]/70 text-white'
                          }`}
                        >
                          <div
                            onPointerDown={(e) => startNoteDrag(e, note, 'resize-left')}
                            onPointerMove={moveNoteDrag}
                            onPointerUp={endNoteDrag}
                            onPointerCancel={endNoteDrag}
                            aria-label={`Trim start of ${midiToNoteName(note.pitch)}`}
                            className="absolute top-0 left-0 bottom-0 w-2 cursor-ew-resize touch-none bg-white/15 hover:bg-white/50 rounded-l-[4px]"
                          />

                          <span className="truncate pointer-events-none leading-none">
                            {note.cents ? `${midiToNoteName(note.pitch + 1)}½♭` : midiToNoteName(note.pitch)}
                          </span>

                          {note.durationBeats * pxPerBeat >= 64 && (
                            <span className="text-[9px] opacity-80 shrink-0 pointer-events-none leading-none">
                              {note.velocity}
                            </span>
                          )}

                          <div
                            onPointerDown={(e) => startNoteDrag(e, note, 'resize-right')}
                            onPointerMove={moveNoteDrag}
                            onPointerUp={endNoteDrag}
                            onPointerCancel={endNoteDrag}
                            aria-label={`Resize end of ${midiToNoteName(note.pitch)}`}
                            className="absolute top-0 right-0 bottom-0 w-2.5 cursor-ew-resize touch-none bg-white/20 hover:bg-white/55 rounded-r-[4px]"
                          />
                        </div>
                      );
                    })}

                    {marqueeBox && (
                      <div
                        className="absolute border border-[var(--studio-teal)] bg-[var(--studio-teal-tint)] pointer-events-none z-30"
                        style={{
                          left: `${marqueeBox.x}px`,
                          top: `${marqueeBox.y}px`,
                          width: `${marqueeBox.w}px`,
                          height: `${marqueeBox.h}px`,
                        }}
                      />
                    )}

                    <PianoRollPlayheadLine
                      isPlaying={isPlaying}
                      clipStartBeat={activeClip.startBeat}
                      totalBeats={totalBeats}
                      pxPerBeat={pxPerBeat}
                      fallbackBeat={currentBeat}
                    />
                  </div>
                </div>
              </div>
            </div>

            {showVelocityLane && (
              <div
                style={{ height: `${VELOCITY_LANE_HEIGHT}px` }}
                className="shrink-0 flex bg-[var(--studio-surface)] border-t border-[var(--studio-border)]"
                data-testid="pianoroll-velocity-lane"
              >
                <div
                  style={{ width: `${KEY_COL_WIDTH}px` }}
                  className="shrink-0 h-full px-1.5 flex flex-col justify-center text-[10px] font-mono text-[var(--studio-text-muted)] bg-[var(--studio-surface)] border-r border-[var(--studio-border)]"
                >
                  <span className="text-[var(--studio-text)] font-semibold">VEL</span>
                  <span className="text-[9px] text-[var(--studio-text-muted)]">1-127</span>
                </div>
                <div className="flex-1 min-w-0 h-full overflow-hidden bg-[var(--studio-bg)] relative">
                  <div
                    ref={velInnerRef}
                    className="relative h-full will-change-transform"
                    style={{ width: `${gridWidthPx}px` }}
                  >
                    {Array.from({ length: Math.ceil(displayBeats) }, (_, bIdx) => (
                      <div
                        key={bIdx}
                        style={{ left: `${bIdx * pxPerBeat}px` }}
                        className="absolute top-0 bottom-0 border-l border-[var(--studio-border)]/60 pointer-events-none"
                      />
                    ))}

                    {notes.map((note) => {
                      const pct = Math.max(12, Math.min(100, (note.velocity / 127) * 100));
                      const isSel = selectedNoteIds.has(note.id);
                      return (
                        <div
                          key={`vel-${note.id}`}
                          onPointerDown={(e) => startNoteDrag(e, note, 'velocity')}
                          onPointerMove={moveNoteDrag}
                          onPointerUp={endNoteDrag}
                          onPointerCancel={endNoteDrag}
                          title={`Velocity ${note.velocity} (drag vertically)`}
                          style={{
                            left: `${note.startBeat * pxPerBeat + 2}px`,
                            width: `${Math.max(10, Math.min(18, note.durationBeats * pxPerBeat * 0.45))}px`,
                          }}
                          className="absolute top-1 bottom-1 flex flex-col justify-end cursor-ns-resize touch-none"
                        >
                          <div
                            className={`w-full rounded-t-[2px] transition-colors ${
                              isSel
                                ? 'bg-[var(--studio-teal)]'
                                : 'bg-[var(--studio-violet)] hover:bg-[var(--studio-violet-light)]'
                            }`}
                            style={{ height: `${pct}%` }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {showParameters && (
          <aside
            data-testid="pianoroll-parameters-drawer"
            aria-label="Piano Roll Parameters"
            className={`${
              viewport.width < 900
                ? 'absolute inset-y-0 right-0 z-40 w-64 shadow-2xl'
                : 'w-64 shrink-0 z-20'
            } border-l border-[var(--studio-border)] bg-[var(--studio-surface)] flex flex-col overflow-y-auto studio-scroll p-3 space-y-3`}
          >
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--studio-text-strong)]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                <span>Parameters</span>
              </div>
              <button
                type="button"
                onClick={() => setShowParameters(false)}
                aria-label="Close Parameters Drawer"
                className="text-[11px] font-mono text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] px-1.5 py-0.5 rounded bg-[var(--studio-elevated)]"
              >
                Close
              </button>
            </div>

            <div className="studio-well p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-[var(--studio-text)]">Pitch &amp; Scale</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setHighlightScale(false)}
                  className={`h-7 px-2 rounded-[6px] text-[11px] font-medium flex items-center gap-1.5 border ${
                    !highlightScale
                      ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-violet)] text-[var(--studio-text-strong)]'
                      : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                  }`}
                >
                  <span className="w-3 h-3 rounded-xs bg-[var(--studio-accent)] flex items-center justify-center">
                    {!highlightScale && <Check className="w-2.5 h-2.5 text-[var(--studio-accent-contrast)]" />}
                  </span>
                  <span>Chromatic</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHighlightScale(true)}
                  className={`h-7 px-2 rounded-[6px] text-[11px] font-medium flex items-center gap-1.5 border ${
                    highlightScale
                      ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-violet)] text-[var(--studio-text-strong)]'
                      : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                  }`}
                >
                  <span className="w-3 h-3 rounded-xs bg-[var(--studio-accent)] flex items-center justify-center">
                    {highlightScale && <Check className="w-2.5 h-2.5 text-[var(--studio-accent-contrast)]" />}
                  </span>
                  <span>Scale</span>
                </button>
              </div>

              <div className="grid grid-cols-[72px_1fr] gap-1.5">
                <select
                  aria-label="Key Root"
                  value={scaleRoot}
                  onChange={(e) => setScaleRoot(Number(e.target.value))}
                  className="h-8 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] px-2 text-xs font-mono text-[var(--studio-text-strong)]"
                >
                  {NOTE_NAMES.map((n, i) => (
                    <option key={n} value={i}>
                      {n}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Scale Mode"
                  value={scaleId}
                  onChange={(e) => setScaleId(e.target.value as ScaleId)}
                  className="h-8 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
                >
                  {SCALES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {lang === 'ar' ? s.nameAr : s.name}
                    </option>
                  ))}
                </select>
              </div>
              {activeScaleObj && (
                <div className="text-[10px] font-mono text-[var(--studio-text-muted)]">
                  {NOTE_NAMES[scaleRoot]} · {activeScaleObj.name}
                </div>
              )}
            </div>

            <div className="studio-well p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--studio-text)]">Grid &amp; Snap</span>
                <button
                  type="button"
                  onClick={() => onToggleSnap?.()}
                  className={`h-6 px-2 rounded text-[10px] font-bold ${
                    project.snapToGrid
                      ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                      : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                  }`}
                >
                  {project.snapToGrid ? 'Snap ON' : 'Snap OFF'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <label className="space-y-1 text-[var(--studio-text-muted)]">
                  <span>Step Length</span>
                  <select
                    aria-label="Default note duration"
                    value={noteLengthBeats}
                    onChange={(e) => setNoteLengthBeats(Number(e.target.value))}
                    className="w-full h-8 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] px-2 font-mono text-[var(--studio-text-strong)]"
                  >
                    <option value={0.25}>1/16</option>
                    <option value={0.5}>1/8</option>
                    <option value={1}>1 Beat</option>
                    <option value={2}>2 Beats</option>
                  </select>
                </label>
                <label className="space-y-1 text-[var(--studio-text-muted)]">
                  <span>Row Height</span>
                  <select
                    aria-label="Key row height"
                    value={rowHeight}
                    onChange={(e) => setRowHeight(Number(e.target.value))}
                    className="w-full h-8 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] px-2 font-mono text-[var(--studio-text-strong)]"
                  >
                    <option value={18}>18 px</option>
                    <option value={20}>20 px</option>
                    <option value={22}>22 px</option>
                    <option value={26}>26 px</option>
                    <option value={30}>30 px</option>
                  </select>
                </label>
              </div>
            </div>

            {activeTrack && (
              <div className="studio-well p-2.5 space-y-2.5">
                <div className="text-[11px] font-semibold text-[var(--studio-text)]">
                  Track Output · {activeTrack.name}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--studio-text-muted)]">Volume</span>
                    <span dir="ltr" className="font-mono text-[var(--studio-text)] tabular-nums">
                      {volumeToDbLabel(activeTrack.volume)}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Active track volume"
                    min={0}
                    max={1.25}
                    step={0.02}
                    value={activeTrack.volume}
                    onChange={(e) =>
                      onUpdateTrack(activeTrack.id, { volume: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--studio-text-muted)]">Pan</span>
                    <span dir="ltr" className="font-mono text-[var(--studio-text)] tabular-nums">
                      {activeTrack.pan === 0
                        ? '0'
                        : activeTrack.pan > 0
                        ? `+${Math.round(activeTrack.pan * 100)}`
                        : `${Math.round(activeTrack.pan * 100)}`}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Active track pan"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={activeTrack.pan}
                    onChange={(e) =>
                      onUpdateTrack(activeTrack.id, { pan: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </div>
              </div>
            )}

            <div className="studio-well p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-[var(--studio-text)]">Track &amp; Clip</div>
              <select
                aria-label="Active MIDI Track"
                value={activeTrack?.id ?? ''}
                onChange={(e) => onSelectTrack(e.target.value)}
                className="w-full h-8 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
              >
                {rackTracks.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Virtual Instrument"
                value={resolveInstrumentId(activeTrack?.instrument)}
                onChange={(e) =>
                  activeTrack &&
                  onUpdateTrack(activeTrack.id, { instrument: e.target.value as InstrumentId })
                }
                className="w-full h-8 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-violet-light)]"
              >
                {INSTRUMENT_CATEGORIES.map((cat) => (
                  <optgroup key={cat.id} label={`${cat.label} — ${cat.labelAr}`}>
                    {INSTRUMENTS.filter((inst) => inst.category === cat.id).map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.nameEn}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              {trackClips.length > 0 && (
                <select
                  aria-label="Active MIDI Clip"
                  value={activeClip?.id ?? ''}
                  onChange={(e) => onSelectClip(e.target.value)}
                  className="w-full h-8 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text)]"
                >
                  {trackClips.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.durationBeats}B)
                    </option>
                  ))}
                </select>
              )}

              {activeClip && (
                <div className="flex items-center justify-between gap-1.5 pt-1">
                  <div className="flex items-center gap-1 bg-[var(--studio-surface)] border border-[var(--studio-border)] rounded-[8px] px-2 h-8">
                    <button
                      type="button"
                      onClick={() => onUpdateClipDuration(activeClip.id, Math.max(4, totalBeats - 4))}
                      className="text-xs font-mono text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] px-1"
                    >
                      -1B
                    </button>
                    <span dir="ltr" className="text-xs font-mono text-[var(--studio-teal-text)] tabular-nums">
                      {totalBeats}B
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateClipDuration(activeClip.id, Math.min(32, totalBeats + 4))}
                      className="text-xs font-mono text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] px-1"
                    >
                      +1B
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateClipNotes(activeClip.id, []);
                      setSelectedNoteIds(new Set());
                    }}
                    className="h-8 px-2.5 rounded-[8px] bg-[var(--studio-rec)]/15 hover:bg-[var(--studio-rec)]/25 border border-[var(--studio-rec)]/35 text-xs text-[var(--studio-rec-text)] flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                </div>
              )}
            </div>

            {selectedNote && activeClip && (
              <div className="studio-well p-2.5 space-y-2 border-[var(--studio-teal)]/45">
                <div className="flex items-center justify-between text-[11px] font-mono text-[var(--studio-teal-text)]">
                  <span>
                    {selectedNoteIds.size > 1
                      ? `${selectedNoteIds.size} notes selected`
                      : `${selectedNote.cents ? `${midiToNoteName(selectedNote.pitch + 1)}½♭` : midiToNoteName(selectedNote.pitch)} · ${selectedNote.startBeat.toFixed(2)}B`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateClipNotes(
                        activeClip.id,
                        notes.filter((n) => !selectedNoteIds.has(n.id))
                      );
                      setSelectedNoteIds(new Set());
                    }}
                    className="px-1.5 py-0.5 rounded bg-[var(--studio-rec)]/20 text-[var(--studio-rec-text)] text-[10px]"
                  >
                    Delete
                  </button>
                </div>
                <button
                  type="button"
                  data-testid="piano-quarter-tone"
                  aria-pressed={Boolean(selectedNote.cents)}
                  onClick={() => {
                    const on = !selectedNote.cents;
                    const ids = selectedNoteIds.size > 1 ? selectedNoteIds : new Set([selectedNote.id]);
                    onUpdateClipNotes(
                      activeClip.id,
                      notes.map(({ cents, ...n }) =>
                        ids.has(n.id)
                          ? on ? { ...n, cents: 50 } : n
                          : cents ? { ...n, cents } : n
                      )
                    );
                    if (activeTrack) {
                      audioEngine.previewNote(activeTrack, selectedNote.pitch + (on ? 0.5 : 0), selectedNote.velocity, 0.3);
                    }
                  }}
                  className={`w-full min-h-[32px] rounded border text-[11px] font-semibold ${
                    selectedNote.cents
                      ? 'bg-[var(--studio-teal)] border-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-strong)]'
                  }`}
                >
                  ¼ {lang === 'ar' ? 'ربع تون' : 'Quarter tone'}
                </button>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-[var(--studio-text-muted)]">Vel</span>
                  <input
                    type="range"
                    aria-label="Selected note velocity"
                    min={10}
                    max={127}
                    value={selectedNote.velocity}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onUpdateClipNotes(
                        activeClip.id,
                        selectedNoteIds.size > 1
                          ? updateSelectedNotesVelocity(notes, selectedNoteIds, v)
                          : updateMidiNoteVelocity(notes, selectedNote.id, v)
                      );
                    }}
                    className="studio-slider flex-1"
                  />
                  <span dir="ltr" className="font-mono text-[var(--studio-text-strong)] tabular-nums w-7 text-right">
                    {selectedNote.velocity}
                  </span>
                </div>
              </div>
            )}

            {activeClip && (
              <AIMelodyBox
                key={activeClip.id}
                lang={lang}
                notes={notes}
                totalBeats={totalBeats}
                bpm={project.bpm}
                scaleRoot={scaleRoot}
                scaleId={scaleId}
                instrument={String(activeTrack?.instrument ?? '')}
                onChange={(next) => onUpdateClipNotes(activeClip.id, next)}
              />
            )}

            {activeClip && (
              <AIPianoRollTheoryBar
                notes={notes}
                scaleRoot={scaleRoot}
                scaleId={scaleId}
                totalBeats={totalBeats}
                activeTrack={activeTrack}
                lang={lang}
                onChangeScale={(r, s) => {
                  setScaleRoot(r);
                  setScaleId(s);
                }}
                onReplaceNotes={(nextNotes) => onUpdateClipNotes(activeClip.id, nextNotes)}
                onAppendNotes={(added) => onUpdateClipNotes(activeClip.id, [...notes, ...added])}
              />
            )}
          </aside>
        )}
      </div>
    </div>
  );
});
