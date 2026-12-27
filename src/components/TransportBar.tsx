import React, { useEffect, useRef, useState } from 'react';
import {
  Circle,
  Download,
  FolderOpen,
  Grid3X3,
  Hand,
  Keyboard,
  MoreHorizontal,
  PanelLeft,
  Pause,
  Play,
  Redo2,
  Repeat,
  SkipBack,
  SkipForward,
  Square,
  Timer,
  Undo2,
  Volume2,
  VolumeX,
  X,
  ListChecks,
} from 'lucide-react';
import { audioEngine } from '../core/audioEngine';
import { useLiveMasterPeak, useLivePlayhead } from '../core/useAudioTelemetry';
import { formatTimecode } from '../core/musicTheory';
import { Language, ProjectState } from '../core/types';
import { UI_TEXT } from '../core/i18n';
import { useViewportOrientation } from '../hooks/useViewportOrientation';
import { NumericDraftInput } from './NumericDraftInput';
import { PWAInstallButton } from './PWAInstallButton';

interface TransportClockAndMeterProps {
  bpm: number;
  timeSignature: [number, number];
  isPlaying: boolean;
  isRecording: boolean;
  fallbackBeat: number;
  fallbackPeak?: number;
  isTouchSized: boolean;
  lang: Language;
}

const METER_BAR_RATIOS = [0.42, 0.78, 1.0, 0.65, 0.48];

const TransportClockAndMeter: React.FC<TransportClockAndMeterProps> = React.memo(
  ({
    bpm,
    timeSignature,
    isPlaying,
    isRecording,
    fallbackBeat,
    fallbackPeak = 0,
    isTouchSized,
    lang,
  }) => {
    const liveBeat = useLivePlayhead(isPlaying, fallbackBeat);
    const livePeak = useLiveMasterPeak(isPlaying || isRecording);
    const effectivePeak = Math.max(livePeak, fallbackPeak);

    const beatsPerBar = Math.max(1, timeSignature[0] || 4);
    const safeBeat = Math.max(0, liveBeat);
    const currentBar = Math.floor(safeBeat / beatsPerBar) + 1;
    const beatInBar = Math.floor(safeBeat % beatsPerBar) + 1;
    const formattedClock = formatTimecode(safeBeat, bpm, timeSignature);
    const [barsTicksPart, mmssPart] = formattedClock.split(' · ');
    const activeLevel = Math.max(0, Math.min(1, effectivePeak * 1.35));

    return (
      <div
        dir="ltr"
        data-testid="transport-time-display"
        className={`flex items-center gap-1 sm:gap-2 bg-[var(--studio-well-bg)] border border-[var(--studio-border)] rounded-[8px] px-1 sm:px-2 ${
          isTouchSized ? 'min-h-[40px] sm:min-h-[44px]' : 'h-8'
        } shrink-0`}
      >
        <div
          aria-label={lang === 'ar' ? 'مؤشر مستوى الخرج' : 'Master output meter'}
          data-testid="transport-output-meter"
          className="hidden xl:flex items-end gap-[2px] h-4 shrink-0"
        >
          {METER_BAR_RATIOS.map((ratio, idx) => (
            <span
              key={idx}
              className="w-[2.5px] rounded-full transition-[height] duration-75"
              style={{
                height: `${Math.max(3, Math.round(3 + ratio * activeLevel * 12))}px`,
                backgroundColor:
                  activeLevel > 0.92
                    ? 'var(--studio-rec)'
                    : idx === 2
                    ? 'var(--studio-neon-accent)'
                    : 'var(--studio-violet-light)',
              }}
            />
          ))}
        </div>

        <div className="flex flex-col leading-none">
          <span
            data-testid="transport-timecode"
            className="font-mono text-[9px] sm:text-[11px] font-bold text-[var(--studio-text-strong)] tabular-nums whitespace-nowrap"
          >
            <span className="sm:hidden">{barsTicksPart}</span>
            <span className="hidden sm:inline">{formattedClock}</span>
          </span>
          <span
            data-testid="transport-bars-beats"
            className="font-mono text-[8.5px] sm:text-[9px] text-[var(--studio-text-muted)] tabular-nums whitespace-nowrap mt-0.5"
          >
            <span className="sm:hidden">{mmssPart}</span>
            <span className="hidden sm:inline">
              {lang === 'ar'
                ? `المازورة: ${currentBar} · النبضة: ${beatInBar}`
                : `Bars: ${currentBar}  Beats: ${beatInBar}`}
            </span>
          </span>
        </div>
      </div>
    );
  }
);

