import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  Drum,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AssistSettings, DEFAULT_ASSIST, StepAssistant, assistPatch } from './StepAssistant';
import { DRUM_KITS } from '../core/presets';
import { audioEngine } from '../core/audioEngine';
import { useLiveQuantizedStep } from '../core/useAudioTelemetry';
import { SUPPORTED_AUDIO_ACCEPT, validateAudioFile } from '../core/waveformCache';
import { useViewportOrientation } from '../hooks/useViewportOrientation';
import {
  AudioAssetRecord,
  DrumLane,
  Language,
  Pattern,
  ProjectState,
  StepCell,
  Track,
} from '../core/types';
import { UI_TEXT } from '../core/i18n';

interface StepSequencerViewProps {
  project: ProjectState;
  currentBeat?: number;
  isPlaying: boolean;
  lang: Language;
  playbackMode?: 'song' | 'pattern';
  onChangePlaybackMode?: (mode: 'song' | 'pattern') => void;
  onTogglePlay?: () => void;
  onUpdatePattern: (pattern: Pattern) => void;
  onAddPattern: () => void;
  onSelectPattern: (patternId: string) => void;
  onLoadDrumKit: (kitId: string) => void;
  onChangeSwing: (swing: number) => void;
  onInsertPatternToPlaylist: (patternId: string) => void;
  onImportCustomSample: (file: File, laneId?: string) => Promise<AudioAssetRecord | null>;
}

function makeEmptyStep(): StepCell {
  return {
    active: false,
    velocity: 98,
    pitchOffset: 0,
    panOffset: 0,
    probability: 100,
    flam: false,
    rollCount: 1,
  };
}

