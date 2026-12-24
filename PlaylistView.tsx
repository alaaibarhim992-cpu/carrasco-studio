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

function getChannelSampleCount(channel: unknown): number {
  if (!channel) return 0;
  if (ArrayBuffer.isView(channel)) return channel.length;
  if (channel instanceof ArrayBuffer) return channel.byteLength;
  if (typeof (channel as { length?: number }).length === 'number') {
    return (channel as { length: number }).length;
  }
  return 0;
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

      if (
        asset &&
        asset.channels &&
        asset.channels.length > 0 &&
        getChannelSampleCount(asset.channels[0]) > 0
      ) {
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
    ? 'w-[140px]'
    : 'w-[140px] sm:w-[196px]';
  const trackHeaderWidthPx = viewport.isCompactLandscape || viewport.width < 640 ? 140 : 196;

  const lastAutoScrollKeyRef = useRef<string>('');
  useEffect(() => {
    const trackId = project.selectedTrackId;
    if (!trackId) return;
    const key = `${trackId}|${project.selectedClipId ?? ''}|${project.tracks.length}`;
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

  const loopDragRef = useRef<{
    edge: 'start' | 'end';
    startClientX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  const pinchHandlers = useMultiTouchZoom((factor) => {
    setPxPerBeat((z) => Math.max(24, Math.min(112, Math.round(z * factor))));
  });

  const minBeats = Math.max(
    32,
    Math.ceil(
      project.clips.reduce((m, c) => Math.max(m, c.startBeat + c.durationBeats), 16) / 4
    ) *
      4 +
      8
  );
  const { displayBeats: totalBeats, gridWidthPx: timelineWidthPx } = computePianoGridDimensions(
    minBeats,
    pxPerBeat,
    Math.max(0, scrollViewportWidth - trackHeaderWidthPx)
  );

  const selectedClip = project.clips.find((c) => c.id === project.selectedClipId) ?? null;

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
    for (const tr of project.tracks) {
      const el = trackRowRefs.current[tr.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) {
        return tr.id;
      }
    }
    return fallbackId;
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
          filters: [
            {
              name: 'Audio Files',
              extensions: ['wav', 'mp3', 'ogg', 'm4a', 'flac', 'aac', 'webm'],
            },
          ],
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
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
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
  };

  const moveClipDrag = (e: React.PointerEvent<HTMLElement>) => {
    const st = dragStateRef.current;
    if (!st) return;
    const deltaBeats = (e.clientX - st.startClientX) / pxPerBeat;
    if (st.mode === 'move') {
      const rawStart = Math.max(0, st.origStartBeat + deltaBeats);
      const nextStart = snapBeat(rawStart);
      const targetTrackId = findTrackAtClientY(e.clientY, st.origTrackId);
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

  const endClipDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragStateRef.current) return;
    dragStateRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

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
                    onClick={() => onOpenClipEditor(selectedClip)}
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
        {...pinchHandlers}
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-auto overscroll-contain studio-scroll relative"
        data-testid="playlist-scroll-container"
      >
        <div className="min-w-full flex flex-col" style={{ width: `${timelineWidthPx + trackHeaderWidthPx}px` }}>
          <div className="flex sticky top-0 z-30 bg-[var(--studio-surface)] border-b border-[var(--studio-border)]">
            <div
              className={`${trackHeaderClass} shrink-0 px-2.5 py-1.5 text-xs font-semibold text-[var(--studio-text-muted)] border-r border-[var(--studio-border)] sticky left-0 bg-[var(--studio-surface)] z-40`}
            >
              Tracks ({project.tracks.length})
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
                  className={`${trackHeaderClass} shrink-0 p-2 border-r border-[var(--studio-border)] sticky left-0 z-20 flex flex-col justify-between cursor-pointer ${
                    isSelected ? 'bg-[var(--studio-elevated)]' : 'bg-[var(--studio-surface)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 relative">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span
                        aria-hidden="true"
                        className="w-5 h-5 rounded-[6px] shrink-0 flex items-center justify-center border border-white/15"
                        style={{
                          backgroundColor: `${track.color}24`,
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
                        <span className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">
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
                          if (clip.type !== 'automation') onOpenClipEditor(clip);
                        }}
                        className={`absolute top-1 bottom-1 rounded-lg overflow-hidden cursor-pointer border transition-colors ${
                          clipSelected
                            ? 'border-[var(--studio-text-strong)] ring-1 ring-[var(--studio-violet)] z-10'
                            : 'border-white/15 hover:border-white/35'
                        }`}
                        style={{
                          left: `${clip.startBeat * pxPerBeat}px`,
                          width: `${Math.max(44, clip.durationBeats * pxPerBeat)}px`,
                          background: `linear-gradient(180deg, ${clip.color}38 0%, ${clip.color}18 100%)`,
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
                              onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                              onPointerMove={moveClipDrag}
                              onPointerUp={endClipDrag}
                              onPointerCancel={endClipDrag}
                              className="h-4 px-2 flex items-center justify-between gap-1 text-[10px] font-bold text-white truncate touch-none cursor-grab active:cursor-grabbing"
                              style={{ backgroundColor: `${clip.color}E0` }}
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
                              <Music className="w-2.5 h-2.5 shrink-0 opacity-90" />
                            </div>
                          );
                        })()}

                        <div className="h-[calc(100%-16px)] w-full px-0.5 py-0.5 flex items-center">
                          {clip.type === 'audio' && (() => {
                            const asset = clip.audioAssetId
                              ? audioAssets[clip.audioAssetId]
                              : undefined;
                            const hasSamples = Boolean(
                              asset &&
                                asset.channels &&
                                asset.channels.length > 0 &&
                                getChannelSampleCount(asset.channels[0]) > 0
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
                                clipDurationSec={(clip.durationBeats * 60) / Math.max(20, project.bpm)}
                                color={clip.color || track.color}
                              />
                            );
                          })()}

                          {clip.type === 'midi' && clip.notes && (
                            <svg
                              viewBox={`0 0 ${Math.max(1, clip.durationBeats * 16)} 48`}
                              preserveAspectRatio="none"
                              className="w
