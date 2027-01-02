import { automationTargetTrack } from '../core/automation';
import { DRUM_KITS } from '../core/presets';
import { cloneLaneVoiceSpec } from '../core/instruments/drumKitVoices';
import type { DrumLane, DrumSampleType } from '../core/types';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Combine,
  Copy,
  Drum,
  Edit3,
  Magnet,
  Maximize2,
  Mic,
  Minimize2,
  MoreHorizontal,
  MoreVertical,
  Music,
  Plus,
  Scissors,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { audioEngine } from '../core/audioEngine';
import { useLiveMeters, useLivePlayhead } from '../core/useAudioTelemetry';
import { quantizeBeat } from '../core/musicTheory';
import { readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';
import { computePianoGridDimensions } from '../core/viewportLayout';
import {
  computeMinMaxWaveformForWindow,
  SUPPORTED_AUDIO_ACCEPT,
  validateAudioFile,
} from '../core/waveformCache';
import { isDesktopApp } from '../desktop/apiBase';
import { openDesktopFiles } from '../desktop/fileBridge';
import { useMultiTouchZoom } from '../hooks/useMultiTouchZoom';
import { useViewportOrientation } from '../hooks/useViewportOrientation';
import {
  AudioAssetRecord,
  Clip,
  Language,
  Pattern,
  ProjectState,
  QuantizeGrid,
  Track,
  TrackType,
} from '../core/types';
import { UI_TEXT } from '../core/i18n';

const SWATCH_COLORS = [
  '#BE3AFC',
  '#3697FC',
  '#21ED5C',
  '#FB7628',
  '#01E4F2',
  '#5C11CA',
  '#EB03D5',
  '#FB4555',
];

function getTrackTypeIcon(type: TrackType) {
  if (type === 'audio') return Mic;
  if (type === 'drum') return Drum;
  if (type === 'automation') return SlidersHorizontal;
  return Music;
}

const AudioWaveformCanvas: React.FC<{
  asset?: AudioAssetRecord;
  audioStartOffsetSec: number;
  clipDurationSec: number;
  color: string;
}> = ({ asset, audioStartOffsetSec, clipDurationSec, color }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeSignal = useStudioThemeSignal();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const palette = readStudioCanvasPalette();
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(24, Math.round(rect.width) || 120);
      const cssH = Math.max(20, Math.round(rect.height) || 40);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
        canvas.width = cssW * dpr;
        canvas.height = cssH * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      const midY = cssH / 2;
      const halfH = Math.max(5, (cssH - 2) / 2);

      ctx.strokeStyle = palette.canvasGrid;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(cssW, midY);
      ctx.stroke();

      if (asset && asset.channels.length > 0 && asset.channels[0].length > 0) {
        const { mins, maxs } = computeMinMaxWaveformForWindow(
          asset,
          audioStartOffsetSec,
          Math.max(0.05, clipDurationSec),
          cssW
        );
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.96;
        for (let x = 0; x < cssW; x++) {
          const mn = Math.max(-1, Math.min(0, mins[x]));
          const mx = Math.min(1, Math.max(0, maxs[x]));
          const topY = midY - mx * halfH;
          const botY = midY - mn * halfH;
          const h = Math.max(2, botY - topY);
          ctx.fillRect(x, topY, 1.2, h);
        }
      }
      ctx.restore();
    };

    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [asset, audioStartOffsetSec, clipDurationSec, color, themeSignal]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="audio-waveform-canvas"
      className="w-full h-full block"
    />
  );
};

const LiveRecordingWaveformCanvas: React.FC<{
  peaks: number[];
}> = ({ peaks }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeSignal = useStudioThemeSignal();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const palette = readStudioCanvasPalette();
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(24, Math.round(rect.width) || 120);
    const cssH = Math.max(20, Math.round(rect.height) || 40);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);
    const midY = cssH / 2;
    const list = peaks.length > 0 ? peaks : [0.06, 0.08, 0.06];
    const barW = Math.max(1.5, cssW / Math.max(1, list.length));
    ctx.fillStyle = palette.rec;
    for (let i = 0; i < list.length; i++) {
      const h = Math.max(2, Math.min(cssH - 4, list[i] * (cssH - 4)));
      ctx.fillRect(i * barW, midY - h / 2, Math.max(1, barW - 0.6), h);
    }
    ctx.restore();
  }, [peaks, themeSignal]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="playlist-live-recording-canvas"
      className="w-full h-full block"
    />
  );
};

interface PlaylistPlayheadLineProps {
  isPlaying: boolean;
  fallbackBeat: number;
  pxPerBeat: number;
  showTriangle?: boolean;
}

const PlaylistPlayheadLine: React.FC<PlaylistPlayheadLineProps> = React.memo(
  ({ isPlaying, fallbackBeat, pxPerBeat, showTriangle = false }) => {
    const liveBeat = useLivePlayhead(isPlaying, fallbackBeat);
    return (
      <div
        className={`absolute top-0 bottom-0 w-[2px] pointer-events-none z-[15] ${showTriangle ? '' : 'opacity-90'}`}
        style={{
          left: `${liveBeat * pxPerBeat}px`,
          backgroundColor: 'var(--studio-playhead)',
        }}
      >
        {showTriangle && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -left-[5px] w-0 h-0 border-l-[6px] border-r-[6px] border-t-[8px] border-l-transparent border-r-transparent"
            style={{ borderTopColor: 'var(--studio-playhead)' }}
          />
        )}
      </div>
    );
  }
);

interface PlaylistLiveRecordingClipProps {
  trackName: string;
  recStartBeat: number;
  isPlaying: boolean;
  fallbackBeat: number;
  pxPerBeat: number;
  overridePeaks?: number[];
}

const PlaylistLiveRecordingClip: React.FC<PlaylistLiveRecordingClipProps> = React.memo(
  ({ trackName, recStartBeat, isPlaying, fallbackBeat, pxPerBeat, overridePeaks }) => {
    const liveBeat = useLivePlayhead(isPlaying, fallbackBeat);
    const vocalMeters = useLiveMeters('vocals', isPlaying, true, 0, !overridePeaks);
    const peaks = overridePeaks ?? vocalMeters.recordingWavePeaks;
    return (
      <div
        data-testid="playlist-live-recording-clip"
        className="absolute top-1 bottom-1 rounded-lg overflow-hidden border border-[var(--studio-rec)] bg-[var(--studio-rec)]/20 z-10 pointer-events-none"
        style={{
          left: `${Math.min(recStartBeat, liveBeat) * pxPerBeat}px`,
          width: `${Math.max(40, Math.abs(liveBeat - recStartBeat) * pxPerBeat)}px`,
        }}
      >
        <div className="h-4 px-2 flex items-center justify-between text-[10px] font-bold text-[var(--studio-accent-contrast)] bg-[var(--studio-rec)]">
          <span className="truncate">● REC {trackName}</span>
        </div>
        <div className="h-[calc(100%-16px)] w-full px-0.5 py-0.5">
          <LiveRecordingWaveformCanvas peaks={peaks} />
        </div>
      </div>
    );
  }
);

interface CompactMixerTrackPeaksMapProps {
  trackId: string;
  isPlaying: boolean;
  isRecording: boolean;
  overridePeak?: number;
}

const CompactMixerTrackPeakBar: React.FC<CompactMixerTrackPeaksMapProps> = React.memo(
  ({ trackId, isPlaying, isRecording, overridePeak }) => {
    const meters = useLiveMeters('mixer', isPlaying, isRecording, 0, overridePeak === undefined);
    const pk = overridePeak ?? meters.trackPeaks[trackId] ?? 0;
    const peakPct = Math.min(100, Math.round(pk * 100));
    return (
      <div
        aria-hidden="true"
        className="w-2 h-full rounded-sm overflow-hidden flex flex-col justify-end border border-[var(--studio-border)]"
        style={{ backgroundColor: 'var(--studio-meter-bg)' }}
      >
        <div
          className="w-full transition-all duration-75"
          style={{
            height: `${peakPct}%`,
            background: 'var(--studio-meter-grad)',
          }}
        />
      </div>
    );
  }
);