interface TransportBarProps {
  project: ProjectState;
  isPlaying: boolean;
  isRecording: boolean;
  currentBeat?: number;
  peakLevel?: number;
  canUndo: boolean;
  canRedo: boolean;
  lang: Language;
  isDashboardActive?: boolean;
  railCollapsed?: boolean;
  onOpenDashboard: () => void;
  onToggleRail?: () => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleRecord: () => void;
  onSeekBeat: (beat: number) => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
  onToggleSnap?: () => void;
  onRenameProject?: (name: string) => void;
  onChangeBpm: (bpm: number, recordHistory?: boolean) => void;
  onChangeTimeSig: (num: number, den: number) => void;
  onChangeMasterVolume: (vol: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenProjects: () => void;
  onSelectAllClips: () => void;
  onOpenExport: () => void;
  onOpenShortcutsHelp?: () => void;
  qwertyOctave?: number;
  tapPopoverOpenSignal?: number;
}

export const TransportBar: React.FC<TransportBarProps> = React.memo(({
  project,
  isPlaying,
  isRecording,
  currentBeat = 0,
  peakLevel = 0,
  canUndo,
  canRedo,
  lang,
  isDashboardActive,
  railCollapsed,
  onOpenDashboard,
  onToggleRail,
  onTogglePlay,
  onStop,
  onToggleRecord,
  onSeekBeat,
  onToggleLoop,
  onToggleMetronome,
  onToggleSnap,
  onRenameProject,
  onChangeBpm,
  onChangeTimeSig,
  onChangeMasterVolume,
  onUndo,
  onRedo,
  onOpenProjects,
  onSelectAllClips,
  onOpenExport,
  onOpenShortcutsHelp,
  qwertyOctave,
  tapPopoverOpenSignal = 0,
}) => {
  const t = UI_TEXT[lang];
  const viewport = useViewportOrientation();
  const { isCompactLandscape, isSmallLandscape, isPortraitMobile } = viewport;
  const isTouchInput =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches || (navigator.maxTouchPoints ?? 0) > 0);
  const isTouchSized = isPortraitMobile || isCompactLandscape || viewport.width < 1024 || isTouchInput;
  const isUltraNarrowPortrait = isPortraitMobile && viewport.width < 405;

  const [volumePopoverOpen, setVolumePopoverOpen] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [tapPopoverOpen, setTapPopoverOpen] = useState(false);
  const [tapCount, setTapCount] = useState(0);
  const [tapBpmPreview, setTapBpmPreview] = useState<number | null>(null);
  const volumeBoxRef = useRef<HTMLDivElement>(null);
  const overflowBoxRef = useRef<HTMLDivElement>(null);
  const tapBoxRef = useRef<HTMLDivElement>(null);
  const tapTimesRef = useRef<number[]>([]);
  const tapCommittedHistoryRef = useRef<boolean>(false);

  useEffect(() => {
    if (tapPopoverOpenSignal > 0) {
      tapTimesRef.current = [];
      tapCommittedHistoryRef.current = false;
      setTapCount(0);
      setTapBpmPreview(null);
      setVolumePopoverOpen(false);
      setOverflowOpen(false);
      setTapPopoverOpen(true);
    }
  }, [tapPopoverOpenSignal]);

  const handleTapBeat = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = tapTimesRef.current;
    const resetWindow = prev.length === 0 || now - prev[prev.length - 1] > 2200;
    if (resetWindow) {
      tapCommittedHistoryRef.current = false;
    }
    const nextTaps = resetWindow ? [now] : [...prev.slice(-7), now];
    tapTimesRef.current = nextTaps;
    setTapCount(nextTaps.length);
    if (nextTaps.length < 2) {
      setTapBpmPreview(null);
      return;
    }
    const intervals: number[] = [];
    for (let i = 1; i < nextTaps.length; i++) {
      const dt = nextTaps[i] - nextTaps[i - 1];
      if (dt >= 180 && dt <= 1600) intervals.push(dt);
    }
    if (intervals.length === 0) return;
    intervals.sort((a, b) => a - b);
    const mid = Math.floor(intervals.length / 2);
    const medianMs =
      intervals.length % 2 === 1
        ? intervals[mid]
        : (intervals[mid - 1] + intervals[mid]) / 2;
    const rawBpm = 60000 / medianMs;
    const computed = Math.max(40, Math.min(240, Math.round(rawBpm * 10) / 10));
    setTapBpmPreview(computed);
    if (nextTaps.length >= 2) {
      const recordHistory = !tapCommittedHistoryRef.current;
      tapCommittedHistoryRef.current = true;
      onChangeBpm(computed, recordHistory);
    }
  };