export const StepSequencerView: React.FC<StepSequencerViewProps> = React.memo(({
  project,
  currentBeat = 0,
  isPlaying,
  lang,
  playbackMode = 'song',
  onChangePlaybackMode,
  onTogglePlay,
  onUpdatePattern,
  onAddPattern,
  onSelectPattern,
  onLoadDrumKit,
  onChangeSwing,
  onInsertPatternToPlaylist,
  onImportCustomSample,
}) => {
  const t = UI_TEXT[lang];
  const viewport = useViewportOrientation();
  const pattern = project.patterns.find((p) => p.id === project.activePatternId) ?? project.patterns[0];
  const drumTrack: Track | undefined = project.tracks.find((tr) => tr.type === 'drum') ?? project.tracks[0];
  const [selectedLaneId, setSelectedLaneId] = useState<string>(pattern?.lanes[0]?.id ?? '');
  const [selectedStepIdx, setSelectedStepIdx] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [assistOpen, setAssistOpen] = useState(false);
  const [assist, setAssist] = useState<AssistSettings>(DEFAULT_ASSIST);
  const [toolbarExpanded, setToolbarExpanded] = useState<boolean>(
    () => !viewport.isCompactLandscape
  );
  const [copiedSteps, setCopiedSteps] = useState<StepCell[] | null>(null);
  const [targetSampleLaneId, setTargetSampleLaneId] = useState<string | undefined>(undefined);
  const [isDraggingAudio, setIsDraggingAudio] = useState(false);
  const [importError, setImportError] = useState('');
  const [addedConfirm, setAddedConfirm] = useState(false);
  const activeStepIndex = useLiveQuantizedStep(isPlaying, pattern?.stepsCount ?? 16, currentBeat);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const paintRef = useRef<{ laneId: string; active: boolean } | null>(null);
  const prevCompactRef = useRef<boolean>(viewport.isCompactLandscape);
  const addedConfirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (addedConfirmTimerRef.current !== null) {
        window.clearTimeout(addedConfirmTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (prevCompactRef.current !== viewport.isCompactLandscape) {
      prevCompactRef.current = viewport.isCompactLandscape;
      setToolbarExpanded(!viewport.isCompactLandscape);
    }
  }, [viewport.isCompactLandscape]);

  useEffect(() => {
    const clearPaint = () => {
      paintRef.current = null;
    };
    window.addEventListener('pointerup', clearPaint);
    window.addEventListener('pointercancel', clearPaint);
    return () => {
      window.removeEventListener('pointerup', clearPaint);
      window.removeEventListener('pointercancel', clearPaint);
    };
  }, []);

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const processImportedSample = async (file: File, laneId?: string) => {
    setImportError('');
    const check = validateAudioFile(file);
    if (!check.valid) {
      setImportError(check.error ?? 'Unsupported audio file.');
      return;
    }
    try {
      const asset = await onImportCustomSample(file, laneId);
      if (asset && laneId && pattern) {
        updateLane(laneId, {
          name: asset.name,
          sampleType: 'custom',
          customAudioId: asset.id,
        });
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : `Could not decode "${file.name}".`
      );
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingAudio(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingAudio(false);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingAudio(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processImportedSample(file, targetSampleLaneId);
    }
  };

  if (!pattern) {
    return (
      <div
        className="flex-1 h-full min-h-0 flex flex-col items-center justify-center bg-[var(--studio-deep-bg)] p-6 relative"
        data-testid="sequencer-empty-state"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={SUPPORTED_AUDIO_ACCEPT}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) await processImportedSample(f);
            e.target.value = '';
          }}
          className="hidden"
        />
        {isDraggingAudio && (
          <div className="absolute inset-0 z-40 pointer-events-none bg-[var(--studio-bg)]/80 backdrop-blur-sm border-2 border-dashed border-[var(--studio-teal)] flex flex-col items-center justify-center gap-2">
            <Upload className="w-7 h-7 text-[var(--studio-teal-text)]" />
            <div className="text-sm font-bold text-[var(--studio-text-strong)]">Drop audio here</div>
          </div>
        )}
        <div className="max-w-md w-full rounded-2xl border border-dashed border-[var(--studio-border)] studio-glass-card p-6 text-center space-y-4">
          <div className="w-11 h-11 mx-auto rounded-xl bg-[var(--studio-violet-tint)] border border-[var(--studio-accent-border)] flex items-center justify-center">
            <Drum className="w-5 h-5 text-[var(--studio-violet-light)]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-[var(--studio-text-strong)]">No Drum Pattern Yet</h3>
            <p className="text-xs text-[var(--studio-text-muted)]">
              Create a blank pattern, load a free studio kit, or drag & drop WAV/MP3/OGG/M4A/FLAC samples here.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onAddPattern}
              className="h-9 px-3.5 rounded-lg studio-btn-primary text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Pattern</span>
            </button>
            <button
              type="button"
              onClick={() => onLoadDrumKit(DRUM_KITS[0].id)}
              className="h-9 px-3.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)]"
            >
              Load Kit
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3.5 rounded-lg bg-[var(--studio-teal-tint)] border border-[var(--studio-teal-border)] text-xs font-semibold text-[var(--studio-teal-text)] flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Sample</span>
            </button>
          </div>
          {importError && (
            <div role="alert" className="text-xs text-[var(--studio-rec-text)]">
              {importError}
            </div>
          )}
        </div>
      </div>
    );
  }

  const selectedLane = pattern.lanes.find((l) => l.id === selectedLaneId) ?? pattern.lanes[0];
  const selectedCell = selectedLane?.steps[selectedStepIdx];

  const applyStepState = (laneId: string, stepIdx: number, willActivate: boolean) => {
    const lane = pattern.lanes.find((l) => l.id === laneId);
    if (!lane) return;
    if (lane.steps[stepIdx]?.active === willActivate) return;
    const nextLanes = pattern.lanes.map((l) =>
      l.id !== laneId
        ? l
        : {
            ...l,
            steps: l.steps.map((cell, idx) =>
              idx === stepIdx
                ? {
                    ...cell,
                    ...(willActivate ? (assistOpen ? assistPatch(assist) : { chord: undefined }) : {}),
                    active: willActivate,
                  }
                : cell
            ),
          }
    );
    onUpdatePattern({ ...pattern, lanes: nextLanes });
    setSelectedLaneId(laneId);
    setSelectedStepIdx(stepIdx);
    if (willActivate && drumTrack) {
      const patch = assistOpen ? assistPatch(assist) : undefined;
      const base = lane.pitch + (patch?.pitchOffset ?? lane.steps[stepIdx]?.pitchOffset ?? 0);
      for (const iv of [0, ...(patch?.chord ?? [])]) {
        audioEngine.previewDrum(
          drumTrack,
          lane.sampleType,
          base + iv,
          lane.pan,
          lane.customAudioId,
          lane.voice,
          pattern.kitVoiceVersion ?? 1
        );
      }
    }
  };

  const handleStepPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    lane: DrumLane,
    idx: number
  ) => {
    const nextActive = !(lane.steps[idx]?.active ?? false);
    paintRef.current = { laneId: lane.id, active: nextActive };
    applyStepState(lane.id, idx, nextActive);
    if (lane.steps[idx]?.active === nextActive) {
      setSelectedLaneId(lane.id);
      setSelectedStepIdx(idx);
    }
    e.preventDefault();
  };

  const handleStepPointerEnter = (lane: DrumLane, idx: number) => {
    const p = paintRef.current;
    if (!p || p.laneId !== lane.id) return;
    applyStepState(lane.id, idx, p.active);
  };

  const updateLane = (laneId: string, patch: Partial<DrumLane>) => {
    onUpdatePattern({
      ...pattern,
      lanes: pattern.lanes.map((l) => (l.id === laneId ? { ...l, ...patch } : l)),
    });
  };

  const updateStepCell = (laneId: string, stepIdx: number, patch: Partial<StepCell>) => {
    onUpdatePattern({
      ...pattern,
      lanes: pattern.lanes.map((l) =>
        l.id !== laneId
          ? l
          : {
              ...l,
              steps: l.steps.map((c, idx) => (idx === stepIdx ? { ...c, ...patch } : c)),
            }
      ),
    });
  };

  // I - V - vi - IV, one chord per beat, on the selected lane
  const writeProgression = () => {
    const laneId = selectedLane?.id;
    if (!laneId) return;
    const chords: [number, number[]][] = [[0, [4, 7]], [7, [4, 7]], [9, [3, 7]], [5, [4, 7]]];
    onUpdatePattern({
      ...pattern,
      lanes: pattern.lanes.map((l) =>
        l.id !== laneId
          ? l
          : {
              ...l,
              steps: l.steps.map((c, i) => {
                if (i % 4 !== 0) return { ...c, active: false };
                const [degree, chord] = chords[(i / 4) % 4];
                return { ...c, active: true, pitchOffset: degree, chord, rollCount: 1, flam: false };
              }),
            }
      ),
    });
  };

  const clearAllSteps = () =>
    onUpdatePattern({
      ...pattern,
      lanes: pattern.lanes.map((l) => ({
        ...l,
        steps: l.steps.map((c) => ({ ...c, active: false, chord: undefined })),
      })),
    });

  const setStepsCount = (nextCount: 16 | 32 | 64) => {
    const nextLanes = pattern.lanes.map((l) => {
      if (l.steps.length < nextCount) {
        const padded = [...l.steps];
        while (padded.length < nextCount) {
          const src = l.steps[padded.length % Math.max(1, l.steps.length)];
          padded.push(src ? { ...src } : makeEmptyStep());
        }
        return { ...l, steps: padded };
      }
      return { ...l, steps: l.steps.slice(0, nextCount) };
    });
    onUpdatePattern({ ...pattern, stepsCount: nextCount, lanes: nextLanes });
    if (selectedStepIdx >= nextCount) setSelectedStepIdx(0);
  };

  const cycleStepsCount = () => {
    const next: 16 | 32 | 64 =
      pattern.stepsCount === 16 ? 32 : pattern.stepsCount === 32 ? 64 : 16;
    setStepsCount(next);
  };

  const handleSampleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const laneTarget = targetSampleLaneId;
    setTargetSampleLaneId(undefined);
    await processImportedSample(file, laneTarget);
    e.target.value = '';
  };

  return (
    <div
      className={`${
        isFullscreen ? 'fixed inset-0 z-40' : 'flex-1 h-full min-h-0'
      } flex flex-col bg-[var(--studio-deep-bg)] relative`}
      data-testid="sequencer-view"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDraggingAudio && (
        <div
          data-testid="sequencer-drop-overlay"
          className="absolute inset-0 z-50 pointer-events-none bg-[var(--studio-bg)]/80 backdrop-blur-sm border-2 border-dashed border-[var(--studio-teal)] flex flex-col items-center justify-center gap-2 p-6 text-center"
        >
          <Upload className="w-7 h-7 text-[var(--studio-teal-text)]" />
          <div className="text-base font-bold text-[var(--studio-text-strong)]">Drop audio here</div>
          <p className="text-xs text-[var(--studio-text-muted)]">WAV, MP3, OGG, M4A, FLAC</p>
        </div>
      )}
      {/* Top Toolbar */}
      <div
        className={`shrink-0 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] ${
          viewport.isCompactLandscape ? 'px-2.5 py-1 space-y-1.5' : 'px-3 py-2 space-y-2'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setToolbarExpanded((v) => !v)}
              aria-label="Toggle sequencer toolbar"
              className="h-9 px-2 rounded-lg bg-[var(--studio-elevated)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] border border-[var(--studio-border)] flex items-center"
            >
              {toolbarExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <select
              aria-label="Active Pattern"
              value={pattern.id}
              onChange={(e) => onSelectPattern(e.target.value)}
              className="h-9 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2.5 text-xs font-semibold text-[var(--studio-text-strong)] max-w-[150px]"
            >
              {project.patterns.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={cycleStepsCount}
              aria-label="Cycle steps count"
              className="h-9 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] font-mono text-xs text-[var(--studio-teal-text)] whitespace-nowrap"
            >
              {pattern.stepsCount} Steps
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {onChangePlaybackMode && (
              <div
                role="group"
                aria-label={lang === 'ar' ? 'وضع التشغيل' : 'Playback mode'}
                className="flex items-center bg-[var(--studio-well-bg)] rounded-lg p-0.5 border border-[var(--studio-border)]"
              >
                <button
                  type="button"
                  data-testid="sequencer-mode-pattern"
                  aria-pressed={playbackMode === 'pattern'}
                  onClick={() => onChangePlaybackMode('pattern')}
                  className={`h-8 px-2 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    playbackMode === 'pattern'
                      ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)] font-bold'
                      : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
                  }`}
                >
                  {lang === 'ar' ? 'الباترن' : 'Pattern'}
                </button>
                <button
                  type="button"
                  data-testid="sequencer-mode-song"
                  aria-pressed={playbackMode === 'song'}
                  onClick={() => onChangePlaybackMode('song')}
                  className={`h-8 px-2 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    playbackMode === 'song'
                      ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)] font-bold'
                      : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
                  }`}
                >
                  {lang === 'ar' ? 'الأغنية' : 'Song'}
                </button>
              </div>
            )}

            {onTogglePlay && (
              <button
                type="button"
                data-testid="sequencer-play-btn"
                onClick={onTogglePlay}
                aria-label={
                  isPlaying
                    ? lang === 'ar'
                      ? 'إيقاف'
                      : 'Stop'
                    : lang === 'ar'
                    ? 'تشغيل'
                    : 'Play'
                }
                className={`h-9 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap border ${
                  isPlaying
                    ? 'bg-[var(--studio-play)] text-[var(--studio-teal-contrast)] border-[var(--studio-play)]'
                    : 'bg-[var(--studio-elevated)] text-[var(--studio-play-text)] border-[var(--studio-play)]/40 hover:bg-[var(--studio-hover)]'
                }`}
              >
                {isPlaying ? (
                  <Square className="w-3 h-3 fill-current" />
                ) : (
                  <Play className="w-3 h-3 fill-current" />
                )}
                <span>
                  {playbackMode === 'pattern'
                    ? isPlaying
                      ? lang === 'ar'
                        ? 'إيقاف'
                        : 'Stop'
                      : lang === 'ar'
                      ? 'تشغيل الباترن'
                      : 'Play Pattern'
                    : isPlaying
                    ? lang === 'ar'
                      ? 'إيقاف'
                      : 'Stop'
                    : lang === 'ar'
                    ? 'تشغيل'
                    : 'Play'}
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="sequencer-add-to-playlist-btn"
              onClick={() => {
                onInsertPatternToPlaylist(pattern.id);
                setAddedConfirm(true);
                if (addedConfirmTimerRef.current !== null) {
                  window.clearTimeout(addedConfirmTimerRef.current);
                }
                addedConfirmTimerRef.current = window.setTimeout(() => setAddedConfirm(false), 3200);
              }}
              className="h-9 px-3 rounded-lg studio-btn-primary text-xs font-semibold whitespace-nowrap"
            >
              + Playlist
            </button>
            {addedConfirm && (
              <span
                data-testid="sequencer-added-confirm"
                className="text-[11px] font-semibold text-[var(--studio-teal-text)] whitespace-nowrap"
              >
                {lang === 'ar' ? 'تمت الإضافة إلى مساحة العمل' : 'Added to the Workspace'}
              </span>
            )}
            <button
              type="button"
              onClick={() => setAssistOpen((v) => !v)}
              aria-pressed={assistOpen}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold ${
                assistOpen
                  ? 'studio-btn-primary border-[var(--studio-accent)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              {lang === 'ar' ? 'المساعد' : 'Assistant'}
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              aria-label={t.fullscreen}
              aria-pressed={isFullscreen}
              className={`w-9 h-9 flex items-center justify-center rounded-lg border ${
                isFullscreen
                  ? 'studio-btn-primary border-[var(--studio-accent)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {toolbarExpanded && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--studio-border)]">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onAddPattern}
                className="h-8 px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text)] flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Pattern</span>
              </button>

              <select
                aria-label="Load Drum Kit"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) onLoadDrumKit(e.target.value);
                  e.target.value = '';
                }}
                className="h-8 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2.5 text-xs text-[var(--studio-text)]"
              >
                <option value="" disabled>
                  Load Free Drum Kit...
                </option>
                {DRUM_KITS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} · {k.genre}
                  </option>
                ))}
              </select>

              <div className="flex items-center bg-[var(--studio-well-bg)] rounded-md p-0.5 border border-[var(--studio-border)]">
                {([16, 32, 64] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setStepsCount(cnt)}
                    className={`h-7 px-2 rounded text-xs font-mono ${
                      pattern.stepsCount === cnt
                        ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)] font-bold'
                        : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <label className="flex items-center gap-2 text-xs text-[var(--studio-text-secondary)]">
                <span>{t.swing}</span>
                <input
                  type="range"
                  min={0}
                  max={0.75}
                  step={0.01}
                  value={project.swing}
                  onChange={(e) => onChangeSwing(Number(e.target.value))}
                  className="studio-slider w-20"
                />
                <span className="font-mono text-xs text-[var(--studio-text)] tabular-nums w-9">
                  {Math.round(project.swing * 100)}%
                </span>
              </label>

              {selectedLane && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setCopiedSteps(selectedLane.steps.slice(0, pattern.stepsCount).map((s) => ({ ...s })))
                    }
                    className="h-8 px-2.5 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text)] flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                    <span>Copy Row</span>
                  </button>
                  {copiedSteps && (
                    <button
                      type="button"
                      onClick={() => {
                        const padded = Array.from({ length: pattern.stepsCount }, (_, i) => ({
                          ...(copiedSteps[i % copiedSteps.length] ?? makeEmptyStep()),
                        }));
                        updateLane(selectedLane.id, { steps: padded });
                      }}
                      className="h-8 px-2.5 rounded-md bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)] text-xs font-medium"
                    >
                      Paste Row
                    </button>
                  )}
                </>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept={SUPPORTED_AUDIO_ACCEPT}
                onChange={handleSampleFile}
                className="hidden"
              />
              <button
                type="button"
                data-testid="sequencer-import-btn"
                onClick={() => {
                  setTargetSampleLaneId(undefined);
                  fileInputRef.current?.click();
                }}
                className="h-8 px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text)] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--studio-blue-text)]" />
                <span>Import Sample</span>
              </button>
            </div>
          </div>
        )}

        {importError && (
          <div
            role="alert"
            data-testid="sequencer-import-error"
            className="rounded-lg border border-[var(--studio-rec)]/50 bg-[var(--studio-rec-bg)] px-2.5 py-1.5 text-xs text-[var(--studio-rec-text)] flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{importError}</span>
            </span>
            <button type="button" onClick={() => setImportError('')} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Step Grid + Assistant */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row">
      <div
        className={`flex-1 min-h-0 overflow-auto studio-scroll ${
          viewport.isCompactLandscape ? 'p-2 space-y-1.5' : 'p-3 space-y-2'
        }`}
      >
        {pattern.lanes.map((lane) => {
          const isLaneSelected = lane.id === selectedLane?.id;
          return (
            <div
              key={lane.id}
              className={`rounded-xl border studio-hw-card ${
                viewport.isCompactLandscape ? 'p-1.5 gap-2' : 'p-2.5 gap-3'
              } flex flex-col md:flex-row md:items-center transition-colors ${
                isLaneSelected
                  ? 'border-[var(--studio-accent-border)] bg-[var(--studio-elevated)]'
                  : 'border-[var(--studio-border)] bg-[var(--studio-surface)]'
              }`}
            >
              {/* Drum Pad & Channel Controls */}
              <div className="flex items-center justify-between gap-1.5 md:w-48 lg:w-60 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLaneId(lane.id);
                    if (drumTrack) {
                      audioEngine.previewDrum(
                        drumTrack,
                        lane.sampleType,
                        lane.pitch,
                        lane.pan,
                        lane.customAudioId,
                        lane.voice,
                        pattern.kitVoiceVersion ?? 1
                      );
                    }
                  }}
                  className={`flex items-center gap-2 px-2.5 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] hover:bg-[var(--studio-violet-tint)] active:scale-[0.98] transition text-left min-w-0 flex-1 ${
                    viewport.isCompactLandscape ? 'py-1.5 min-h-[36px]' : 'py-2 min-h-[44px]'
                  }`}
                >
                  <Drum className="w-4 h-4 text-[var(--studio-violet-light)] shrink-0" />
                  <span className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">{lane.name}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTargetSampleLaneId(lane.id);
                    fileInputRef.current?.click();
                  }}
                  title="Assign custom audio sample to this pad"
                  aria-label={`Load sample into ${lane.name}`}
                  className={`${
                    viewport.isCompactLandscape ? 'w-8 h-8' : 'w-9 h-9'
                  } rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] hover:bg-[var(--studio-secondary-tint)] text-[var(--studio-blue-text)] flex items-center justify-center shrink-0`}
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => updateLane(lane.id, { mute: !lane.mute })}
                  aria-label={`Mute ${lane.name}`}
                  className={`${
                    viewport.isCompactLandscape ? 'w-8 h-8' : 'w-9 h-9'
                  } rounded-lg flex items-center justify-center shrink-0 border ${
                    lane.mute
                      ? 'bg-[var(--studio-meter-warn)] border-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  {lane.mute ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>

              {/* 16/32/64 Step Pads (Supports Swipe-to-Draw across cells) */}
              <div className={`grid ${assistOpen ? 'grid-cols-8' : 'grid-cols-8 md:grid-cols-16'} gap-1 flex-1 select-none`}>
                {lane.steps.slice(0, pattern.stepsCount).map((cell, idx) => {
                  const isBeatGroup = Math.floor(idx / 4) % 2 === 0;
                  const isPlayhead = activeStepIndex === idx;
                  const isFocusedCell = isLaneSelected && selectedStepIdx === idx;
                  const prob = cell.probability ?? 100;
                  const roll = cell.rollCount ?? 1;

                  return (
                    <button
                      key={idx}
                      type="button"
                      onPointerDown={(e) => handleStepPointerDown(e, lane, idx)}
                      onPointerEnter={() => handleStepPointerEnter(lane, idx)}
                      aria-label={`${lane.name} step ${idx + 1}`}
                      aria-pressed={cell.active}
                      className={`${
                        viewport.isCompactLandscape ? 'h-9' : 'h-11'
                      } rounded-md relative flex flex-col items-center justify-between py-0.5 transition-colors border touch-none ${
                        cell.active
                          ? isBeatGroup
                            ? 'bg-[var(--studio-accent)] border-[var(--studio-accent-ring)] text-[var(--studio-accent-contrast)]'
                            : 'bg-[var(--studio-secondary)] border-[var(--studio-secondary-hover)] text-[var(--studio-accent-contrast)]'
                          : isBeatGroup
                          ? 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:border-[var(--studio-text-muted)]'
                          : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:border-[var(--studio-text-muted)]'
                      } ${isPlayhead ? 'ring-2 ring-[var(--studio-teal)]' : ''} ${
                        isFocusedCell ? 'outline outline-1 outline-[var(--studio-violet)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-center gap-0.5 text-[8px] font-mono leading-none">
                        {cell.active && roll > 1 && <span className="text-amber-200">x{roll}</span>}
                        {cell.active && cell.chord && <span>CH</span>}
                        {cell.active && cell.flam && <span className="text-[var(--studio-teal-text)]">FL</span>}
                        {cell.active && prob < 100 && <span className="text-rose-200">{prob}%</span>}
                      </div>
                      <span className="text-[9px] font-mono opacity-80">{idx + 1}</span>
                      {cell.active && (
                        <span
                          className="w-4/5 h-1 rounded-full bg-[var(--studio-teal)]"
                          style={{ opacity: Math.max(0.35, cell.velocity / 127) }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {assistOpen && (
        <StepAssistant
          lang={lang}
          value={assist}
          onChange={setAssist}
          onProgression={writeProgression}
          onClearAll={clearAllSteps}
          onClose={() => setAssistOpen(false)}
        />
      )}
      </div>

      {/* Selected Step Inspector: Velocity, Pitch, Pan, Probability, Flam, Roll */}
      {selectedLane && selectedCell && (
        <div
          className={`shrink-0 border-t border-[var(--studio-border)] bg-[var(--studio-surface)] flex flex-wrap items-center justify-between ${
            viewport.isCompactLandscape ? 'px-2.5 py-1 gap-2' : 'px-3 py-2 gap-2.5'
          }`}
        >
          <div className="text-xs text-[var(--studio-text-secondary)] font-medium">
            <span className="text-[var(--studio-text-strong)] font-semibold">{selectedLane.name}</span>
            <span className="mx-1.5 text-[var(--studio-text-muted)]">·</span>
            <span className="font-mono text-[var(--studio-teal-text)]">Step {selectedStepIdx + 1}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-[var(--studio-text-secondary)]">
              <span>Vel</span>
              <input
                type="range"
                min={10}
                max={127}
                value={selectedCell.velocity}
                onChange={(e) =>
                  updateStepCell(selectedLane.id, selectedStepIdx, { velocity: Number(e.target.value) })
                }
                className="studio-slider w-16 sm:w-20"
              />
              <span className="font-mono text-[11px] tabular-nums w-7">{selectedCell.velocity}</span>
            </label>

            <label className="flex items-center gap-1.5 text-xs text-[var(--studio-text-secondary)]">
              <span>Pitch</span>
              <input
                type="range"
                min={-12}
                max={12}
                value={selectedCell.pitchOffset}
                onChange={(e) =>
                  updateStepCell(selectedLane.id, selectedStepIdx, { pitchOffset: Number(e.target.value) })
                }
                className="studio-slider w-16"
              />
              <span className="font-mono text-[11px] tabular-nums w-7">
                {selectedCell.pitchOffset > 0 ? `+${selectedCell.pitchOffset}` : selectedCell.pitchOffset}
              </span>
            </label>

            <label className="flex items-center gap-1.5 text-xs text-[var(--studio-text-secondary)]">
              <span>Prob</span>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={selectedCell.probability ?? 100}
                onChange={(e) =>
                  updateStepCell(selectedLane.id, selectedStepIdx, { probability: Number(e.target.value) })
                }
                className="studio-slider w-16"
              />
              <span className="font-mono text-[11px] tabular-nums w-8">
                {selectedCell.probability ?? 100}%
              </span>
            </label>

            <button
              type="button"
              onClick={() =>
                updateStepCell(selectedLane.id, selectedStepIdx, { flam: !selectedCell.flam })
              }
              aria-pressed={!!selectedCell.flam}
              className={`h-7 px-2.5 rounded text-xs font-mono border ${
                selectedCell.flam
                  ? 'bg-[var(--studio-teal)] border-[var(--studio-teal)] text-[var(--studio-teal-contrast)] font-bold'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              Flam
            </button>

            <div className="flex items-center bg-[var(--studio-well-bg)] rounded-md p-0.5 border border-[var(--studio-border)]">
              {([1, 2, 3, 4] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() =>
                    updateStepCell(selectedLane.id, selectedStepIdx, { rollCount: r })
                  }
                  className={`h-6 px-1.5 rounded text-[11px] font-mono ${
                    (selectedCell.rollCount ?? 1) === r
                      ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)] font-semibold'
                      : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
                  }`}
                >
                  {r}x
                </button>
              ))}
            </div>

            <label className="hidden xl:flex items-center gap-1.5 text-xs text-[var(--studio-text-secondary)]">
              <span>Lane Vol</span>
              <input
                type="range"
                min={0}
                max={1.2}
                step={0.02}
                value={selectedLane.volume}
                onChange={(e) => updateLane(selectedLane.id, { volume: Number(e.target.value) })}
                className="studio-slider w-16"
              />
              <span className="font-mono text-[11px] tabular-nums w-9">
                {Math.round(selectedLane.volume * 100)}%
              </span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
});