const ClipSlider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onCommit: (v: number) => void;
}> = ({ label, value, min, max, step, format, onCommit }) => {
  // Follow the finger locally, save once on release (one undo step per change).
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const commit = () => {
    if (draft !== null) onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="block">
      <span className="flex justify-between text-[11px] text-[var(--studio-text-muted)]">
        <span>{label}</span>
        <span className="font-mono text-[var(--studio-text-strong)]">{format(shown)}</span>
      </span>
      <input
        type="range"
        dir="ltr"
        min={min}
        max={max}
        step={step}
        value={shown}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onPointerCancel={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="w-full h-7"
      />
    </label>
  );
};

/** Every built-in voice of one drum type, across all kits. */
const soundChoices = (type: DrumSampleType) =>
  DRUM_KITS.flatMap((kit) =>
    kit.lanes.filter((l) => l.sampleType === type).map((l) => ({ name: l.name, kit: kit.name, voice: l.voice }))
  );

interface PlaylistViewProps {
  project: ProjectState;
  currentBeat?: number;
  isPlaying?: boolean;
  lang: Language;
  audioAssets?: Record<string, AudioAssetRecord>;
  trackPeaks?: Record<string, number>;
  isRecording?: boolean;
  recordingWavePeaks?: number[];
  onSelectTrack: (trackId: string) => void;
  onSelectClip: (clipId: string | null) => void;
  onSeekBeat: (beat: number) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onAddTrack: (type: TrackType) => void;
  onDeleteTrack: (trackId: string) => void;
  onAddClip: (trackId: string, startBeat: number) => void;
  onUpdateClip: (clipId: string, patch: Partial<Clip>) => void;
  onDuplicateClip: (clipId: string) => void;
  onPasteClip: (clip: Clip, targetTrackId: string, atBeat: number) => void;
  onDeleteClip: (clipId: string) => void;
  onSplitClip: (clipId: string, atBeat: number) => void;
  onMergeClips: (clipIds: Set<string>) => void;
  onUpdateLoopRange: (startBeat: number, endBeat: number) => void;
  onToggleSnap: () => void;
  onChangeQuantize: (q: QuantizeGrid) => void;
  onOpenClipEditor: (clip: Clip) => void;
  onNewPattern: (startBeat: number) => void;
  selectAllRequested: boolean;
  onSelectAllHandled: () => void;
  onDeleteClips: (ids: Set<string>) => void;
  onDuplicateClips: (ids: Set<string>) => void;
  onUpdatePattern: (pattern: Pattern) => void;
  onImportAudioFile?: (
    file: File,
    opts?: { targetTrackId?: string; startBeat?: number; createNewTrack?: boolean }
  ) => Promise<void> | void;
  onRelinkAudioClip?: (clipId: string, file: File) => Promise<void> | void;
  onDetectClipTempo?: (clip: Clip) => Promise<void> | void;
  onAlignClipFirstBeat?: (clip: Clip) => void;
  onOpenTemplates?: () => void;
  onOpenPlugin?: (target: 'track' | 'bus' | 'master', trackId: string | null, fxId: string) => void;
  onOpenFxDrawer?: (trackId: string) => void;
}

export const PlaylistView: React.FC<PlaylistViewProps> = React.memo(({
  project,
  currentBeat = 0,
  isPlaying = false,
  lang,
  audioAssets = {},
  trackPeaks,
  isRecording = false,
  recordingWavePeaks,
  onSelectTrack,
  onSelectClip,
  onSeekBeat,
  onUpdateTrack,
  onAddTrack,
  onDeleteTrack,
  onAddClip,
  onUpdateClip,
  onDuplicateClip,
  onPasteClip,
  onDeleteClip,
  onSplitClip,
  onMergeClips,
  onUpdateLoopRange,
  onToggleSnap,
  onChangeQuantize,
  onOpenClipEditor,
  onNewPattern,
  selectAllRequested,
  onSelectAllHandled,
  onDeleteClips,
  onDuplicateClips,
  onUpdatePattern,
  onImportAudioFile,
  onRelinkAudioClip,
  onDetectClipTempo,
  onAlignClipFirstBeat,
  onOpenTemplates: _onOpenTemplates,
  onOpenPlugin,
  onOpenFxDrawer,
}) => {
  const t = UI_TEXT[lang];
  const viewport = useViewportOrientation();
  const [pxPerBeat, setPxPerBeat] = useState(48);
  const [copiedClip, setCopiedClip] = useState<Clip | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toolbarExpanded, setToolbarExpanded] = useState<boolean>(
    () => !viewport.isCompactLandscape
  );
  const [showCompactMixer, setShowCompactMixer] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth >= 1024 && window.innerHeight >= 660
  );
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(new Set());
  const [trackMenuAnchor, setTrackMenuAnchor] = useState<{
    trackId: string;
    top: number;
    left: number;
    right: number;
    bottom: number;
  } | null>(null);
  const [trackMenuNameDraft, setTrackMenuNameDraft] = useState('');
  const [clipMenuOpen, setClipMenuOpen] = useState(false);
  const [renamingTrackId, setRenamingTrackId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [scrollViewportWidth, setScrollViewportWidth] = useState(640);
  const [isDraggingAudio, setIsDraggingAudio] = useState(false);
  const [importError, setImportError] = useState('');
  const [soundClipId, setSoundClipId] = useState<string | null>(null);
  const [clipActions, setClipActions] = useState<{ clipId: string; top: number; left: number } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const relinkInputRef = useRef<HTMLInputElement>(null);
  const relinkClipIdRef = useRef<string | null>(null);
  const clipMenuRef = useRef<HTMLDivElement>(null);
  const trackMenuPopoverRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const recStartBeatRef = useRef<number | null>(null);
  const prevCompactRef = useRef<boolean>(viewport.isCompactLandscape);
  const trackRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const shouldSnap = project.snapToGrid && project.quantize !== 'off';
  const snapBeat = (rawBeat: number) =>
    shouldSnap ? quantizeBeat(rawBeat, project.quantize) : Number(rawBeat.toFixed(2));

  useEffect(() => {
    setClipMenuOpen(false);
  }, [project.selectedClipId]);

  useEffect(() => {
    if (!trackMenuAnchor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrackMenuAnchor(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        trackMenuPopoverRef.current &&
        target &&
        !trackMenuPopoverRef.current.contains(target)
      ) {
        setTrackMenuAnchor(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [trackMenuAnchor]);

  useEffect(() => {
    if (!clipMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setClipMenuOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (clipMenuRef.current && target && !clipMenuRef.current.contains(target)) {
        setClipMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [clipMenuOpen]);

  useEffect(() => {
    if (isRecording) {
      if (recStartBeatRef.current === null) {
        recStartBeatRef.current = isPlaying ? audioEngine.getPlayheadBeat() : currentBeat;
      }
    } else {
      recStartBeatRef.current = null;
    }
  }, [isRecording, isPlaying, currentBeat]);

  useEffect(() => {
    if (prevCompactRef.current !== viewport.isCompactLandscape) {
      prevCompactRef.current = viewport.isCompactLandscape;
      setToolbarExpanded(!viewport.isCompactLandscape);
    }
  }, [viewport.isCompactLandscape]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const w = Math.round(el.clientWidth);
      if (w > 0) setScrollViewportWidth(w);
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const trackHeaderClass = viewport.isCompactLandscape
    ? 'w-[176px]'
    : 'w-[140px] sm:w-[196px]';
  const trackHeaderWidthPx = viewport.isCompactLandscape ? 176 : viewport.width < 640 ? 140 : 196;

  const lastAutoScrollKeyRef = useRef<string>('');
  const previousSelectedClipRef = useRef<string | null>(null);
  useEffect(() => {
    const trackId = project.selectedTrackId;
    if (!trackId) return;
    const key = `${trackId}|${project.selectedClipId ?? ''}|${project.tracks.length}`;
    const previousId = previousSelectedClipRef.current;
    previousSelectedClipRef.current = project.selectedClipId ?? null;
    // Deleting a clip must leave the view where the person is working.
    if (previousId && !project.clips.some((c) => c.id === previousId)) {
      lastAutoScrollKeyRef.current = key;
      return;
    }
    if (lastAutoScrollKeyRef.current === key) return;

    const raf = requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      const rowEl = trackRowRefs.current[trackId];
      if (!container || !rowEl || container.clientHeight <= 0) return;

      lastAutoScrollKeyRef.current = key;
      const stickyHeaderH = viewport.isCompactLandscape ? 28 : 34;
      const scRect = container.getBoundingClientRect();
      const rowRect = rowEl.getBoundingClientRect();
      const rowTop = rowRect.top - scRect.top + container.scrollTop;
      const rowBottom = rowRect.bottom - scRect.top + container.scrollTop;
      const visibleTop = container.scrollTop + stickyHeaderH;
      const visibleBottom = container.scrollTop + container.clientHeight;
      if (rowBottom > visibleBottom) {
        container.scrollTop = Math.max(0, rowBottom - container.clientHeight + 8);
      } else if (rowTop < visibleTop) {
        container.scrollTop = Math.max(0, rowTop - stickyHeaderH);
      }

      if (project.selectedClipId) {
        const clip = project.clips.find(
          (c) => c.id === project.selectedClipId && c.trackId === trackId
        );
        if (clip) {
          const clipStartPx = clip.startBeat * pxPerBeat;
          const clipEndPx = (clip.startBeat + clip.durationBeats) * pxPerBeat;
          const laneVisibleWidth = Math.max(80, container.clientWidth - trackHeaderWidthPx);
          if (clipStartPx < container.scrollLeft || clipStartPx >= container.scrollLeft + laneVisibleWidth - 24) {
            container.scrollLeft = Math.max(0, clipStartPx - 24);
          } else if (clipEndPx > container.scrollLeft + laneVisibleWidth && clipStartPx > container.scrollLeft) {
            container.scrollLeft = Math.max(0, clipStartPx - 24);
          }
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [
    project.selectedTrackId,
    project.selectedClipId,
    project.tracks.length,
    project.clips,
    pxPerBeat,
    trackHeaderWidthPx,
    viewport.isCompactLandscape,
  ]);

  const dragStateRef = useRef<{
    clipId: string;
    mode: 'move' | 'resize';
    startClientX: number;
    startClientY: number;
    origStartBeat: number;
    origDurationBeats: number;
    origTrackId: string;
  } | null>(null);
  const pxPerBeatRef = useRef(pxPerBeat);
  pxPerBeatRef.current = pxPerBeat;
  const dragListenersRef = useRef<{
    move: (e: PointerEvent) => void;
    end: (e: PointerEvent) => void;
  } | null>(null);

  const loopDragRef = useRef<{
    edge: 'start' | 'end';
    startClientX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  const pinchHandlers = useMultiTouchZoom((factor) => {
    setPxPerBeat((z) => Math.max(24, Math.min(112, Math.round(z * factor))));
  });

  // The timeline does not get shorter while open, so removing the last clip cannot pull the view back.
  const widestRef = useRef({ projectId: project.id, beats: 0 });
  const neededBeats = Math.max(
    32,
    Math.ceil(
      project.clips.reduce((m, c) => Math.max(m, c.startBeat + c.durationBeats), 16) / 4
    ) *
      4 +
      8
  );
  if (widestRef.current.projectId !== project.id) widestRef.current = { projectId: project.id, beats: 0 };
  widestRef.current.beats = Math.max(widestRef.current.beats, neededBeats);
  const minBeats = widestRef.current.beats;
  const { displayBeats: totalBeats, gridWidthPx: timelineWidthPx } = computePianoGridDimensions(
    minBeats,
    pxPerBeat,
    Math.max(0, scrollViewportWidth - trackHeaderWidthPx)
  );

  const selectedClip = project.clips.find((c) => c.id === project.selectedClipId) ?? null;

  // Audio clips open their sound settings here instead of jumping to the vocal studio.
  const openClipEditor = (clip: Clip) => {
    if (clip.type === 'audio') setSoundClipId(clip.id);
    else onOpenClipEditor(clip);
  };

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const rawBeat = Math.max(0, x / pxPerBeat);
    onSeekBeat(snapBeat(rawBeat));
  };

  const handleLaneDoubleClick = (trackId: string, e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rawBeat = Math.max(0, (e.clientX - rect.left) / pxPerBeat);
    const beat = shouldSnap ? snapBeat(rawBeat) : Math.floor(rawBeat);
    onAddClip(trackId, beat);
  };

  const findTrackAtClientY = (clientY: number, fallbackId: string): string => {
    let nearestId = fallbackId;
    let nearestDist = Infinity;
    for (const tr of project.tracks) {
      const el = trackRowRefs.current[tr.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) return tr.id;
      const dist = clientY < r.top ? r.top - clientY : clientY - r.bottom;
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestId = tr.id;
      }
    }
    return nearestId;
  };

  const findTrackAtDropY = (clientY: number): string | null => {
    for (const tr of project.tracks) {
      const el = trackRowRefs.current[tr.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) {
        return tr.id;
      }
    }
    return null;
  };

  const handleImportSingleAudio = async (
    file: File,
    opts?: { targetTrackId?: string; startBeat?: number; createNewTrack?: boolean }
  ) => {
    setImportError('');
    const check = validateAudioFile(file);
    if (!check.valid) {
      setImportError(check.error ?? 'Unsupported audio file.');
      return;
    }
    if (!onImportAudioFile) return;
    try {
      await onImportAudioFile(file, opts);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : `Could not import "${file.name}". Unsupported or corrupt audio file.`
      );
    }
  };

  const triggerFallbackFileInput = () => {
    if (importInputRef.current) {
      importInputRef.current.value = '';
      importInputRef.current.click();
      return;
    }

    const tempInput = document.createElement('input');
    tempInput.type = 'file';
    tempInput.accept =
      SUPPORTED_AUDIO_ACCEPT || 'audio/*,.wav,.mp3,.ogg,.m4a,.flac,.aac,.webm';
    tempInput.style.position = 'fixed';
    tempInput.style.left = '-9999px';
    tempInput.onchange = async (event) => {
      const target = event.target as HTMLInputElement;
      const f = target.files?.[0];
      if (f) {
        const liveBeat = isPlaying ? audioEngine.getPlayheadBeat() : currentBeat;
        await handleImportSingleAudio(f, {
          targetTrackId: project.selectedTrackId || undefined,
          startBeat: Math.max(0, snapBeat(liveBeat)),
        });
      }
      tempInput.remove();
    };
    document.body.appendChild(tempInput);
    tempInput.click();
  };

  const handleTriggerImport = async () => {
    if (!onImportAudioFile) return;

    if (isDesktopApp()) {
      try {
        const desktopFiles = await openDesktopFiles({
          title: 'Import Audio File',
          multiple: false,
          filterName: 'Audio Files',
          extensions: ['wav', 'mp3', 'ogg', 'm4a', 'flac', 'aac', 'webm'],
        });
        if (desktopFiles && desktopFiles.length > 0) {
          const liveBeat = isPlaying ? audioEngine.getPlayheadBeat() : currentBeat;
          await handleImportSingleAudio(desktopFiles[0], {
            targetTrackId: project.selectedTrackId || undefined,
            startBeat: Math.max(0, snapBeat(liveBeat)),
          });
          return;
        }
      } catch {
        // Fallback to standard file picker
      }
    }

    triggerFallbackFileInput();
  };

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const handlePlaylistDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingAudio(true);
  };

  const handlePlaylistDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (!isDraggingAudio) setIsDraggingAudio(true);
  };

  const handlePlaylistDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingAudio(false);
  };

  const handlePlaylistDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingAudio(false);

    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;

    const sc = scrollContainerRef.current;
    let dropBeat = 0;
    if (sc) {
      const rect = sc.getBoundingClientRect();
      const laneX = e.clientX - rect.left + sc.scrollLeft - trackHeaderWidthPx;
      const rawBeat = Math.max(0, laneX / pxPerBeat);
      dropBeat = snapBeat(rawBeat);
    }

    const hitTrackId = findTrackAtDropY(e.clientY);
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      await handleImportSingleAudio(file, {
        targetTrackId: i === 0 && hitTrackId ? hitTrackId : undefined,
        startBeat: Math.max(0, dropBeat),
        createNewTrack: !hitTrackId || i > 0,
      });
    }
  };

  const detachClipDrag = () => {
    const listeners = dragListenersRef.current;
    if (!listeners) return;
    window.removeEventListener('pointermove', listeners.move);
    window.removeEventListener('pointerup', listeners.end);
    window.removeEventListener('pointercancel', listeners.end);
    dragListenersRef.current = null;
  };

  const applyClipDrag = (clientX: number, clientY: number) => {
    const st = dragStateRef.current;
    if (!st) return;
    const deltaBeats = (clientX - st.startClientX) / pxPerBeatRef.current;
    if (st.mode === 'move') {
      const rawStart = Math.max(0, st.origStartBeat + deltaBeats);
      const nextStart = snapBeat(rawStart);
      const targetTrackId = findTrackAtClientY(clientY, st.origTrackId);
      const targetTrack = project.tracks.find((tr) => tr.id === targetTrackId);
      onUpdateClip(st.clipId, {
        startBeat: nextStart,
        trackId: targetTrackId,
        color: targetTrack?.color,
      });
    } else {
      const rawDur = Math.max(0.5, st.origDurationBeats + deltaBeats);
      const nextDur = shouldSnap
        ? Math.max(0.25, quantizeBeat(rawDur, project.quantize))
        : Number(rawDur.toFixed(2));
      onUpdateClip(st.clipId, { durationBeats: nextDur });
    }
  };

  const applyClipDragRef = useRef(applyClipDrag);
  applyClipDragRef.current = applyClipDrag;

  const startClipDrag = (
    e: React.PointerEvent<HTMLElement>,
    clip: Clip,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    onSelectTrack(clip.trackId);
    onSelectClip(clip.id);
    if (multiSelectMode || e.shiftKey) {
      setSelectedClipIds((prev) => {
        const next = new Set(prev);
        if (next.has(clip.id)) next.delete(clip.id);
        else next.add(clip.id);
        return next;
      });
    } else {
      setSelectedClipIds(new Set([clip.id]));
    }
    dragStateRef.current = {
      clipId: clip.id,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStartBeat: clip.startBeat,
      origDurationBeats: clip.durationBeats,
      origTrackId: clip.trackId,
    };
    if (!dragListenersRef.current) {
      const move = (ev: PointerEvent) => applyClipDragRef.current(ev.clientX, ev.clientY);
      const end = () => {
        dragStateRef.current = null;
        detachClipDrag();
      };
      dragListenersRef.current = { move, end };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    }
  };

  useEffect(() => {
    return () => {
      dragStateRef.current = null;
      const listeners = dragListenersRef.current;
      if (!listeners) return;
      window.removeEventListener('pointermove', listeners.move);
      window.removeEventListener('pointerup', listeners.end);
      window.removeEventListener('pointercancel', listeners.end);
      dragListenersRef.current = null;
    };
  }, []);

  const startLoopDrag = (e: React.PointerEvent<HTMLElement>, edge: 'start' | 'end') => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    loopDragRef.current = {
      edge,
      startClientX: e.clientX,
      origStart: project.loopStartBeat,
      origEnd: project.loopEndBeat,
    };
  };

  const moveLoopDrag = (e: React.PointerEvent<HTMLElement>) => {
    const st = loopDragRef.current;
    if (!st) return;
    const delta = (e.clientX - st.startClientX) / pxPerBeat;
    if (st.edge === 'start') {
      const raw = Math.max(0, Math.min(st.origEnd - 1, st.origStart + delta));
      const snapped = snapBeat(raw);
      onUpdateLoopRange(Math.min(st.origEnd - 1, snapped), st.origEnd);
    } else {
      const raw = Math.max(st.origStart + 1, st.origEnd + delta);
      const snapped = snapBeat(raw);
      onUpdateLoopRange(st.origStart, Math.max(st.origStart + 1, snapped));
    }
  };

  const endLoopDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!loopDragRef.current) return;
    loopDragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleAutomationPointer = (
    e: React.PointerEvent<SVGSVGElement>,
    clip: Clip
  ) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const beat = Number((relX * clip.durationBeats).toFixed(2));
    const value = Number((1 - relY).toFixed(2));

    const pts = [...(clip.automationPoints ?? [])];
    const nearIdx = pts.findIndex((p) => Math.abs(p.beat - beat) < Math.max(0.2, clip.durationBeats * 0.08));
    if (nearIdx >= 0) {
      pts[nearIdx] = { ...pts[nearIdx], beat, value };
    } else {
      pts.push({ id: `ap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, beat, value });
    }
    pts.sort((a, b) => a.beat - b.beat);
    onUpdateClip(clip.id, { automationPoints: pts });
  };

  const mergeCount = selectedClipIds.size;

  useEffect(() => {
    if (!selectAllRequested) return;
    setMultiSelectMode(true);
    setSelectedClipIds(new Set(project.clips.map((c) => c.id)));
    onSelectAllHandled();
  }, [selectAllRequested, project.clips, onSelectAllHandled]);

  const clearSelection = () => {
    setSelectedClipIds(new Set());
    setMultiSelectMode(false);
  };

  return (
    <div
      className={`${
        isFullscreen ? 'fixed inset-0 z-40' : 'flex-1 h-full min-h-0'
      } flex flex-col bg-[var(--studio-deep-bg)] relative`}
      data-testid="playlist-view"
      onDragEnter={handlePlaylistDragEnter}
      onDragOver={handlePlaylistDragOver}
      onDragLeave={handlePlaylistDragLeave}
      onDrop={handlePlaylistDrop}
    >
      <input
        ref={importInputRef}
        type="file"
        data-testid="playlist-import-input"
        accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac,.aac,.webm"
        style={{
          position: 'fixed',
          width: '1px',
          height: '1px',
          opacity: 0,
          pointerEvents: 'none',
          left: '-9999px',
        }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            const liveBeat = isPlaying ? audioEngine.getPlayheadBeat() : currentBeat;
            await handleImportSingleAudio(f, {
              targetTrackId: project.selectedTrackId || undefined,
              startBeat: Math.max(0, snapBeat(liveBeat)),
            });
          }
          e.target.value = '';
        }}
      />

      <input
        ref={relinkInputRef}
        type="file"
        data-testid="relink-audio-input"
        accept={SUPPORTED_AUDIO_ACCEPT}
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          const targetClipId = relinkClipIdRef.current;
          relinkClipIdRef.current = null;
          if (f && targetClipId && onRelinkAudioClip) {
            setImportError('');
            try {
              await onRelinkAudioClip(targetClipId, f);
            } catch (err) {
              setImportError(
                err instanceof Error ? err.message : `Could not relink "${f.name}".`
              );
            }
          }
          e.target.value = '';
        }}
      />

      {isDraggingAudio && (
        <div
          data-testid="playlist-drop-overlay"
          className="absolute inset-0 z-50 pointer-events-none bg-[var(--studio-bg)]/80 backdrop-blur-sm border-2 border-dashed border-[var(--studio-teal)] flex flex-col items-center justify-center gap-2 p-6 text-center"
        >
          <div className="w-12 h-12 rounded-2xl bg-[var(--studio-teal-tint)] border border-[var(--studio-teal-border)] flex items-center justify-center">
            <Upload className="w-6 h-6 text-[var(--studio-teal-text)]" />
          </div>
          <div className="text-base font-bold text-[var(--studio-text-strong)]">Drop audio here</div>
          <p className="text-xs text-[var(--studio-text-muted)]">
            Supports WAV, MP3, OGG, M4A, FLAC · Drops onto hovered track at snapped beat or creates a new Audio track
          </p>
        </div>
      )}

      {/* شريط علوي واحد مضغوط: Playlist + MIDI + Automation + Import + Expand في نفس الصف */}
      <div className="shrink-0 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1 space-y-1">
        <div className="flex items-center justify-between gap-1.5 overflow-x-auto studio-scroll">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setToolbarExpanded((v) => !v)}
              aria-label="Toggle playlist toolbar"
              className="h-7 px-2 rounded-md bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] flex items-center gap-1 text-xs"
            >
              {toolbarExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{t.playlist}</span>
            </button>

            <button
              type="button"
              data-testid="playlist-add-midi-btn"
              onClick={() => onAddTrack('midi')}
              className="flex items-center gap-1 h-7 px-2.5 rounded-md studio-btn-primary text-xs font-medium whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>MIDI</span>
            </button>

            <button
              type="button"
              onClick={() => onAddTrack('automation')}
              className="flex items-center gap-1 h-7 px-2.5 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text)] whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
              <span>Automation</span>
            </button>

            <button
              type="button"
              data-testid="playlist-new-pattern-btn"
              onClick={() =>
                onNewPattern(snapBeat(isPlaying ? audioEngine.getPlayheadBeat() : currentBeat))
              }
              className="flex items-center gap-1 h-7 px-2.5 rounded-md bg-[var(--studio-violet-tint)] hover:opacity-90 border border-[var(--studio-accent-border)] text-xs font-semibold text-[var(--studio-violet-light)] whitespace-nowrap"
            >
              <Drum className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'باترن' : 'Pattern'}</span>
            </button>

            {onImportAudioFile && (
              <button
                type="button"
                data-testid="playlist-import-btn"
                onClick={handleTriggerImport}
                className="flex items-center gap-1 h-7 px-2.5 rounded-md bg-[var(--studio-teal-tint)] hover:opacity-90 border border-[var(--studio-teal-border)] text-xs font-semibold text-[var(--studio-teal-text)] whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'استيراد' : 'Import'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {viewport.width >= 1024 && !viewport.isCompactLandscape && (
              <button
                type="button"
                data-testid="toggle-playlist-mixer-strip"
                onClick={() => setShowCompactMixer((v) => !v)}
                aria-pressed={showCompactMixer}
                className={`h-7 px-2 rounded-md text-xs font-medium flex items-center gap-1 whitespace-nowrap border ${
                  showCompactMixer
                    ? 'bg-[var(--studio-violet-tint)] text-[var(--studio-violet-light)] border-[var(--studio-accent-border)]'
                    : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">{lang === 'ar' ? 'الميكسر' : 'Mixer'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMultiSelectMode((m) => !m)}
              aria-pressed={multiSelectMode}
              className={`h-7 px-2 rounded-md text-xs font-medium flex items-center gap-1 whitespace-nowrap border ${
                multiSelectMode
                  ? 'bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)] border-[var(--studio-teal-border)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Multi ({mergeCount})</span>
            </button>

            {multiSelectMode && mergeCount >= 1 && (
              <div
                data-testid="selection-actions"
                className="fixed inset-x-0 bottom-3 z-[60] mx-auto w-max max-w-[95vw] flex items-center gap-1.5 p-1.5 rounded-xl bg-[var(--studio-elevated)] border border-[var(--studio-teal-border)] shadow-2xl"
              >
                <span className="px-2 text-xs font-semibold text-[var(--studio-text-strong)] whitespace-nowrap">
                  {lang === 'ar' ? `محدد: ${mergeCount}` : `${mergeCount} selected`}
                </span>
                {[
                  { label: t.duplicate, run: () => onDuplicateClips(selectedClipIds) },
                  { label: lang === 'ar' ? 'حذف' : 'Delete', run: () => onDeleteClips(selectedClipIds) },
                  { label: lang === 'ar' ? 'إلغاء التحديد' : 'Cancel', run: () => {} },
                ].map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() => {
                      action.run();
                      clearSelection();
                    }}
                    className="h-9 px-3 rounded-lg bg-[var(--studio-surface)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text)] whitespace-nowrap"
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}

            {mergeCount >= 2 && (
              <button
                type="button"
                onClick={() => {
                  onMergeClips(selectedClipIds);
                  setSelectedClipIds(new Set());
                  setMultiSelectMode(false);
                }}
                className="h-7 px-2 rounded-md bg-[var(--studio-secondary)] hover:bg-[var(--studio-secondary-hover)] text-xs font-semibold text-[var(--studio-accent-contrast)] flex items-center gap-1 whitespace-nowrap"
              >
                <Combine className="w-3.5 h-3.5" />
                <span>{t.merge}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setPxPerBeat((z) => Math.max(24, z - 8))}
              aria-label="Zoom out timeline"
              className="w-7 h-7 flex items-center justify-center rounded-md bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPxPerBeat((z) => Math.min(112, z + 8))}
              aria-label="Zoom in timeline"
              className="w-7 h-7 flex items-center justify-center rounded-md bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              aria-label={t.fullscreen}
              aria-pressed={isFullscreen}
              className={`w-7 h-7 flex items-center justify-center rounded-md border ${
                isFullscreen
                  ? 'bg-[var(--studio-accent)] border-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {toolbarExpanded && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--studio-border)]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={onToggleSnap}
                aria-pressed={project.snapToGrid}
                className={`flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium whitespace-nowrap border ${
                  project.snapToGrid
                    ? 'bg-[var(--studio-secondary-tint)] text-[var(--studio-blue-text)] border-[var(--studio-secondary-border)]'
                    : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                }`}
              >
                <Magnet className="w-3.5 h-3.5" />
                <span>{t.snap}</span>
              </button>

              <select
                aria-label="Grid Quantization"
                value={project.quantize}
                onChange={(e) => onChangeQuantize(e.target.value as QuantizeGrid)}
                className="h-7 rounded-md bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 text-xs font-mono text-[var(--studio-text)]"
              >
                <option value="1/4">1/4 Beat</option>
                <option value="1/8">1/8 Beat</option>
                <option value="1/16">1/16 Step</option>
                <option value="1/32">1/32 Fine</option>
                <option value="off">Free</option>
              </select>

              <span className="hidden md:inline text-[11px] font-mono text-[var(--studio-text-muted)] px-2">
                Loop: B{project.loopStartBeat}–B{project.loopEndBeat}
              </span>
            </div>

            {selectedClip && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {selectedClip.type === 'audio' && (() => {
                  const selAsset = selectedClip.audioAssetId
                    ? audioAssets[selectedClip.audioAssetId]
                    : undefined;
                  const tempoInfo = selAsset?.tempoAnalysis;
                  const offsetMs = Math.round((selectedClip.audioStartOffsetSec ?? 0) * 1000);
                  const maxOffsetSec = Math.max(0, (selAsset?.durationSec ?? 600) - 0.05);
                  const nudgeMs = (deltaMs: number) => {
                    const nextSec = Math.max(
                      0,
                      Math.min(maxOffsetSec, (selectedClip.audioStartOffsetSec ?? 0) + deltaMs / 1000)
                    );
                    onUpdateClip(selectedClip.id, {
                      audioStartOffsetSec: Number(nextSec.toFixed(4)),
                    });
                  };
                  return (
                    <div ref={clipMenuRef} className="relative">
                      <button
                        type="button"
                        data-testid="clip-tempo-menu-btn"
                        aria-expanded={clipMenuOpen}
                        aria-label={lang === 'ar' ? 'خصائص تيمبو المقطع' : 'Clip tempo & alignment'}
                        onClick={() => setClipMenuOpen((v) => !v)}
                        className={`h-7 px-2 rounded-md border text-xs font-semibold flex items-center gap-1 whitespace-nowrap ${
                          clipMenuOpen
                            ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)] text-[var(--studio-text-strong)]'
                            : 'bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border-[var(--studio-border)] text-[var(--studio-text)]'
                        }`}
                      >
                        <Activity className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                        <span>{lang === 'ar' ? 'التيمبو والمحاذاة' : 'Tempo / Beat'}</span>
                        <ChevronDown className="w-3 h-3 opacity-75" />
                      </button>

                      {clipMenuOpen && (
                        <div
                          role="dialog"
                          dir={lang === 'ar' ? 'rtl' : 'ltr'}
                          aria-label={lang === 'ar' ? 'خصائص المقطع الصوتي' : 'Audio clip tempo properties'}
                          data-testid="clip-tempo-menu"
                          className="absolute top-8 start-0 sm:start-auto sm:end-0 z-50 w-[min(calc(100vw-24px),18rem)] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-2xl p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[var(--studio-text-strong)] truncate">
                              {selectedClip.name}
                            </span>
                            {tempoInfo && tempoInfo.bpm !== null && !tempoInfo.uncertain && tempoInfo.confidence !== 'low' && (
                              <span
                                data-testid="clip-menu-tempo-status"
                                dir="ltr"
                                className="font-mono text-[11px] font-bold text-[var(--studio-teal-text)] shrink-0"
                              >
                                {tempoInfo.bpm} BPM
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 gap-1.5">
                            <button
                              type="button"
                              data-testid="clip-menu-detect-tempo"
                              onClick={() => {
                                setClipMenuOpen(false);
                                void onDetectClipTempo?.(selectedClip);
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[var(--studio-teal-tint)] hover:brightness-110 border border-[var(--studio-teal-border)] text-xs font-semibold text-[var(--studio-teal-text)] flex items-center justify-center gap-1.5"
                            >
                              <Activity className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'كشف التيمبو' : 'Detect tempo'}</span>
                            </button>

                            <button
                              type="button"
                              data-testid="clip-menu-align-beat1"
                              onClick={() => {
                                onAlignClipFirstBeat?.(selectedClip);
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center justify-center gap-1.5"
                            >
                              <span>
                                {lang === 'ar'
                                  ? 'محاذاة الضربة الأولى إلى البار 1'
                                  : 'Align first beat to bar 1'}
                              </span>
                            </button>
                          </div>

                          <div className="pt-1.5 border-t border-[var(--studio-border)] space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[var(--studio-text-secondary)]">
                                {lang === 'ar' ? 'إزاحة بداية الصوت' : 'Start offset'}
                              </span>
                              <span
                                data-testid="clip-offset-ms-readout"
                                dir="ltr"
                                className="font-mono font-semibold text-[var(--studio-text-strong)] tabular-nums"
                              >
                                {offsetMs} ms
                              </span>
                            </div>
                            <div dir="ltr" className="grid grid-cols-5 gap-1">
                              {[
                                { label: '-10ms', delta: -10 },
                                { label: '-1ms', delta: -1 },
                                { label: '+1ms', delta: 1 },
                                { label: '+10ms', delta: 10 },
                              ].map((btn) => (
                                <button
                                  key={btn.label}
                                  type="button"
                                  data-testid={`clip-offset-nudge-${btn.delta}`}
                                  onClick={() => nudgeMs(btn.delta)}
                                  className="h-7 rounded bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[10px] font-mono font-semibold text-[var(--studio-text)]"
                                >
                                  {btn.label}
                                </button>
                              ))}
                              <button
                                type="button"
                                data-testid="clip-offset-reset-btn"
                                onClick={() => onUpdateClip(selectedClip.id, { audioStartOffsetSec: 0 })}
                                className="h-7 rounded bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[10px] font-mono text-[var(--studio-text-muted)]"
                              >
                                0ms
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {(selectedClip.type === 'midi' || selectedClip.type === 'pattern' || selectedClip.type === 'audio') && (
                  <button
                    type="button"
                    onClick={() => openClipEditor(selectedClip)}
                    className="h-7 px-2 rounded-md bg-[var(--studio-teal-tint)] hover:opacity-90 border border-[var(--studio-teal-border)] text-xs font-semibold text-[var(--studio-teal-text)] flex items-center gap-1 whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Clip</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(selectedClip.id, {
                      startBeat: Math.max(0, selectedClip.startBeat - 1),
                    })
                  }
                  aria-label="Nudge clip left"
                  className="h-7 px-2 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-mono text-[var(--studio-text)]"
                >
                  -1B
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(selectedClip.id, {
                      startBeat: selectedClip.startBeat + 1,
                    })
                  }
                  aria-label="Nudge clip right"
                  className="h-7 px-2 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-mono text-[var(--studio-text)]"
                >
                  +1B
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSplitClip(
                      selectedClip.id,
                      isPlaying ? audioEngine.getPlayheadBeat() : currentBeat
                    )
                  }
                  aria-label="Split clip at playhead"
                  className="h-7 px-2 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text)] flex items-center gap-1"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Split</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCopiedClip(selectedClip)}
                  aria-label="Copy clip"
                  className="h-7 px-2 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text)]"
                >
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateClip(selectedClip.id)}
                  aria-label="Duplicate clip"
                  className="h-7 px-2 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text)] flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">{t.duplicate}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteClip(selectedClip.id)}
                  aria-label="Delete selected clip"
                  className="h-7 px-2 rounded-md bg-[var(--studio-rec)]/15 hover:bg-[var(--studio-rec)]/25 text-xs text-[var(--studio-rec-text)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                {copiedClip && (
                  <button
                    type="button"
                    onClick={() => {
                      const liveBeat = isPlaying ? audioEngine.getPlayheadBeat() : currentBeat;
                      onPasteClip(
                        copiedClip,
                        project.selectedTrackId || copiedClip.trackId,
                        snapBeat(liveBeat)
                      );
                    }}
                    className="h-7 px-2 rounded-md bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)] text-xs font-medium"
                  >
                    Paste
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {importError && (
          <div
            role="alert"
            data-testid="playlist-import-error"
            className="rounded-lg border border-[var(--studio-rec)]/45 bg-[var(--studio-rec)]/12 px-2.5 py-1 text-xs text-[var(--studio-rec-text)] flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{importError}</span>
            </span>
            <button
              type="button"
              aria-label="Dismiss import error"
              onClick={() => setImportError('')}
              className="shrink-0 hover:text-[var(--studio-text-strong)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div
        ref={scrollContainerRef}
        {...pinchHandlers}
        className="flex-1 min-h-0 overflow-auto overscroll-contain studio-scroll relative"
        data-testid="playlist-scroll-container"
      >
        <div className="min-w-full flex flex-col" style={{ width: `${timelineWidthPx + trackHeaderWidthPx}px` }}>
          <div className="flex sticky top-0 z-30 bg-[var(--studio-surface)] border-b border-[var(--studio-border)]">
            <div
              className={`${trackHeaderClass} shrink-0 px-2.5 py-1.5 text-xs font-semibold text-[var(--studio-text-muted)] border-r border-[var(--studio-border)] sticky left-0 bg-[var(--studio-surface)] z-40`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="whitespace-nowrap">Tracks ({project.tracks.length})</span>
                <label className="relative w-6 h-6 rounded-md studio-btn-primary flex items-center justify-center shrink-0 cursor-pointer">
                  <Plus className="w-3.5 h-3.5" />
                  <select
                    data-testid="playlist-add-track-select"
                    aria-label={lang === 'ar' ? 'إضافة تراك' : 'Add track'}
                    value=""
                    onChange={(e) => {
                      if (e.target.value) onAddTrack(e.target.value as TrackType);
                    }}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  >
                    <option value="" disabled>{lang === 'ar' ? 'إضافة تراك' : 'Add track'}</option>
                    <option value="drum">{lang === 'ar' ? 'درامز' : 'Drums'}</option>
                    <option value="midi">{lang === 'ar' ? 'سينث' : 'Synth'}</option>
                    <option value="audio">{lang === 'ar' ? 'صوت' : 'Audio'}</option>
                  </select>
                </label>
              </div>
            </div>
            <div
              className={`relative ${viewport.isCompactLandscape ? 'h-6' : 'h-8'} cursor-pointer select-none`}
              style={{ width: `${timelineWidthPx}px` }}
              onClick={handleRulerClick}
            >
              <div
                className={`absolute top-0 bottom-0 border-x-2 ${
                  project.loopEnabled
                    ? 'bg-[var(--studio-secondary-tint)] border-[var(--studio-blue)]'
                    : 'bg-[var(--studio-pill-bg)] border-[var(--studio-border)]'
                }`}
                style={{
                  left: `${project.loopStartBeat * pxPerBeat}px`,
                  width: `${Math.max(pxPerBeat, (project.loopEndBeat - project.loopStartBeat) * pxPerBeat)}px`,
                }}
              >
                <div
                  role="slider"
                  aria-label="Loop start beat"
                  aria-valuenow={project.loopStartBeat}
                  onPointerDown={(e) => startLoopDrag(e, 'start')}
                  onPointerMove={moveLoopDrag}
                  onPointerUp={endLoopDrag}
                  onPointerCancel={endLoopDrag}
                  onClick={(e) => e.stopPropagation()}
                  title="Drag Loop Start"
                  className="absolute -left-2 top-0 bottom-0 w-4 cursor-ew-resize touch-none flex items-end justify-center pb-0.5"
                >
                  <span className="w-2.5 h-3 rounded-xs bg-[var(--studio-blue)] text-[8px] font-bold text-[var(--studio-accent-contrast)] flex items-center justify-center">
                    [
                  </span>
                </div>
                <div
                  role="slider"
                  aria-label="Loop end beat"
                  aria-valuenow={project.loopEndBeat}
                  onPointerDown={(e) => startLoopDrag(e, 'end')}
                  onPointerMove={moveLoopDrag}
                  onPointerUp={endLoopDrag}
                  onPointerCancel={endLoopDrag}
                  onClick={(e) => e.stopPropagation()}
                  title="Drag Loop End"
                  className="absolute -right-2 top-0 bottom-0 w-4 cursor-ew-resize touch-none flex items-end justify-center pb-0.5"
                >
                  <span className="w-2.5 h-3 rounded-xs bg-[var(--studio-blue)] text-[8px] font-bold text-[var(--studio-accent-contrast)] flex items-center justify-center">
                    ]
                  </span>
                </div>
              </div>

              {Array.from({ length: totalBeats }, (_, beat) => {
                const isBar = beat % (project.timeSignature[0] || 4) === 0;
                return (
                  <div
                    key={beat}
                    className={`absolute top-0 bottom-0 border-l pointer-events-none ${
                      isBar ? 'border-[var(--studio-text-muted)]/55' : 'border-[var(--studio-border)]/50'
                    }`}
                    style={{ left: `${beat * pxPerBeat}px` }}
                  >
                    {isBar && (
                      <span className="ml-1 text-[10px] font-mono text-[var(--studio-text-secondary)] tabular-nums">
                        {Math.floor(beat / (project.timeSignature[0] || 4)) + 1}
                      </span>
                    )}
                  </div>
                );
              })}
              <PlaylistPlayheadLine
                isPlaying={isPlaying}
                fallbackBeat={currentBeat}
                pxPerBeat={pxPerBeat}
                showTriangle
              />
            </div>
          </div>

          {project.tracks.length === 0 && (
            <div
              data-testid="playlist-empty-timeline"
              className="flex flex-1 min-h-[240px]"
            >
              <div
                className={`${trackHeaderClass} shrink-0 border-r border-[var(--studio-border)] sticky left-0 bg-[var(--studio-surface)]/40 z-10`}
              />
              <div className="relative flex-1" style={{ width: `${timelineWidthPx}px` }}>
                {Array.from({ length: totalBeats }, (_, beat) => {
                  const isBar = beat % (project.timeSignature[0] || 4) === 0;
                  return (
                    <div
                      key={beat}
                      className={`absolute top-0 bottom-0 border-l pointer-events-none ${
                        isBar ? 'border-[var(--studio-border)]/70' : 'border-[var(--studio-border)]/30'
                      }`}
                      style={{ left: `${beat * pxPerBeat}px` }}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {project.tracks.map((track) => {
            const isSelected = project.selectedTrackId === track.id;
            const trackClips = project.clips.filter((c) => c.trackId === track.id);
            const showTrackMenu = trackMenuAnchor?.trackId === track.id;
            const TypeIcon = getTrackTypeIcon(track.type);

            return (
              <div
                key={track.id}
                ref={(el) => {
                  trackRowRefs.current[track.id] = el;
                }}
                className={`flex border-b border-[var(--studio-border)] ${
                  viewport.isCompactLandscape ? 'min-h-[68px]' : 'min-h-[92px]'
                } flex-1 ${
                  isSelected ? 'bg-[var(--studio-elevated)]/65' : 'bg-[var(--studio-bg)]'
                }`}
              >
                <div
                  onClick={() => onSelectTrack(track.id)}
                  style={{
                    borderLeft: `4px solid ${track.color}`,
                    borderRadius: 14,
                    background: `linear-gradient(135deg, ${track.color}30 0%, ${track.color}0a 70%), var(--studio-surface)`,
                    boxShadow: `inset 0 0 0 1px ${track.color}55, inset 0 0 16px ${track.color}26, 0 0 8px ${track.color}40`,
                  }}
                  className={`${trackHeaderClass} shrink-0 p-2 border-r border-[var(--studio-border)] sticky left-0 z-20 flex flex-col justify-between cursor-pointer ${
                    isSelected ? 'bg-[var(--studio-elevated)]' : 'bg-[var(--studio-surface)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 relative">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span
                        aria-hidden="true"
                        className="w-6 h-6 rounded-lg shrink-0 flex items-center justify-center border border-white/15"
                        style={{
                          boxShadow: `0 0 9px ${track.color}80`,
                          backgroundColor: `${track.color}30`,
                          color: track.color,
                        }}
                      >
                        <TypeIcon className="w-3 h-3" />
                      </span>
                      {renamingTrackId === track.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={renameDraft}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => {
                            if (renameDraft.trim()) {
                              onUpdateTrack(track.id, { name: renameDraft.trim() });
                            }
                            setRenamingTrackId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              if (renameDraft.trim()) {
                                onUpdateTrack(track.id, { name: renameDraft.trim() });
                              }
                              setRenamingTrackId(null);
                            } else if (e.key === 'Escape') {
                              setRenamingTrackId(null);
                            }
                          }}
                          className="w-full h-5 px-1 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-accent-ring)] text-xs font-semibold text-[var(--studio-text-strong)] focus:outline-none"
                        />
                      ) : (
                        <span className="text-xs leading-tight font-semibold text-[var(--studio-text-strong)] line-clamp-2 break-words min-w-0">
                          {track.name}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-label={`Track options for ${track.name}`}
                      aria-expanded={showTrackMenu}
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        setTrackMenuNameDraft(track.name);
                        setTrackMenuAnchor((cur) =>
                          cur?.trackId === track.id
                            ? null
                            : {
                                trackId: track.id,
                                top: rect.top,
                                left: rect.left,
                                right: rect.right,
                                bottom: rect.bottom,
                              }
                        );
                      }}
                      className="w-6 h-6 rounded hover:bg-[var(--studio-hover)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] flex items-center justify-center shrink-0"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-1 mt-1.5 min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateTrack(track.id, { mute: !track.mute });
                        }}
                        aria-label={`Mute ${track.name}`}
                        className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center border shrink-0 ${
                          track.mute
                            ? 'bg-[var(--studio-meter-warn)] border-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)]'
                            : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        {track.mute ? <VolumeX className="w-3.5 h-3.5" /> : 'M'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateTrack(track.id, { solo: !track.solo });
                        }}
                        aria-label={`Solo ${track.name}`}
                        className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center border shrink-0 ${
                          track.solo
                            ? 'bg-[var(--studio-secondary)] border-[var(--studio-secondary)] text-[var(--studio-accent-contrast)]'
                            : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        S
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateTrack(track.id, { armed: !track.armed });
                        }}
                        aria-label={`Arm ${track.name}`}
                        aria-pressed={track.armed}
                        className={`w-6 h-6 rounded text-[11px] font-bold flex items-center justify-center border shrink-0 ${
                          track.armed
                            ? 'bg-[var(--studio-rec)] border-[var(--studio-rec)] text-[var(--studio-accent-contrast)]'
                            : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        R
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const liveBeat = isPlaying ? audioEngine.getPlayheadBeat() : currentBeat;
                        onAddClip(track.id, snapBeat(liveBeat));
                      }}
                      aria-label={`Add clip to ${track.name}`}
                      className="h-6 px-1.5 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] hover:bg-[var(--studio-accent)] hover:text-[var(--studio-accent-contrast)] text-[10px] text-[var(--studio-text)] flex items-center gap-0.5 shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      <span className="hidden sm:inline">Clip</span>
                    </button>
                  </div>
                </div>

                <div
                  className="relative flex-1"
                  style={{ width: `${timelineWidthPx}px` }}
                  onDoubleClick={(e) => handleLaneDoubleClick(track.id, e)}
                >
                  {Array.from({ length: totalBeats }, (_, beat) => {
                    const isBar = beat % (project.timeSignature[0] || 4) === 0;
                    return (
                      <div
                        key={beat}
                        className={`absolute top-0 bottom-0 border-l pointer-events-none ${
                          isBar ? 'border-[var(--studio-border)]' : 'border-[var(--studio-border)]/40'
                        }`}
                        style={{ left: `${beat * pxPerBeat}px` }}
                      />
                    );
                  })}

                  <PlaylistPlayheadLine
                    isPlaying={isPlaying}
                    fallbackBeat={currentBeat}
                    pxPerBeat={pxPerBeat}
                  />

                  {trackClips.map((clip) => {
                    const clipSelected =
                      project.selectedClipId === clip.id || selectedClipIds.has(clip.id);
                    const sortedAuto =
                      clip.type === 'automation'
                        ? [...(clip.automationPoints ?? [])].sort((a, b) => a.beat - b.beat)
                        : [];
                    const autoPointsAttr =
                      sortedAuto.length > 0
                        ? sortedAuto
                            .map(
                              (pt) =>
                                `${(pt.beat / Math.max(0.5, clip.durationBeats)) * 100},${
                                  36 - pt.value * 32
                                }`
                            )
                            .join(' ')
                        : '0,32 25,18 55,24 80,8 100,14';

                    return (
                      <div
                        key={clip.id}
                        onClick={() => {
                          onSelectTrack(track.id);
                          onSelectClip(clip.id);
                          if (multiSelectMode) {
                            setSelectedClipIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(clip.id)) next.delete(clip.id);
                              else next.add(clip.id);
                              return next;
                            });
                          }
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (clip.type !== 'automation') openClipEditor(clip);
                        }}
                        onPointerDown={(e) => {
                          const target = e.target as HTMLElement;
                          if (target.closest('button')) return;
                          if (clip.type === 'automation' && target.closest('svg')) return;
                          startClipDrag(e, clip, 'move');
                        }}
                        className={`absolute top-1 bottom-1 rounded-xl overflow-hidden cursor-grab active:cursor-grabbing border transition-colors touch-none ${
                          clipSelected
                            ? 'border-[var(--studio-text-strong)] ring-1 ring-[var(--studio-violet)] z-10'
                            : 'border-white/15 hover:border-white/35'
                        }`}
                        style={{
                          left: `${clip.startBeat * pxPerBeat}px`,
                          width: `${Math.max(44, clip.durationBeats * pxPerBeat)}px`,
                          background: `linear-gradient(180deg, ${clip.color}73 0%, ${clip.color}33 100%), #0b0818`,
                          borderColor: clipSelected ? undefined : clip.color,
                          boxShadow: `0 0 10px ${clip.color}80, inset 0 1px 0 rgba(255,255,255,0.22), inset 0 0 14px ${clip.color}40`,
                        }}
                      >
                        {(() => {
                          const headerAsset =
                            clip.type === 'audio' && clip.audioAssetId
                              ? audioAssets[clip.audioAssetId]
                              : undefined;
                          const headerTempo = headerAsset?.tempoAnalysis;
                          const showBpmBadge = Boolean(
                            headerTempo &&
                              headerTempo.bpm !== null &&
                              !headerTempo.uncertain &&
                              headerTempo.confidence !== 'low'
                          );
                          return (
                            <div
                              className="h-4 px-2 flex items-center justify-between gap-1 text-[10px] font-bold text-white truncate"
                              style={{ background: `linear-gradient(180deg, ${clip.color} 0%, ${clip.color}b8 100%)` }}
                            >
                              <span className="flex items-center gap-1 min-w-0">
                                <span className="truncate">{clip.name}</span>
                                {showBpmBadge && headerTempo?.bpm && (
                                  <span
                                    data-testid="clip-tempo-badge"
                                    className="px-1 rounded bg-black/35 text-[9px] font-mono leading-tight shrink-0"
                                  >
                                    {headerTempo.bpm} BPM
                                  </span>
                                )}
                              </span>
                              <button
                                type="button"
                                data-testid="clip-actions-btn"
                                aria-label={`Clip options for ${clip.name}`}
                                onPointerDown={(e) => e.stopPropagation()}
                                onDoubleClick={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const r = e.currentTarget.getBoundingClientRect();
                                  onSelectTrack(track.id);
                                  onSelectClip(clip.id);
                                  setClipActions({
                                    clipId: clip.id,
                                    top: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 128)),
                                    left: Math.max(8, Math.min(r.right - 150, window.innerWidth - 158)),
                                  });
                                }}
                                className="relative w-6 h-4 shrink-0 flex items-center justify-center cursor-pointer after:absolute after:-inset-1.5"
                              >
                                <MoreHorizontal className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })()}

                        <div className="h-[calc(100%-16px)] w-full px-0.5 py-0.5 flex items-center">
                          {clip.type === 'audio' && (() => {
                            const asset = clip.audioAssetId
                              ? audioAssets[clip.audioAssetId]
                              : undefined;
                            const hasSamples = Boolean(
                              asset && asset.channels.length > 0 && asset.channels[0].length > 0
                            );
                            if (asset?.status === 'loading') {
                              return (
                                <div
                                  data-testid="clip-audio-loading"
                                  className="w-full h-full px-2 flex items-center justify-center text-[10px] font-medium text-[var(--studio-text-muted)] truncate"
                                >
                                  {lang === 'ar' ? 'جاري تحميل الصوت...' : 'Loading audio...'}
                                </div>
                              );
                            }
                            if (!asset || !hasSamples || asset.status === 'missing' || asset.status === 'error') {
                              return (
                                <div
                                  data-testid="clip-missing-audio"
                                  className="w-full h-full px-1.5 flex items-center justify-between gap-1.5 min-w-0 bg-[var(--studio-rec-bg)]/50 rounded"
                                >
                                  <span className="flex items-center gap-1 text-[10px] font-semibold text-[var(--studio-rec-text)] truncate min-w-0">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    <span className="truncate">
                                      {lang === 'ar' ? 'الصوت مفقود' : 'Missing audio'}
                                    </span>
                                  </span>
                                  {onRelinkAudioClip && (
                                    <button
                                      type="button"
                                      data-testid="clip-relink-btn"
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        relinkClipIdRef.current = clip.id;
                                        relinkInputRef.current?.click();
                                      }}
                                      className="h-6 px-2 rounded bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[10px] font-semibold text-[var(--studio-text-strong)] whitespace-nowrap shrink-0"
                                    >
                                      {lang === 'ar' ? 'إعادة ربط الملف' : 'Relink file'}
                                    </button>
                                  )}
                                </div>
                              );
                            }
                            return (
                              <AudioWaveformCanvas
                                asset={asset}
                                audioStartOffsetSec={clip.audioStartOffsetSec ?? 0}
                                clipDurationSec={((clip.durationBeats * 60) / Math.max(20, project.bpm)) * (clip.speed ?? 1)}
                                color={clip.color || track.color}
                              />
                            );
                          })()}

                          {clip.type === 'midi' && clip.notes && (
                            <svg
                              viewBox={`0 0 ${Math.max(1, clip.durationBeats * 16)} 48`}
                              preserveAspectRatio="none"
                              className="w-full h-full"
                              style={{ filter: `drop-shadow(0 0 3px ${clip.color})` }}
                            >
                              {clip.notes.map((n, _i, all) => {
                                const lo = Math.min(...all.map((x) => x.pitch));
                                const span = Math.max(12, Math.max(...all.map((x) => x.pitch)) - lo);
                                return (
                                <rect
                                  key={n.id}
                                  x={n.startBeat * 16}
                                  y={40 - ((n.pitch - lo) / span) * 36}
                                  width={Math.max(3, n.durationBeats * 16)}
                                  height={4.2}
                                  rx={1.5}
                                  fill={clip.color || 'var(--studio-violet)'}
                                  opacity={0.96}
                                />
                                );
                              })}
                            </svg>
                          )}

                          {clip.type === 'pattern' && (() => {
                            const pat = project.patterns.find((p) => p.id === clip.patternId);
                            const lanes = pat?.lanes.filter((l) =>
                              l.steps.slice(0, pat.stepsCount).some((c) => c.active)
                            ) ?? [];
                            if (!pat || lanes.length === 0) {
                              return (
                                <span className="w-full text-center text-[10px] text-[var(--studio-text-muted)] truncate">
                                  {lang === 'ar' ? 'باترن فاضي' : 'Empty pattern'}
                                </span>
                              );
                            }
                            const total = Math.max(1, Math.floor(clip.durationBeats * 4));
                            return (
                              <svg
                                data-testid="clip-pattern-preview"
                                viewBox={`0 0 ${total} ${lanes.length}`}
                                preserveAspectRatio="none"
                                className="w-full h-full"
                                style={{ filter: `drop-shadow(0 0 3px ${clip.color})` }}
                              >
                                {lanes.map((lane, row) =>
                                  Array.from({ length: total }, (_, step) =>
                                    lane.steps[step % pat.stepsCount]?.active ? (
                                      <rect
                                        key={`${lane.id}-${step}`}
                                        x={step + 0.1}
                                        y={row + 0.12}
                                        width={0.8}
                                        height={0.76}
                                        rx={0.16}
                                        fill={clip.color}
                                      />
                                    ) : null
                                  )
                                )}
                              </svg>
                            );
                          })()}

                          {clip.type === 'automation' && (
                            <span className="absolute top-0.5 left-1 z-10 pointer-events-none text-[9px] font-semibold text-[var(--studio-text-strong)]">
                              {clip.automationTarget === 'pan' ? 'Pan' : 'Volume'} → {automationTargetTrack(clip, project.tracks)?.name ?? '—'}
                            </span>
                          )}

                          {clip.type === 'automation' && (
                            <svg
                              viewBox="0 0 100 40"
                              preserveAspectRatio="none"
                              onPointerDown={(e) => handleAutomationPointer(e, clip)}
                              onPointerMove={(e) => {
                                if (e.buttons === 1) handleAutomationPointer(e, clip);
                              }}
                              className="w-full h-full cursor-crosshair touch-none"
                            >
                              <polyline
                                fill="none"
                                stroke="var(--studio-teal)"
                                strokeWidth="2.4"
                                points={autoPointsAttr}
                              />
                              {sortedAuto.map((pt) => (
                                <circle
                                  key={pt.id}
                                  cx={(pt.beat / Math.max(0.5, clip.durationBeats)) * 100}
                                  cy={36 - pt.value * 32}
                                  r="3"
                                  fill="var(--studio-playhead)"
                                  stroke="var(--studio-teal)"
                                  strokeWidth="1.2"
                                />
                              ))}
                            </svg>
                          )}
                        </div>

                        <div
                          onPointerDown={(e) => startClipDrag(e, clip, 'resize')}
                          title="Drag to resize clip length"
                          className="absolute top-0 right-0 bottom-0 w-3 cursor-ew-resize touch-none hover:bg-white/25"
                        />
                      </div>
                    );
                  })}

                  {isRecording &&
                    track.type === 'audio' &&
                    (track.armed || track.id === project.selectedTrackId) &&
                    recStartBeatRef.current !== null && (
                      <PlaylistLiveRecordingClip
                        trackName={track.name}
                        recStartBeat={recStartBeatRef.current}
                        isPlaying={isPlaying}
                        fallbackBeat={currentBeat}
                        pxPerBeat={pxPerBeat}
                        overridePeaks={recordingWavePeaks}
                      />
                    )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {viewport.width >= 1024 && !viewport.isCompactLandscape && showCompactMixer && (
        <section
          data-testid="playlist-compact-mixer"
          aria-label={lang === 'ar' ? 'شريط الميكسر السريع' : 'Compact Channel Mixer'}
          className="shrink-0 h-[168px] border-t border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-stretch overflow-hidden"
        >
          <div className="flex-1 min-w-0 flex items-stretch gap-1.5 p-2 overflow-x-auto studio-scroll">
            {project.tracks.map((track) => {
              const isSelected = project.selectedTrackId === track.id;
              const TypeIcon = getTrackTypeIcon(track.type);
              const fxEnabledCount = track.effects.filter((fx) => fx.enabled).length;
              const panDeg = track.pan * 135;

              return (
                <div
                  key={track.id}
                  onClick={() => onSelectTrack(track.id)}
                  className={`w-[88px] shrink-0 rounded-xl border p-1.5 flex flex-col justify-between cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[var(--studio-accent-ring)] bg-[var(--studio-elevated)] shadow-[var(--studio-glow)]'
                      : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)] hover:border-[var(--studio-text-muted)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <TypeIcon className="w-3 h-3 shrink-0" style={{ color: track.color }} />
                    <span className="text-[10px] font-semibold text-[var(--studio-text-strong)] truncate">
                      {track.name}
                    </span>
                  </div>

                  <div className="flex flex-col items-center gap-0.5">
                    <div
                      title={`Pan: ${Math.round(track.pan * 100)}`}
                      className="w-7 h-7 rounded-full border-2 flex items-center justify-center bg-[var(--studio-surface)] relative"
                      style={{ borderColor: track.color }}
                    >
                      <span
                        className="w-0.5 h-2.5 rounded-full origin-bottom"
                        style={{
                          backgroundColor: 'var(--studio-text-strong)',
                          transform: `rotate(${panDeg}deg) translateY(-2px)`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 h-14 px-1">
                    <div className="relative flex-1 h-full flex items-center justify-center">
                      <input
                        type="range"
                        aria-label={`${track.name} compact fader`}
                        min={0}
                        max={1.25}
                        step={0.02}
                        value={track.volume}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          onUpdateTrack(track.id, { volume: Number(e.target.value) })
                        }
                        className="studio-slider w-12 -rotate-90"
                      />
                    </div>
                    <CompactMixerTrackPeakBar
                      trackId={track.id}
                      isPlaying={isPlaying}
                      isRecording={isRecording}
                      overridePeak={trackPeaks?.[track.id]}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(track.id, { mute: !track.mute });
                      }}
                      className={`h-5 flex-1 rounded text-[9px] font-bold ${
                        track.mute
                          ? 'bg-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)]'
                          : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(track.id, { solo: !track.solo });
                      }}
                      className={`h-5 flex-1 rounded text-[9px] font-bold ${
                        track.solo
                          ? 'bg-[var(--studio-secondary)] text-[var(--studio-accent-contrast)]'
                          : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                      }`}
                    >
                      S
                    </button>
                    {onOpenFxDrawer && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenFxDrawer(track.id);
                        }}
                        className={`h-5 px-1.5 rounded text-[9px] font-mono font-bold ${
                          fxEnabledCount > 0
                            ? 'studio-nav-active'
                            : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                        }`}
                      >
                        {track.effects.length}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => onAddTrack('audio')}
              aria-label={lang === 'ar' ? 'إضافة مسار صوتي' : 'Add Audio Track'}
              className="w-12 shrink-0 rounded-xl border border-dashed border-[var(--studio-border)] bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] flex flex-col items-center justify-center gap-1"
            >
              <Plus className="w-4 h-4" />
              <span className="text-[10px] font-medium">Track</span>
            </button>
          </div>

          {(() => {
            const selTrack =
              project.tracks.find((tr) => tr.id === project.selectedTrackId) ?? project.tracks[0];
            if (!selTrack) return null;
            return (
              <div className="w-52 shrink-0 border-l border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2 flex flex-col justify-between gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[var(--studio-text-strong)] truncate flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-[var(--studio-violet-light)] shrink-0" />
                    <span className="truncate">FX · {selTrack.name}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCompactMixer(false)}
                    aria-label="Collapse compact mixer"
                    className="w-5 h-5 rounded hover:bg-[var(--studio-hover)] text-[var(--studio-text-muted)] flex items-center justify-center"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto studio-scroll space-y-1">
                  {selTrack.effects.length === 0 ? (
                    <div className="text-[10px] text-[var(--studio-text-muted)] py-3 text-center">
                      {lang === 'ar' ? 'لا توجد مؤثرات' : 'No inserts on channel'}
                    </div>
                  ) : (
                    selTrack.effects.map((fx) => (
                      <div
                        key={fx.id}
                        className="h-6 px-2 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] flex items-center justify-between gap-1.5 text-[10px]"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenPlugin?.('track', selTrack.id, fx.id)}
                          className={`truncate text-left flex-1 ${
                            fx.enabled
                              ? 'text-[var(--studio-text-strong)] font-medium'
                              : 'text-[var(--studio-text-muted)] line-through'
                          }`}
                        >
                          {fx.name}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTrack(selTrack.id, {
                              effects: selTrack.effects.map((e) =>
                                e.id === fx.id ? { ...e, enabled: !e.enabled } : e
                              ),
                            })
                          }
                          aria-label={`Toggle ${fx.name}`}
                          className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                            fx.enabled
                              ? 'bg-[var(--studio-play)]'
                              : 'bg-[var(--studio-border)]'
                          }`}
                        />
                      </div>
                    ))
                  )}
                </div>

                {onOpenFxDrawer && (
                  <button
                    type="button"
                    onClick={() => onOpenFxDrawer(selTrack.id)}
                    className="h-7 px-2.5 rounded-lg studio-btn-primary text-[11px] font-semibold flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{lang === 'ar' ? 'إدارة المؤثرات (FX)' : 'Open FX Rack'}</span>
                  </button>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {!viewport.isCompactLandscape && (
        <div className="shrink-0 px-3 py-1 border-t border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-2 text-[11px] text-[var(--studio-text-muted)]">
          <span className="truncate" dir="auto">
            {lang === 'ar'
              ? 'اسحب المقاطع أفقياً أو بين المسارات · ارسم نقاط الأتمتة مباشرة · قرّب بإصبعين للتكبير'
              : 'Drag clips horizontally or across tracks · Draw automation points directly · Pinch with 2 fingers to zoom'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <Volume2 className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
            <span className="font-mono tabular-nums">
              {project.sampleRate / 1000} kHz · {project.bitDepth}-bit
            </span>
          </div>
        </div>
      )}

      {soundClipId && (() => {
        const clip = project.clips.find((c) => c.id === soundClipId);
        if (!clip) return null;
        const ar = lang === 'ar';
        const pattern = project.patterns.find((p) => p.id === clip.patternId);
        const panText = (v: number) =>
          v === 0 ? (ar ? 'النص' : 'Center') : `${v < 0 ? (ar ? 'شمال' : 'L') : ar ? 'يمين' : 'R'} ${Math.round(Math.abs(v) * 100)}%`;
        const percent = (v: number) => `${Math.round(v * 100)}%`;
        const panControl = (value: number, commit: (v: number) => void) => (
          <div className="space-y-2">
            <ClipSlider label={ar ? 'السماعة' : 'Pan'} value={value} min={-1} max={1} step={0.05} format={panText} onCommit={commit} />
            <div dir="ltr" className="grid grid-cols-3 gap-2">
              {[
                { v: -1, text: ar ? 'شمال' : 'Left' },
                { v: 0, text: ar ? 'النص' : 'Center' },
                { v: 1, text: ar ? 'يمين' : 'Right' },
              ].map((b) => (
                <button
                  key={b.v}
                  type="button"
                  aria-pressed={value === b.v}
                  onClick={() => commit(b.v)}
                  className={`h-10 rounded-xl border text-xs font-bold transition-all active:scale-[0.97] ${
                    value === b.v
                      ? 'studio-btn-primary border-transparent shadow-lg shadow-orange-500/25'
                      : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text)] hover:bg-[var(--studio-hover)]'
                  }`}
                >
                  {b.text}
                </button>
              ))}
            </div>
          </div>
        );

        const muteAllLanes = () => {
          if (!pattern) return;
          onUpdatePattern({
            ...pattern,
            lanes: pattern.lanes.map((l) => ({ ...l, mute: true })),
          });
        };
        const unmuteAllLanes = () => {
          if (!pattern) return;
          onUpdatePattern({
            ...pattern,
            lanes: pattern.lanes.map((l) => ({ ...l, mute: false })),
          });
        };
        const centerAllPans = () => {
          if (!pattern) return;
          onUpdatePattern({
            ...pattern,
            lanes: pattern.lanes.map((l) => ({ ...l, pan: 0 })),
          });
        };
        const resetVolumes = () => {
          if (!pattern) return;
          onUpdatePattern({
            ...pattern,
            lanes: pattern.lanes.map((l) => ({ ...l, volume: 1 })),
          });
        };

        return createPortal(
          <div
            className="fixed inset-0 z-[200] flex flex-col bg-[var(--studio-bg)]"
            data-testid="clip-sound-panel"
            role="dialog"
            aria-label={`Sound settings for ${clip.name}`}
          >
            {/* Full-screen header */}
            <div
              className="shrink-0 flex items-center gap-3 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3 border-b border-[var(--studio-border)]"
              style={{
                background: `linear-gradient(135deg, ${clip.color}22 0%, transparent 60%)`,
              }}
            >
              <button
                type="button"
                aria-label={ar ? 'رجوع' : 'Back'}
                onClick={() => setSoundClipId(null)}
                className="w-10 h-10 rounded-full flex items-center justify-center bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-[var(--studio-text)] active:scale-95"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] uppercase tracking-wider text-[var(--studio-text-muted)] font-semibold">
                  {ar ? 'صوت كل آلة' : 'Per-instrument sounds'}
                </div>
                <div className="text-base font-bold text-[var(--studio-text-strong)] truncate">{clip.name}</div>
              </div>
              {clip.type === 'pattern' && pattern && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={unmuteAllLanes}
                    className="h-9 px-3 rounded-xl text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 active:scale-95"
                  >
                    {ar ? 'تشغيل الكل' : 'Unmute all'}
                  </button>
                  <button
                    type="button"
                    onClick={muteAllLanes}
                    className="h-9 px-3 rounded-xl text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 active:scale-95"
                  >
                    {ar ? 'كتم الكل' : 'Mute all'}
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable body — full width & height */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 space-y-4 pb-[max(24px,env(safe-area-inset-bottom))]">
              {clip.type === 'audio' && (
                <div className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-4 space-y-4 shadow-xl">
                  {panControl(clip.pan ?? 0, (v) => onUpdateClip(clip.id, { pan: v }))}
                  <ClipSlider label={ar ? 'الصوت' : 'Volume'} value={clip.gain ?? 1} min={0} max={2} step={0.05} format={percent} onCommit={(v) => onUpdateClip(clip.id, { gain: v })} />
                  <ClipSlider label={ar ? 'السرعة والطبقة' : 'Speed & pitch'} value={clip.speed ?? 1} min={0.5} max={2} step={0.05} format={(v) => `${v.toFixed(2)}x`} onCommit={(v) => onUpdateClip(clip.id, { speed: v })} />
                  <div className="grid grid-cols-2 gap-3">
                    <ClipSlider label={ar ? 'دخول تدريجي' : 'Fade in'} value={clip.fadeInSec ?? 0} min={0} max={5} step={0.05} format={(v) => `${v.toFixed(2)} s`} onCommit={(v) => onUpdateClip(clip.id, { fadeInSec: v })} />
                    <ClipSlider label={ar ? 'خروج تدريجي' : 'Fade out'} value={clip.fadeOutSec ?? 0} min={0} max={5} step={0.05} format={(v) => `${v.toFixed(2)} s`} onCommit={(v) => onUpdateClip(clip.id, { fadeOutSec: v })} />
                  </div>
                </div>
              )}

              {clip.type === 'pattern' && pattern && (
                <>
                  {/* Quick actions bar */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={centerAllPans}
                      className="h-9 px-3 rounded-xl text-[11px] font-semibold bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-[var(--studio-text)] active:scale-95"
                    >
                      {ar ? 'توسيط كل السماعات' : 'Center all pans'}
                    </button>
                    <button
                      type="button"
                      onClick={resetVolumes}
                      className="h-9 px-3 rounded-xl text-[11px] font-semibold bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-[var(--studio-text)] active:scale-95"
                    >
                      {ar ? 'تصفير الصوت' : 'Reset volumes'}
                    </button>
                  </div>

                  <div className="space-y-3">
                    {pattern.lanes.map((lane, idx) => {
                      const patch = (change: Partial<DrumLane>) =>
                        onUpdatePattern({
                          ...pattern,
                          lanes: pattern.lanes.map((l) => (l.id === lane.id ? { ...l, ...change } : l)),
                        });
                      const isMuted = !!lane.mute;
                      return (
                        <div
                          key={lane.id}
                          className={`rounded-2xl border p-4 space-y-3 transition-all ${
                            isMuted
                              ? 'border-rose-500/30 bg-rose-500/5 opacity-75'
                              : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] shadow-lg'
                          }`}
                          style={!isMuted ? { boxShadow: `0 4px 20px ${clip.color}18` } : undefined}
                        >
                          {/* Lane header */}
                          <div className="flex items-center gap-3">
                            <div
                              className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-black shrink-0"
                              style={{
                                background: `${clip.color}22`,
                                color: clip.color,
                                border: `1px solid ${clip.color}44`,
                              }}
                            >
                              {idx + 1}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-bold text-[var(--studio-text-strong)] truncate">{lane.name}</div>
                              <div className="text-[10px] text-[var(--studio-text-muted)]">
                                {lane.sampleType}
                              </div>
                            </div>
                            <button
                              type="button"
                              aria-pressed={isMuted}
                              onClick={() => patch({ mute: !lane.mute })}
                              className={`h-9 px-3 rounded-xl text-[11px] font-bold border transition-all active:scale-95 ${
                                isMuted
                                  ? 'bg-rose-500 text-white border-rose-400 shadow-md shadow-rose-500/30'
                                  : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text)]'
                              }`}
                            >
                              {isMuted ? (ar ? 'مكتوم' : 'Muted') : ar ? 'كتم' : 'Mute'}
                            </button>
                          </div>

                          {/* Sound picker */}
                          <select
                            aria-label={ar ? `صوت ${lane.name}` : `${lane.name} sound`}
                            value=""
                            onChange={(e) => {
                              const next = soundChoices(lane.sampleType)[Number(e.target.value)];
                              if (next) patch({ voice: cloneLaneVoiceSpec(next.voice), name: next.name, customAudioId: undefined });
                            }}
                            className="w-full h-11 rounded-xl bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-3 text-sm text-[var(--studio-text-strong)] appearance-none"
                          >
                            <option value="" disabled>
                              {ar ? 'غيّر الصوت...' : 'Change sound...'}
                            </option>
                            {soundChoices(lane.sampleType).map((c, i) => (
                              <option key={`${c.kit}-${c.name}-${i}`} value={i}>
                                {c.name} · {c.kit}
                              </option>
                            ))}
                          </select>

                          {/* Pan + Volume */}
                          {panControl(lane.pan, (v) => patch({ pan: v }))}
                          <ClipSlider
                            label={ar ? 'الصوت' : 'Volume'}
                            value={lane.volume}
                            min={0}
                            max={1.5}
                            step={0.05}
                            format={percent}
                            onCommit={(v) => patch({ volume: v })}
                          />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        );
      })()}

      {clipActions && (() => {
        const clip = project.clips.find((c) => c.id === clipActions.clipId);
        if (!clip) return null;
        const items = [
          ...(clip.type !== 'automation'
            ? [{ label: lang === 'ar' ? 'تعديل' : 'Edit', run: () => openClipEditor(clip) }]
            : []),
          ...(clip.type === 'pattern'
            ? [{ label: lang === 'ar' ? 'صوت كل آلة' : 'Drum sounds L/R', run: () => setSoundClipId(clip.id) }]
            : []),
          { label: t.duplicate, run: () => onDuplicateClip(clip.id) },
          { label: lang === 'ar' ? 'حذف' : 'Delete', run: () => onDeleteClip(clip.id) },
        ];
        return createPortal(
          <div className="fixed inset-0 z-[200]" onClick={() => setClipActions(null)}>
            <div
              role="menu"
              data-testid="clip-actions-menu"
              className="absolute w-[150px] p-1 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] shadow-xl flex flex-col"
              style={{ top: clipActions.top, left: clipActions.left }}
            >
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setClipActions(null);
                    item.run();
                  }}
                  className="h-9 px-3 rounded-md text-start text-xs font-medium text-[var(--studio-text)] hover:bg-[var(--studio-hover)]"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>,
          document.body
        );
      })()}

      {trackMenuAnchor &&
        typeof document !== 'undefined' &&
        (() => {
          const menuTrack = project.tracks.find((tr) => tr.id === trackMenuAnchor.trackId);
          if (!menuTrack) return null;
          const menuWidth = 208;
          const menuHeight = 148;
          const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
          const clampedLeft = Math.max(8, Math.min(vw - menuWidth - 8, trackMenuAnchor.right - menuWidth));
          const prefersAbove = trackMenuAnchor.bottom + menuHeight + 8 > vh;
          const clampedTop = prefersAbove
            ? Math.max(8, trackMenuAnchor.top - menuHeight - 4)
            : Math.min(vh - menuHeight - 8, trackMenuAnchor.bottom + 4);

          return createPortal(
            <div
              ref={trackMenuPopoverRef}
              role="dialog"
              aria-label={`Track options popover for ${menuTrack.name}`}
              data-testid="track-options-popover"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: `${clampedTop}px`,
                left: `${clampedLeft}px`,
                width: `${menuWidth}px`,
                zIndex: 100,
              }}
              className="p-2.5 rounded-xl bg-[var(--studio-elevated)] border border-[var(--studio-border)] shadow-2xl space-y-2"
            >
              <input
                type="text"
                aria-label={lang === 'ar' ? 'اسم المسار' : 'Track name'}
                value={trackMenuNameDraft}
                onChange={(e) => setTrackMenuNameDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = trackMenuNameDraft.trim();
                  if (trimmed && trimmed !== menuTrack.name) {
                    onUpdateTrack(menuTrack.id, { name: trimmed });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const trimmed = trackMenuNameDraft.trim();
                    if (trimmed) {
                      onUpdateTrack(menuTrack.id, { name: trimmed });
                    }
                    setTrackMenuAnchor(null);
                  } else if (e.key === 'Escape') {
                    setTrackMenuAnchor(null);
                  }
                }}
                className="w-full h-7 px-2 rounded-md bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] focus:outline-none focus:border-[var(--studio-accent-ring)]"
              />
              <div className="flex flex-wrap items-center gap-1">
                {SWATCH_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    aria-label={`Color ${col}`}
                    onClick={() => {
                      onUpdateTrack(menuTrack.id, { color: col });
                      setTrackMenuAnchor(null);
                    }}
                    className="w-4 h-4 rounded-sm border border-white/25"
                    style={{ backgroundColor: col }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1.5 pt-1 border-t border-[var(--studio-border)]">
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = trackMenuNameDraft.trim();
                    if (trimmed) {
                      onUpdateTrack(menuTrack.id, { name: trimmed });
                    } else {
                      setRenameDraft(menuTrack.name);
                      setRenamingTrackId(menuTrack.id);
                    }
                    setTrackMenuAnchor(null);
                  }}
                  className="flex-1 h-7 px-2 rounded bg-[var(--studio-surface)] hover:bg-[var(--studio-hover)] text-[11px] font-medium text-[var(--studio-text)] text-left"
                >
                  {lang === 'ar' ? 'إعادة تسمية' : 'Rename'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrackMenuAnchor(null);
                    onDeleteTrack(menuTrack.id);
                  }}
                  aria-label={`Delete ${menuTrack.name}`}
                  className="h-7 px-2 rounded bg-[var(--studio-rec)]/15 hover:bg-[var(--studio-rec)]/25 text-[11px] font-medium text-[var(--studio-rec-text)]"
                >
                  {lang === 'ar' ? 'حذف' : 'Delete'}
                </button>
              </div>
            </div>,
            document.body
          );
        })()}
    </div>
  );
});