  useEffect(() => {
    if (!volumePopoverOpen && !overflowOpen && !tapPopoverOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVolumePopoverOpen(false);
        setOverflowOpen(false);
        setTapPopoverOpen(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (volumePopoverOpen && volumeBoxRef.current && target && !volumeBoxRef.current.contains(target)) {
        setVolumePopoverOpen(false);
      }
      if (overflowOpen && overflowBoxRef.current && target && !overflowBoxRef.current.contains(target)) {
        setOverflowOpen(false);
      }
      if (tapPopoverOpen && tapBoxRef.current && target && !tapBoxRef.current.contains(target)) {
        setTapPopoverOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [volumePopoverOpen, overflowOpen, tapPopoverOpen]);

  const beatsPerBar = Math.max(1, project.timeSignature[0] || 4);

  const jumpPrevBar = () => {
    const safeBeat = Math.max(0, isPlaying ? audioEngine.getPlayheadBeat() : currentBeat);
    const prev = Math.max(0, Math.floor((safeBeat - 0.05) / beatsPerBar) * beatsPerBar);
    onSeekBeat(prev);
  };

  const jumpNextBar = () => {
    const safeBeat = Math.max(0, isPlaying ? audioEngine.getPlayheadBeat() : currentBeat);
    const next = (Math.floor(safeBeat / beatsPerBar) + 1) * beatsPerBar;
    onSeekBeat(next);
  };

  const barHeight = isCompactLandscape
    ? 'h-12 px-1 sm:px-2 gap-1'
    : isPortraitMobile
    ? 'h-[52px] px-1 gap-[1px]'
    : 'h-[52px] px-2 sm:px-3 md:px-4 gap-1 sm:gap-1.5';

  // Touch targets >= 44px on touch layouts (via min-w-[36px] + ::after touch-hit-44 on <=404px portrait)
  const btnTouchClass = isUltraNarrowPortrait
    ? 'min-h-[40px] min-w-[36px]'
    : isTouchSized
    ? 'min-h-[44px] min-w-[44px]'
    : 'h-8 w-8';
  const btnWideTouchClass = isUltraNarrowPortrait
    ? 'min-h-[40px] min-w-[36px]'
    : isTouchSized
    ? 'min-h-[44px] min-w-[44px]'
    : 'h-8';

  return (
    <header
      dir="ltr"
      data-testid="top-transport-bar"
      className={`${barHeight} shrink-0 border-b border-[var(--studio-border)] bg-[var(--studio-surface)]/95 studio-hw-card flex items-center justify-between z-40 min-w-0 relative`}
    >
      {/* Zone 1: Rail Toggle + Home Brand + Project Title */}
      <div className="flex items-center gap-[1px] sm:gap-1.5 min-w-0 shrink-0">
        {isCompactLandscape && onToggleRail && (
          <button
            type="button"
            onClick={onToggleRail}
            aria-label={railCollapsed ? 'Show workspace rail' : 'Hide workspace rail'}
            aria-pressed={!railCollapsed}
            className={`${btnTouchClass} rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text)] flex items-center justify-center shrink-0 touch-hit-44`}
          >
            <PanelLeft className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenDashboard}
          aria-label="Open Studio Home Dashboard"
          aria-pressed={Boolean(isDashboardActive)}
          data-testid="nav-dashboard"
          className={`flex items-center justify-center gap-1.5 min-w-0 ${btnTouchClass} ${
            isPortraitMobile ? 'px-1' : isCompactLandscape ? 'px-1.5 sm:px-2' : 'px-1.5 lg:px-2.5'
          } rounded-[8px] transition-all whitespace-nowrap shrink-0 touch-hit-44 ${
            isDashboardActive
              ? 'studio-nav-active'
              : 'bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text)]'
          }`}
        >
          <img
            src="/pwa-192x192.png"
            alt=""
            className="w-4 h-4 rounded-[4px] object-contain shrink-0"
          />
          <span
            data-testid="app-brand-title"
            className="hidden lg:inline font-display text-[10px] sm:text-xs font-extrabold tracking-tight"
          >
            <span className="2xl:hidden">CARRASCO</span>
            <span className="hidden 2xl:inline">
              {isSmallLandscape ? 'CARRASCO' : 'CARRASCO STUDIO'}
            </span>
          </span>
        </button>

        {!isCompactLandscape &&
          (onRenameProject ? (
            <input
              type="text"
              value={project.name}
              aria-label={lang === 'ar' ? 'اسم المشروع' : 'Project Name'}
              onChange={(e) => onRenameProject(e.target.value)}
              className="hidden 2xl:inline-block h-7 px-2 rounded-[7px] bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text-strong)] focus:outline-none focus:border-[var(--studio-accent-ring)] truncate max-w-[140px]"
            />
          ) : (
            <span className="hidden 2xl:inline-block text-xs text-[var(--studio-text-muted)] truncate max-w-[130px]">
              {project.name}
            </span>
          ))}
      </div>

      {/* Zone 2: Transport Controls (BPM, Prev, Play/Pause, Record, Stop, Next, Time, Loop, Metronome, Output Meter) */}
      <div className="flex items-center gap-[1px] sm:gap-1 min-w-0 shrink-0">
        {/* Undo / Redo + Snap (Desktop lg+) */}
        <div className="hidden lg:flex items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label={t.undo}
            title={t.undo}
            className={`${btnTouchClass} flex items-center justify-center rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] disabled:opacity-35 touch-hit-44`}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label={t.redo}
            title={t.redo}
            className={`${btnTouchClass} flex items-center justify-center rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] disabled:opacity-35 touch-hit-44`}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {onToggleSnap && (
          <button
            type="button"
            onClick={onToggleSnap}
            aria-label={lang === 'ar' ? 'المحاذاة للشبكة' : 'Snap to Grid'}
            aria-pressed={project.snapToGrid}
            title={lang === 'ar' ? 'المحاذاة للشبكة' : 'Snap to Grid'}
            className={`hidden xl:flex items-center justify-center ${btnTouchClass} rounded-[8px] transition-colors shrink-0 touch-hit-44 ${
              project.snapToGrid
                ? 'bg-[var(--studio-violet-tint)] border border-[var(--studio-accent-border)] text-[var(--studio-violet-light)]'
                : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
          </button>
        )}

        {/* BPM 40-300 Control + Tap Tempo — NEVER HIDDEN */}
        <div
          ref={tapBoxRef}
          dir="ltr"
          className={`relative flex items-center bg-[var(--studio-well-bg)] border border-[var(--studio-border)] rounded-[8px] ${
            isUltraNarrowPortrait ? 'min-h-[40px]' : isTouchSized ? 'min-h-[44px]' : 'h-8'
          } px-0.5 sm:px-1 gap-0.5 shrink-0`}
        >
          <button
            type="button"
            onClick={() => onChangeBpm(Math.max(40, Math.round((project.bpm - 1) * 10) / 10))}
            aria-label="Decrease BPM"
            className="hidden xl:flex w-5 h-7 items-center justify-center text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] text-sm font-mono"
          >
            -
          </button>
          <NumericDraftInput
            min={40}
            max={300}
            allowDecimal={true}
            decimals={1}
            value={project.bpm}
            ariaLabel="BPM Tempo"
            testId="transport-bpm-input"
            onCommit={(nextBpm) => onChangeBpm(nextBpm)}
            className={`${isUltraNarrowPortrait ? 'w-7' : 'w-8 sm:w-11'} bg-transparent text-center font-mono text-[10.5px] sm:text-xs font-semibold text-[var(--studio-text-strong)] tabular-nums focus:outline-none`}
          />
          <span className="hidden xl:inline text-[10px] text-[var(--studio-text-muted)] font-mono pr-0.5">
            BPM
          </span>
          <button
            type="button"
            onClick={() => onChangeBpm(Math.min(300, Math.round((project.bpm + 1) * 10) / 10))}
            aria-label="Increase BPM"
            className="hidden xl:flex w-5 h-7 items-center justify-center text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] text-sm font-mono"
          >
            +
          </button>
          <button
            type="button"
            data-testid="transport-tap-tempo-btn"
            aria-label={lang === 'ar' ? 'نقر التيمبو' : 'Tap Tempo'}
            aria-expanded={tapPopoverOpen}
            onClick={() => {
              setVolumePopoverOpen(false);
              setOverflowOpen(false);
              setTapPopoverOpen(true);
              handleTapBeat();
            }}
            className={`px-1 sm:px-1.5 h-6 sm:h-6 rounded text-[9.5px] sm:text-[10px] font-bold uppercase tracking-tight border transition-colors touch-hit-44 ${
              tapPopoverOpen
                ? 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
                : 'bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            Tap
          </button>

          {tapPopoverOpen && (
            <div
              role="dialog"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              aria-label={lang === 'ar' ? 'نقر التيمبو' : 'Tap Tempo'}
              data-testid="transport-tap-popover"
              className="fixed sm:absolute top-[54px] sm:top-10 left-2 sm:left-0 z-50 w-[min(calc(100vw-16px),17.5rem)] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card shadow-2xl p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--studio-text-strong)] flex items-center gap-1.5">
                  <Hand className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                  <span>{lang === 'ar' ? 'نقر التيمبو (Tap)' : 'Tap Tempo'}</span>
                </span>
                <button
                  type="button"
                  aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                  onClick={() => setTapPopoverOpen(false)}
                  className="w-7 h-7 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] flex items-center justify-center text-[var(--studio-text-muted)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 bg-[var(--studio-well-bg)] border border-[var(--studio-border)] rounded-lg px-2.5 py-2">
                <span className="text-[11px] text-[var(--studio-text-secondary)]">
                  {lang === 'ar' ? 'التيمبو الحالي' : 'Project BPM'}
                </span>
                <span
                  dir="ltr"
                  data-testid="transport-tap-bpm-readout"
                  className="font-mono text-sm font-bold text-[var(--studio-teal-text)] tabular-nums"
                >
                  {tapBpmPreview ?? project.bpm} BPM
                </span>
              </div>

              <button
                type="button"
                data-testid="transport-tap-beat-btn"
                onClick={handleTapBeat}
                className="w-full min-h-[48px] rounded-xl bg-[var(--studio-teal)] hover:brightness-110 active:scale-[0.99] text-[var(--studio-teal-contrast)] text-xs font-extrabold flex items-center justify-center gap-2 transition-all"
              >
                <Hand className="w-4 h-4" />
                <span>
                  {lang === 'ar'
                    ? tapCount < 2
                      ? 'انقر مع الإيقاع (Tap)'
                      : `انقر للاستمرار (${tapCount})`
                    : tapCount < 2
                    ? 'Tap on the Beat'
                    : `Keep Tapping (${tapCount})`}
                </span>
              </button>

              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--studio-text-muted)]">
                <span>
                  {lang === 'ar'
                    ? 'المعدل يُحسب من آخر نقرات'
                    : 'Median interval (auto-resets after 2.2s)'}
                </span>
                <button
                  type="button"
                  data-testid="transport-tap-reset-btn"
                  onClick={() => {
                    tapTimesRef.current = [];
                    tapCommittedHistoryRef.current = false;
                    setTapCount(0);
                    setTapBpmPreview(null);
                  }}
                  className="px-2 py-1 rounded bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-strong)] font-medium shrink-0"
                >
                  {lang === 'ar' ? 'تصفير' : 'Reset'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Time Signature (xl+) */}
        <select
          aria-label="Time Signature"
          value={`${project.timeSignature[0]}/${project.timeSignature[1]}`}
          onChange={(e) => {
            const [n, d] = e.target.value.split('/').map(Number);
            onChangeTimeSig(n, d);
          }}
          className="hidden 2xl:block h-8 rounded-[8px] bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2 font-mono text-xs text-[var(--studio-text-strong)] tabular-nums focus:outline-none"
        >
          <option value="4/4">4/4</option>
          <option value="3/4">3/4</option>
          <option value="6/8">6/8</option>
          <option value="5/4">5/4</option>
        </select>

        {/* Prev Bar (lg+: visible on Large Tablet/Desktop; inside overflow on <=1023px) */}
        <button
          type="button"
          onClick={jumpPrevBar}
          aria-label={lang === 'ar' ? 'المازورة السابقة' : 'Previous Bar'}
          data-testid="transport-prev-bar-btn"
          className={`hidden lg:flex items-center justify-center ${btnTouchClass} rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] transition-colors shrink-0 touch-hit-44`}
        >
          <SkipBack className="w-3.5 h-3.5 fill-current" />
        </button>

        {/* Core Play/Pause · Record · Stop — NEVER HIDDEN */}
        <div className="flex items-center gap-[1px] sm:gap-1 shrink-0">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? t.pause : t.play}
            data-testid="transport-play-btn"
            className={`flex items-center justify-center ${
              isUltraNarrowPortrait
                ? 'min-w-[36px] min-h-[40px]'
                : isTouchSized
                ? 'min-w-[44px] min-h-[44px]'
                : isCompactLandscape
                ? 'w-8 h-8'
                : 'w-8 sm:w-9 h-8'
            } rounded-[8px] transition-colors whitespace-nowrap shrink-0 font-bold touch-hit-44 ${
              isPlaying
                ? 'bg-[var(--studio-play)] text-[var(--studio-teal-contrast)] shadow-[var(--studio-glow)]'
                : 'bg-[var(--studio-well-bg)] hover:bg-[var(--studio-play)] text-[var(--studio-play-text)] hover:text-[var(--studio-teal-contrast)] border border-[var(--studio-teal-border)]'
            }`}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
          </button>

          <button
            type="button"
            onClick={onToggleRecord}
            aria-label={t.record}
            data-testid="transport-record-btn"
            className={`flex items-center justify-center ${btnTouchClass} rounded-[8px] transition-colors shrink-0 touch-hit-44 ${
              isRecording
                ? 'bg-[var(--studio-rec)] text-[var(--studio-accent-contrast)] shadow-[var(--studio-glow)]'
                : 'bg-[var(--studio-well-bg)] hover:bg-[var(--studio-rec)] text-[var(--studio-rec-text)] hover:text-[var(--studio-accent-contrast)] border border-[var(--studio-rec)]/45'
            }`}
          >
            <Circle className="w-3.5 h-3.5 fill-current" />
          </button>

          <button
            type="button"
            onClick={onStop}
            aria-label={t.stop}
            data-testid="transport-stop-btn"
            className={`flex items-center justify-center ${btnTouchClass} rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text)] transition-colors shrink-0 touch-hit-44`}
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>

        {/* Next Bar (lg+) */}
        <button
          type="button"
          onClick={jumpNextBar}
          aria-label={lang === 'ar' ? 'المازورة التالية' : 'Next Bar'}
          data-testid="transport-next-bar-btn"
          className={`hidden lg:flex items-center justify-center ${btnTouchClass} rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] transition-colors shrink-0 touch-hit-44`}
        >
          <SkipForward className="w-3.5 h-3.5 fill-current" />
        </button>

        {/* Time Display (bars:beats:ticks + mm:ss + Bars/Beats labels) — NEVER HIDDEN */}
        <TransportClockAndMeter
          bpm={project.bpm}
          timeSignature={project.timeSignature}
          isPlaying={isPlaying}
          isRecording={isRecording}
          fallbackBeat={currentBeat}
          fallbackPeak={peakLevel}
          isTouchSized={isTouchSized}
          lang={lang}
        />

        {/* Loop & Metronome (lg+: visible on Large Tablet/Desktop; overflow on <=1023px) */}
        <button
          type="button"
          onClick={onToggleLoop}
          aria-label={t.loop}
          aria-pressed={project.loopEnabled}
          data-testid="transport-loop-btn"
          className={`hidden lg:flex items-center justify-center ${btnTouchClass} rounded-[8px] transition-colors shrink-0 touch-hit-44 ${
            project.loopEnabled
              ? 'bg-[var(--studio-secondary-tint)] text-[var(--studio-blue-text)] border border-[var(--studio-secondary-border)]'
              : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
          }`}
        >
          <Repeat className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleMetronome}
          aria-label={t.metronome}
          aria-pressed={project.metronomeEnabled}
          data-testid="transport-metronome-btn"
          className={`hidden lg:flex items-center justify-center ${btnTouchClass} rounded-[8px] transition-colors shrink-0 touch-hit-44 ${
            project.metronomeEnabled
              ? 'bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)] border border-[var(--studio-teal-border)]'
              : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
          }`}
        >
          <Timer className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Zone 3: Master Volume (Inline on xl+, Popover Button on < xl) + Projects + Export + Shortcuts + Overflow */}
      <div className="flex items-center gap-[1px] sm:gap-1 shrink-0">
        {/* Inline Master Volume (xl+) */}
        <div
          data-testid="transport-volume-inline"
          className="hidden xl:flex items-center gap-1.5 bg-[var(--studio-well-bg)] border border-[var(--studio-border)] rounded-[8px] px-2 h-8 shrink-0"
        >
          <button
            type="button"
            onClick={() => onChangeMasterVolume(project.masterVolume > 0.01 ? 0 : 0.92)}
            aria-label={lang === 'ar' ? 'كتم الصوت الرئيسي' : 'Toggle Master Mute'}
            data-testid="transport-mute-btn"
            className="text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]"
          >
            {project.masterVolume <= 0.01 ? (
              <VolumeX className="w-3.5 h-3.5 text-[var(--studio-rec-text)]" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.01}
            value={Math.min(1.5, project.masterVolume)}
            aria-label={lang === 'ar' ? 'مستوى الصوت الرئيسي' : 'Master Output Volume'}
            data-testid="transport-volume-slider"
            onChange={(e) => onChangeMasterVolume(Number(e.target.value))}
            className="studio-slider w-16 2xl:w-24"
          />
        </div>

        {/* Popover Master Volume Icon Button (< xl) */}
        <div ref={volumeBoxRef} className="relative xl:hidden shrink-0">
          <button
            type="button"
            onClick={() => {
              setOverflowOpen(false);
              setVolumePopoverOpen((v) => !v);
            }}
            aria-label={lang === 'ar' ? 'مستوى الصوت الرئيسي' : 'Master Output Volume'}
            aria-expanded={volumePopoverOpen}
            data-testid="transport-volume-btn"
            className={`flex items-center justify-center ${btnTouchClass} rounded-[8px] border transition-colors touch-hit-44 ${
              volumePopoverOpen
                ? 'studio-nav-active border-transparent'
                : 'bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border-[var(--studio-border)] text-[var(--studio-text)]'
            }`}
          >
            {project.masterVolume <= 0.01 ? (
              <VolumeX className="w-3.5 h-3.5 text-[var(--studio-rec-text)]" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
            )}
          </button>

          {volumePopoverOpen && (
            <div
              role="dialog"
              dir="ltr"
              aria-label={lang === 'ar' ? 'مستوى الصوت الرئيسي' : 'Master Volume'}
              data-testid="master-volume-popover"
              className="fixed top-[54px] right-2 sm:right-4 z-50 w-56 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card shadow-2xl p-3 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--studio-text-strong)]">
                <span dir="auto">{lang === 'ar' ? 'مستوى الصوت الرئيسي' : 'Master Volume'}</span>
                <span className="font-mono text-[11px] text-[var(--studio-teal-text)] tabular-nums">
                  {Math.round(project.masterVolume * 100)}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChangeMasterVolume(project.masterVolume > 0.01 ? 0 : 0.92)}
                  aria-label={lang === 'ar' ? 'كتم الصوت الرئيسي' : 'Toggle Master Mute'}
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] flex items-center justify-center shrink-0"
                >
                  {project.masterVolume <= 0.01 ? (
                    <VolumeX className="w-4 h-4 text-[var(--studio-rec-text)]" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-[var(--studio-violet-light)]" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={Math.min(1.5, project.masterVolume)}
                  aria-label={lang === 'ar' ? 'مستوى الصوت الرئيسي' : 'Master Output Volume'}
                  data-testid="transport-volume-popover-slider"
                  onChange={(e) => onChangeMasterVolume(Number(e.target.value))}
                  className="studio-slider flex-1"
                />
              </div>
            </div>
          )}
        </div>

        {!isCompactLandscape && !isPortraitMobile && <PWAInstallButton />}

        {/* Projects Button (lg+) */}
        <button
          type="button"
          onClick={onOpenProjects}
          aria-label={t.projects}
          className={`hidden lg:flex items-center justify-center gap-1.5 ${btnWideTouchClass} ${
            isCompactLandscape ? 'px-2' : 'px-2.5'
          } rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text)] whitespace-nowrap shrink-0 touch-hit-44`}
        >
          <FolderOpen className="w-3.5 h-3.5 text-[var(--studio-blue-text)]" />
          {!isCompactLandscape && <span dir="auto" className="hidden xl:inline">{t.projects}</span>}
        </button>

        {/* Export Button (sm+) */}
        <button
          type="button"
          onClick={onOpenExport}
          aria-label={t.export}
          data-testid="transport-export-btn"
          className={`hidden sm:flex items-center justify-center gap-1.5 ${btnWideTouchClass} ${
            isSmallLandscape ? 'px-2.5' : 'px-2.5 lg:px-3'
          } rounded-[8px] studio-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 transition-colors touch-hit-44`}
        >
          <Download className="w-3.5 h-3.5" />
          <span dir="auto" className="hidden lg:inline">
            {t.export}
          </span>
        </button>

        {/* Shortcuts Button (xl+) */}
        {onOpenShortcutsHelp && (
          <button
            type="button"
            onClick={onOpenShortcutsHelp}
            aria-label="Keyboard Shortcuts (? / F1)"
            title={
              lang === 'ar'
                ? `اختصارات الكيبورد والبيانو (? / F1) — أوكتاف C${qwertyOctave ?? 4}`
                : `Keyboard Shortcuts & MIDI Piano (? / F1) — Oct C${qwertyOctave ?? 4}`
            }
            data-testid="shortcuts-help-btn"
            className={`hidden xl:flex items-center justify-center gap-1 ${btnWideTouchClass} px-2 rounded-[8px] bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text)] transition-colors shrink-0 touch-hit-44`}
          >
            <Keyboard className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
            <span className="text-[10px] font-mono font-bold text-[var(--studio-text-secondary)]">
              ?
            </span>
          </button>
        )}

        {/* Overflow Popover (< xl): houses Prev, Next, Loop, Metronome on portrait mobile + Undo/Redo/Snap/Projects/Export/Shortcuts when hidden */}
        <div ref={overflowBoxRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setVolumePopoverOpen(false);
              setOverflowOpen((v) => !v);
            }}
            aria-label={lang === 'ar' ? 'المزيد من أدوات النقل' : 'More transport controls'}
            aria-expanded={overflowOpen}
            data-testid="transport-overflow-btn"
            className={`flex items-center justify-center ${btnTouchClass} rounded-[8px] border transition-colors touch-hit-44 ${
              overflowOpen
                ? 'studio-nav-active border-transparent'
                : 'bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border-[var(--studio-border)] text-[var(--studio-text)]'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {overflowOpen && (
            <div
              role="dialog"
              dir="ltr"
              aria-label={lang === 'ar' ? 'أدوات إضافية' : 'Transport Overflow Controls'}
              data-testid="transport-overflow-popover"
              className="fixed top-[54px] right-2 sm:right-4 z-50 w-[min(calc(100vw-16px),310px)] rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card shadow-2xl p-3 space-y-2.5"
            >
              {/* Least-used transport controls (Prev, Next, Loop, Metronome) when hidden below lg */}
              <div className="grid grid-cols-4 gap-1.5 lg:hidden">
                <button
                  type="button"
                  onClick={jumpPrevBar}
                  aria-label={lang === 'ar' ? 'المازورة السابقة' : 'Previous Bar'}
                  data-testid="overflow-prev-bar-btn"
                  className="min-h-[44px] rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text)] flex flex-col items-center justify-center gap-0.5 text-[10px]"
                >
                  <SkipBack className="w-3.5 h-3.5 fill-current" />
                  <span>{lang === 'ar' ? 'السابق' : 'Prev'}</span>
                </button>
                <button
                  type="button"
                  onClick={jumpNextBar}
                  aria-label={lang === 'ar' ? 'المازورة التالية' : 'Next Bar'}
                  data-testid="overflow-next-bar-btn"
                  className="min-h-[44px] rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text)] flex flex-col items-center justify-center gap-0.5 text-[10px]"
                >
                  <SkipForward className="w-3.5 h-3.5 fill-current" />
                  <span>{lang === 'ar' ? 'التالي' : 'Next'}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleLoop}
                  aria-label={t.loop}
                  aria-pressed={project.loopEnabled}
                  data-testid="overflow-loop-btn"
                  className={`min-h-[44px] rounded-lg border flex flex-col items-center justify-center gap-0.5 text-[10px] ${
                    project.loopEnabled
                      ? 'bg-[var(--studio-secondary-tint)] border-[var(--studio-secondary-border)] text-[var(--studio-blue-text)]'
                      : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>{t.loop}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleMetronome}
                  aria-label={t.metronome}
                  aria-pressed={project.metronomeEnabled}
                  data-testid="overflow-metronome-btn"
                  className={`min-h-[44px] rounded-lg border flex flex-col items-center justify-center gap-0.5 text-[10px] ${
                    project.metronomeEnabled
                      ? 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
                      : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'ميترونوم' : 'Click'}</span>
                </button>
              </div>

              {/* Undo / Redo / Snap / TimeSig */}
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  className="min-h-[44px] rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text)] text-[10px] font-medium flex flex-col items-center justify-center gap-0.5 disabled:opacity-35"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>{t.undo}</span>
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  className="min-h-[44px] rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text)] text-[10px] font-medium flex flex-col items-center justify-center gap-0.5 disabled:opacity-35"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                  <span>{t.redo}</span>
                </button>
                {onToggleSnap && (
                  <button
                    type="button"
                    onClick={onToggleSnap}
                    aria-pressed={project.snapToGrid}
                    className={`min-h-[44px] rounded-lg border text-[10px] font-medium flex flex-col items-center justify-center gap-0.5 ${
                      project.snapToGrid
                        ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)] text-[var(--studio-violet-light)]'
                        : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                    }`}
                  >
                    <Grid3X3 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'محاذاة' : 'Snap'}</span>
                  </button>
                )}
                <select
                  aria-label="Time Signature"
                  value={`${project.timeSignature[0]}/${project.timeSignature[1]}`}
                  onChange={(e) => {
                    const [n, d] = e.target.value.split('/').map(Number);
                    onChangeTimeSig(n, d);
                  }}
                  className="min-h-[44px] rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-1 font-mono text-xs text-center text-[var(--studio-text-strong)] tabular-nums"
                >
                  <option value="4/4">4/4</option>
                  <option value="3/4">3/4</option>
                  <option value="6/8">6/8</option>
                  <option value="5/4">5/4</option>
                </select>
              </div>

              {/* Projects & Export quick actions when hidden below lg / sm */}
              <div className="grid grid-cols-2 gap-1.5 lg:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setOverflowOpen(false);
                    onOpenProjects();
                  }}
                  className="min-h-[44px] px-2.5 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text)] flex items-center justify-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--studio-blue-text)]" />
                  <span>{t.projects}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOverflowOpen(false);
                    onOpenExport();
                  }}
                  className="min-h-[44px] px-2.5 rounded-lg studio-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 sm:hidden"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.export}</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="overflow-select-all-btn"
                onClick={() => {
                  setOverflowOpen(false);
                  onSelectAllClips();
                }}
                className="w-full min-h-[44px] px-3 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text)] flex items-center justify-center gap-1.5"
              >
                <ListChecks className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                <span>{lang === 'ar' ? 'تحديد كل الأصوات' : 'Select all clips'}</span>
              </button>

              {onOpenShortcutsHelp && (
                <button
                  type="button"
                  onClick={() => {
                    setOverflowOpen(false);
                    onOpenShortcutsHelp();
                  }}
                  className="w-full min-h-[44px] px-3 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text)] flex items-center justify-center gap-1.5"
                >
                  <Keyboard className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                  <span>
                    {lang === 'ar' ? 'اختصارات الكيبورد (? / F1)' : 'Keyboard Shortcuts (? / F1)'}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
});
