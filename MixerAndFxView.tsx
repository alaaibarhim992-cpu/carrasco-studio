import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Layers,
  Maximize2,
  Minimize2,
  PanelLeft,
  Plus,
  Power,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AIMixingPanel } from './AIMixMasterPanels';
import { DesktopMixerConsole } from './DesktopMixerConsole';
import { InsertRackDrawer, InsertRackTarget } from './InsertRackDrawer';
import { RotaryKnob } from './RotaryKnob';
import { AIMixReport } from '../core/ai/types';
import { MeterSnapshot } from '../core/audioEngine';
import { useLiveMeters } from '../core/useAudioTelemetry';
import { normalizeProjectState } from '../core/dsp';
import {
  getEnabledInsertCount,
  isChainAllBypassed,
  moveInsertStep,
  reorderEffectChain,
  shouldShowInsertCpuHint,
  toggleBypassAllEffects,
} from '../core/effectChainLogic';
import { useViewportOrientation } from '../hooks/useViewportOrientation';
import {
  faderRatioToGain,
  formatMixerDb,
  formatPanLabel,
  gainToFaderRatio,
  groupTracksForMixer,
  MIXER_BUS_META,
  MIXER_BUS_ORDER,
  MIXER_CLIP_THRESHOLD,
  MIXER_MAX_GAIN,
  PeakHoldTrackerState,
  stepPeakHoldTracker,
} from '../core/mixerLogic';
import {
  BusId,
  EffectInstance,
  Language,
  ProjectState,
  Track,
  UserPresetRecord,
} from '../core/types';
import { hexToRgba, readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';

const LIGHT_GROUP_TEXT_COLORS: Record<string, string> = {
  drums: '#0F766E',
  vocals: '#C2410C',
  guitars: '#15803D',
  fx: '#A21CAF',
  music: '#1D4ED8',
  master: '#6D28D9',
};

export interface MixerAndFxViewProps {
  project: ProjectState;
  meters?: MeterSnapshot;
  isPlaying?: boolean;
  userPresets: UserPresetRecord[];
  lang: Language;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateProject: (patch: Partial<ProjectState>, recordHistory?: boolean) => void;
  onUpdateMasterVolume: (vol: number) => void;
  onUpdateMasterEffects: (effects: EffectInstance[]) => void;
  onOpenPlugin: (target: 'track' | 'bus' | 'master', trackId: string | null, fxId: string) => void;
  onSaveUserPreset: (
    name: string,
    kind: 'effects' | 'master' | 'vocal',
    effects: EffectInstance[]
  ) => void;
  initialShowAiMixer?: boolean;
  isRecording?: boolean;
  onApplyAiMixReport?: (report: AIMixReport) => void;
  onNotifyWithUndo?: (message: string) => void;
}

/* -------------------------------------------------------------------------- */
/* Compact Strip Mini Rotary Knob (30px row height, double-click resets)       */
/* -------------------------------------------------------------------------- */

interface MiniKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  bipolar?: boolean;
  color: string;
  displayText: string;
  ariaLabel: string;
  testId?: string;
  onChange: (val: number) => void;
}

const MiniStripKnob: React.FC<MiniKnobProps> = ({
  label,
  value,
  min,
  max,
  defaultValue,
  bipolar = false,
  color,
  displayText,
  ariaLabel,
  testId,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const span = Math.max(0.0001, max - min);
  const clamped = Math.max(min, Math.min(max, Number.isFinite(value) ? value : defaultValue));
  const norm = (clamped - min) / span;
  const angle = -135 + norm * 270;
  const rad = ((angle - 90) * Math.PI) / 180;
  const r = 5.2;
  const cx = 7;
  const cy = 7;
  const x2 = cx + (r - 1.2) * Math.cos(rad);
  const y2 = cy + (r - 1.2) * Math.sin(rad);

  const zeroAngle = bipolar ? -135 + ((0 - min) / span) * 270 : -135;
  const startA = Math.min(zeroAngle, angle);
  const endA = Math.max(zeroAngle, angle);
  const arcPt = (a: number) => {
    const ar = ((a - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(ar), y: cy + r * Math.sin(ar) };
  };
  const sPt = arcPt(startA);
  const ePt = arcPt(endA);
  const largeArc = Math.abs(endA - startA) > 180 ? 1 : 0;
  const hasArc = Math.abs(endA - startA) > 1;
  const arcPath = hasArc
    ? `M ${sPt.x.toFixed(1)} ${sPt.y.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${ePt.x.toFixed(1)} ${ePt.y.toFixed(1)}`
    : '';

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(clamped.toFixed(2))}
      data-testid={testId}
      title={`${ariaLabel}: ${displayText} (Drag vertically · Double-click resets)`}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onChange(defaultValue);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        dragRef.current = { startY: e.clientY, startVal: clamped };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        const dy = dragRef.current.startY - e.clientY;
        const next = Math.max(min, Math.min(max, dragRef.current.startVal + (dy / 90) * span));
        onChange(Number(next.toFixed(2)));
      }}
      onPointerUp={(e) => {
        dragRef.current = null;
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
      }}
      onKeyDown={(e) => {
        const step = span / 20;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          onChange(Number(Math.min(max, clamped + step).toFixed(2)));
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          onChange(Number(Math.max(min, clamped - step).toFixed(2)));
        } else if (e.key === 'Home') {
          e.preventDefault();
          onChange(defaultValue);
        }
      }}
      className="relative flex-1 min-w-0 flex items-center justify-center gap-[1.5px] cursor-ns-resize touch-none select-none py-[1px] rounded hover:bg-[var(--studio-elevated)] overflow-hidden"
    >
      <svg width="14" height="14" viewBox="0 0 14 14" className="shrink-0">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--studio-knob-track)" strokeWidth="1.7" />
        <circle cx={cx} cy={cy} r={r - 1.8} fill="var(--studio-knob-fill)" stroke="var(--studio-knob-track)" strokeWidth="0.5" />
        {hasArc && (
          <path d={arcPath} fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
        )}
        <line
          x1={cx}
          y1={cy}
          x2={x2}
          y2={y2}
          stroke="var(--studio-knob-needle)"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
      <div className="flex flex-col leading-none min-w-0 overflow-hidden">
        <span className="text-[6.5px] font-bold text-[var(--studio-text-muted)] tracking-tighter">{label}</span>
        <span className="text-[7px] font-mono text-[var(--studio-text)] tabular-nums whitespace-nowrap">
          {displayText}
        </span>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Console Fader + dB Scale + Peak Hold Meter + Latching Clip LED             */
/* -------------------------------------------------------------------------- */

interface ChannelMeterTrackProps {
  peak: number;
  peakHold: number;
  clipped: boolean;
  onClearClip: () => void;
  clipTestId: string;
  meterTestId: string;
  large?: boolean;
}

const VerticalPeakMeter: React.FC<ChannelMeterTrackProps> = ({
  peak,
  peakHold,
  clipped,
  onClearClip,
  clipTestId,
  meterTestId,
  large = false,
}) => {
  const normPeak = Math.max(0, Math.min(1, gainToFaderRatio(peak)));
  const normHold = Math.max(0, Math.min(1, gainToFaderRatio(peakHold)));

  return (
    <div className="h-full flex flex-col items-center gap-0.5 shrink-0">
      <button
        type="button"
        data-testid={clipTestId}
        data-clipped={clipped ? 'true' : 'false'}
        onClick={(e) => {
          e.stopPropagation();
          onClearClip();
        }}
        title={clipped ? 'Clipped (> 0 dBFS) — Click to reset' : 'Peak Safe'}
        aria-label={`Clip indicator ${clipped ? 'clipped, click to reset' : 'safe'}`}
        className={`relative ${
          large ? 'w-4 h-3.5 text-[7px]' : 'w-3 h-2.5 text-[6px]'
        } rounded-[2px] border flex items-center justify-center font-mono font-bold transition-colors ${
          clipped
            ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)] text-white shadow-[0_0_8px_var(--studio-rec)]'
            : 'bg-[var(--studio-bg)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
        }`}
      >
        {large ? 'CLIP' : ''}
      </button>

      <div
        className={`relative flex-1 ${
          large ? 'w-3.5' : 'w-2'
        } bg-[var(--studio-canvas-bg)] border border-[var(--studio-border)] rounded-[3px] overflow-hidden flex flex-col justify-end`}
      >
        <div
          data-testid={meterTestId}
          data-peak={peak.toFixed(3)}
          className="w-full transition-all duration-75"
          style={{
            height: `${(normPeak * 100).toFixed(1)}%`,
            background:
              peak >= MIXER_CLIP_THRESHOLD
                ? 'var(--studio-meter-high)'
                : 'var(--studio-meter-grad)',
          }}
        />
        {normHold > 0.01 && (
          <div
            data-testid={`${meterTestId}-hold`}
            className="absolute left-0 right-0 h-[2px] bg-[var(--studio-text-strong)] pointer-events-none"
            style={{ bottom: `calc(${(normHold * 100).toFixed(1)}% - 1px)` }}
          />
        )}
      </div>
    </div>
  );
};

interface ConsoleFaderUnitProps {
  label: string;
  value: number; // linear gain 0..MIXER_MAX_GAIN (1.0 = 0 dB)
  color: string;
  peak: number;
  peakR?: number;
  tracker: PeakHoldTrackerState;
  trackerR?: PeakHoldTrackerState;
  muted?: boolean;
  onClearClip: () => void;
  onChange: (val: number) => void;
  sliderTestId: string;
  clipTestId: string;
  meterTestId: string;
  large?: boolean;
}

const ConsoleFaderUnit: React.FC<ConsoleFaderUnitProps> = ({
  label,
  value,
  color,
  peak,
  peakR,
  tracker,
  trackerR,
  muted,
  onClearClip,
  onChange,
  sliderTestId,
  clipTestId,
  meterTestId,
  large = false,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const ratio = gainToFaderRatio(value);
  const unityRatio = gainToFaderRatio(1.0); // 0.80

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const r = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    onChange(faderRatioToGain(r));
  };

  return (
    <div
      dir="ltr"
      className={`flex-1 flex flex-col bg-[var(--studio-bg)] border-t border-[var(--studio-border)] ${
        large ? 'min-h-[168px] p-2.5 gap-1.5' : 'min-h-[136px] px-1 py-0.5 gap-0.5'
      }`}
    >
      <div className="flex-1 min-h-0 flex items-stretch justify-center gap-1">
        {/* dB Scale Ticks (+6 / 0 / -12 / -∞) */}
        <div
          dir="ltr"
          className={`flex flex-col justify-between text-right font-mono select-none text-[var(--studio-text-muted)] ${
            large ? 'text-[10px] w-7' : 'text-[8px] w-[18px]'
          } leading-none py-0.5`}
        >
          <span className="text-[var(--studio-rec-text)]">+6</span>
          <span className="text-[var(--studio-teal-text)] font-bold">0</span>
          <span>-12</span>
          <span>-∞</span>
        </div>

        {/* Interactive dB-Tapered Vertical Fader */}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          data-testid={sliderTestId}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Number(MIXER_MAX_GAIN.toFixed(3))}
          aria-valuenow={Number(value.toFixed(3))}
          title={`${label}: ${formatMixerDb(value)} (Drag fader · Double-click resets to 0.0 dB)`}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onChange(1.0);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            draggingRef.current = true;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            updateFromClientY(e.clientY);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            updateFromClientY(e.clientY);
          }}
          onPointerUp={(e) => {
            draggingRef.current = false;
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
              e.preventDefault();
              onChange(faderRatioToGain(Math.min(1, ratio + 0.04)));
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
              e.preventDefault();
              onChange(faderRatioToGain(Math.max(0, ratio - 0.04)));
            } else if (e.key === 'Home') {
              e.preventDefault();
              onChange(1.0);
            }
          }}
          className={`relative ${
            large ? 'w-11' : 'w-[28px]'
          } h-full bg-[var(--studio-surface)] border border-[var(--studio-border)] rounded-[4px] cursor-ns-resize touch-none flex items-end justify-center select-none`}
        >
          {/* Unity 0 dB hairline */}
          <div
            className="absolute left-0 right-0 h-[1px] bg-[var(--studio-teal)]/60 pointer-events-none"
            style={{ bottom: `${(unityRatio * 100).toFixed(1)}%` }}
          />
          {/* Fader level fill */}
          <div
            className="w-1.5 rounded-b-[2px] transition-[height] duration-75"
            style={{
              height: `${(ratio * 100).toFixed(1)}%`,
              backgroundColor: muted ? 'var(--studio-text-muted)' : color,
            }}
          />
          {/* Tactile Console Fader Cap */}
          <div
            className={`studio-fader-cap absolute left-0.5 right-0.5 ${
              large ? 'h-4' : 'h-2.5'
            } rounded-[2px] shadow-md pointer-events-none flex items-center justify-center`}
            style={{ bottom: `calc(${(ratio * 100).toFixed(1)}% - ${large ? 8 : 5}px)` }}
          >
            <div className="w-full h-[1px] bg-[var(--studio-fader-cap-line)] opacity-80" />
          </div>
        </div>

        {/* Peak Meter(s) with Peak Hold & Clipping LED */}
        <VerticalPeakMeter
          peak={peak}
          peakHold={tracker.peakHold}
          clipped={tracker.clipped}
          onClearClip={onClearClip}
          clipTestId={clipTestId}
          meterTestId={meterTestId}
          large={large}
        />
        {typeof peakR === 'number' && trackerR && (
          <VerticalPeakMeter
            peak={peakR}
            peakHold={trackerR.peakHold}
            clipped={trackerR.clipped}
            onClearClip={onClearClip}
            clipTestId={`${clipTestId}-r`}
            meterTestId={`${meterTestId}-r`}
            large={large}
          />
        )}
      </div>

      {/* Live Numeric dB Readout (strictly LTR) */}
      <div
        dir="ltr"
        data-testid={`${sliderTestId}-db`}
        className="text-center font-mono text-[9px] leading-none text-[var(--studio-text-secondary)] tabular-nums pt-0.5"
      >
        {formatMixerDb(value, large)}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Compact Mobile FX Button + Count Badge (Replaces 3 Fixed Insert Slots)     */
/* -------------------------------------------------------------------------- */

interface CompactFxRackButtonProps {
  effects: EffectInstance[];
  targetKey: string;
  label: string;
  onOpenRack: () => void;
}

const CompactFxRackButton: React.FC<CompactFxRackButtonProps> = ({
  effects,
  targetKey,
  label,
  onOpenRack,
}) => {
  const enabledCount = getEnabledInsertCount(effects);
  const totalCount = effects.length;
  const hasActive = enabledCount >= 1;

  return (
    <div className="w-full px-1 py-1 border-b border-[var(--studio-border)] bg-[var(--studio-bg)] shrink-0">
      <button
        type="button"
        data-testid={`fx-rack-btn-${targetKey}`}
        data-enabled-count={enabledCount}
        data-total-count={totalCount}
        aria-label={`FX Rack for ${label} (${enabledCount} active of ${totalCount})`}
        onClick={(e) => {
          e.stopPropagation();
          onOpenRack();
        }}
        className={`w-full h-6 px-1.5 rounded-[5px] border text-[9px] font-mono font-bold flex items-center justify-between gap-1 transition-all ${
          hasActive
            ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)] text-[var(--studio-text-strong)] shadow-[0_0_8px_var(--studio-accent-glow)]'
            : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
        }`}
        title={`Open Insert FX Rack (${enabledCount} active / ${totalCount} total)`}
      >
        <span className="flex items-center gap-0.5 min-w-0">
          <Sliders className="w-2.5 h-2.5 shrink-0" />
          <span>FX</span>
        </span>
        <span
          dir="ltr"
          className={`px-1 py-[1px] rounded text-[8.5px] leading-none tabular-nums ${
            hasActive
              ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
              : 'bg-[var(--studio-surface)] text-[var(--studio-text-muted)] border border-[var(--studio-border)]'
          }`}
        >
          {totalCount}
        </span>
      </button>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Main Mixer & FX View (Batch 3 Spec)                                        */
/* -------------------------------------------------------------------------- */

export const MixerAndFxView: React.FC<MixerAndFxViewProps> = React.memo(({
  project: rawProject,
  meters: metersProp,
  isPlaying = false,
  lang,
  onSelectTrack,
  onUpdateTrack,
  onUpdateProject,
  onUpdateMasterVolume,
  onUpdateMasterEffects,
  onOpenPlugin,
  initialShowAiMixer = false,
  isRecording = false,
  onApplyAiMixReport,
  onNotifyWithUndo,
}) => {
  const liveMeters = useLiveMeters('mixer', isPlaying, isRecording, 240, metersProp === undefined);
  const meters = metersProp ?? liveMeters;
  const project = useMemo(() => normalizeProjectState(rawProject), [rawProject]);
  const viewport = useViewportOrientation();
  const isDesktopConsole = viewport.layoutMode === 'desktop' && viewport.width >= 900;
  const theme = useStudioThemeSignal();
  const palette = useMemo(() => readStudioCanvasPalette(), [theme]);
  const tracksRef = useRef(project.tracks);
  tracksRef.current = project.tracks;

  // Batch 3 View States
  const [viewMode, setViewMode] = useState<'channels' | 'buses'>('channels');
  const [showSpectrum, setShowSpectrum] = useState(false);
  const [spectrumSource, setSpectrumSource] = useState<'selected' | 'master'>('selected');
  const [busDrawerOpen, setBusDrawerOpen] = useState(false); // closed by default per spec
  const [drawerBusId, setDrawerBusId] = useState<BusId>('drums');
  const [fullScreenMode, setFullScreenMode] = useState(false);
  const [showAiMixer, setShowAiMixer] = useState(initialShowAiMixer);
  const [insertRackTarget, setInsertRackTarget] = useState<InsertRackTarget | null>(null);
  const fsRememberedBypassRef = useRef<Map<string, Set<string>>>(new Map());

  const spectrumCanvasRef = useRef<HTMLCanvasElement>(null);
  const fullScreenSpectrumRef = useRef<HTMLCanvasElement>(null);

  // Peak Hold + Latching Clip LED trackers (keyed by trackId, bus:<id>, send:reverb, send:delay, masterL, masterR)
  const peakTrackersRef = useRef<Record<string, PeakHoldTrackerState>>({});
  const [, setPeakClearTick] = useState(0);

  useEffect(() => {
    if (initialShowAiMixer) setShowAiMixer(true);
  }, [initialShowAiMixer]);

  const selectedTrack =
    project.tracks.find((t) => t.id === project.selectedTrackId) ?? project.tracks[0];

  // Advance Peak Hold & Latching Clip LEDs in a single pass with zero extra useEffect/setState render
  useMemo(() => {
    const next = { ...peakTrackersRef.current };
    for (const tr of project.tracks) {
      const pk = meters.trackPeaks[tr.id] ?? 0;
      next[tr.id] = stepPeakHoldTracker(next[tr.id], pk);
    }
    for (const bid of MIXER_BUS_ORDER) {
      const bpk = meters.busPeaks[bid] ?? 0;
      next[`bus:${bid}`] = stepPeakHoldTracker(next[`bus:${bid}`], bpk);
    }
    next['send:reverb'] = stepPeakHoldTracker(next['send:reverb'], meters.sendPeaks?.reverb ?? 0);
    next['send:delay'] = stepPeakHoldTracker(next['send:delay'], meters.sendPeaks?.delay ?? 0);
    next['masterL'] = stepPeakHoldTracker(next['masterL'], meters.peakL);
    next['masterR'] = stepPeakHoldTracker(next['masterR'], meters.peakR);
    peakTrackersRef.current = next;
    return next;
  }, [meters, project.tracks]);

  const clearClipIndicator = useCallback((...keys: string[]) => {
    const next = { ...peakTrackersRef.current };
    for (const k of keys) {
      next[k] = {
        peakHold: next[k]?.peakHold ?? 0,
        holdFramesLeft: next[k]?.holdFramesLeft ?? 0,
        clipped: false,
      };
    }
    peakTrackersRef.current = next;
    setPeakClearTick((n) => (n + 1) % 10000);
  }, []);

  const getTracker = (key: string): PeakHoldTrackerState =>
    peakTrackersRef.current[key] ?? { peakHold: 0, holdFramesLeft: 0, clipped: false };

  // Draw live Spectrum Analyzer canvas (Reference Image 1 gradient style: #7C3AED -> #3B82F6 -> #14D8C0)
  const paintSpectrumCanvas = useCallback(
    (canvas: HTMLCanvasElement | null, bins: Uint8Array) => {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      const palette = readStudioCanvasPalette();

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = palette.canvasBg;
      ctx.fillRect(0, 0, w, h);

      // Horizontal & Vertical frequency guide lines
      ctx.strokeStyle = palette.canvasGrid;
      ctx.lineWidth = 1;
      [0.25, 0.5, 0.75].forEach((ry) => {
        ctx.beginPath();
        ctx.moveTo(0, h * ry);
        ctx.lineTo(w, h * ry);
        ctx.stroke();
      });
      [0.16, 0.34, 0.52, 0.7, 0.86].forEach((rx) => {
        ctx.beginPath();
        ctx.moveTo(w * rx, 0);
        ctx.lineTo(w * rx, h);
        ctx.stroke();
      });

      const count = Math.min(48, bins.length || 48);
      const gradFill = ctx.createLinearGradient(0, 0, w, 0);
      gradFill.addColorStop(0, hexToRgba(palette.teal, 0.42));
      gradFill.addColorStop(0.5, hexToRgba(palette.blue, 0.38));
      gradFill.addColorStop(1, hexToRgba(palette.violet, 0.45));

      const gradStroke = ctx.createLinearGradient(0, 0, w, 0);
      gradStroke.addColorStop(0, palette.teal);
      gradStroke.addColorStop(0.5, palette.blue);
      gradStroke.addColorStop(1, palette.violet);

      // Smooth curve over real FFT bins
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < count; i++) {
        const val = (bins[i] ?? 0) / 255;
        const x = (i / Math.max(1, count - 1)) * w;
        const y = h - Math.max(2, val * (h - 10)) - 2;
        if (i === 0) {
          ctx.lineTo(x, y);
        } else {
          const prevX = ((i - 1) / Math.max(1, count - 1)) * w;
          const prevVal = (bins[i - 1] ?? 0) / 255;
          const prevY = h - Math.max(2, prevVal * (h - 10)) - 2;
          ctx.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2);
        }
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = gradFill;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const val = (bins[i] ?? 0) / 255;
        const x = (i / Math.max(1, count - 1)) * w;
        const y = h - Math.max(2, val * (h - 10)) - 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = gradStroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    },
    []
  );

  useEffect(() => {
    if (showSpectrum) {
      const bins =
        spectrumSource === 'master'
          ? meters.spectrum
          : (selectedTrack && meters.trackSpectra[selectedTrack.id]) || meters.spectrum;
      paintSpectrumCanvas(spectrumCanvasRef.current, bins);
    }
    if (fullScreenMode && selectedTrack) {
      const chBins = meters.trackSpectra[selectedTrack.id] ?? meters.spectrum;
      paintSpectrumCanvas(fullScreenSpectrumRef.current, chBins);
    }
  }, [showSpectrum, fullScreenMode, spectrumSource, meters, selectedTrack, paintSpectrumCanvas, theme]);

  const trackGroups = useMemo(() => groupTracksForMixer(project.tracks), [project.tracks]);

  // Helpers to mutate Insert Chains cleanly for Track / Bus / Master
  const getTargetEffects = (target: InsertRackTarget): EffectInstance[] => {
    if (target.kind === 'master') return project.masterEffects;
    if (target.kind === 'bus') return project.busEffects?.[target.busId ?? (target.id as BusId)] ?? [];
    return project.tracks.find((t) => t.id === target.id)?.effects ?? [];
  };

  const setTargetEffects = (target: InsertRackTarget, nextChain: EffectInstance[]) => {
    if (target.kind === 'master') {
      onUpdateMasterEffects(nextChain);
    } else if (target.kind === 'bus') {
      const bid = target.busId ?? (target.id as BusId);
      onUpdateProject({
        busEffects: {
          ...project.busEffects!,
          [bid]: nextChain,
        },
      });
    } else {
      onUpdateTrack(target.id, { effects: nextChain });
    }
  };

  const handleToggleCollapseGroup = (busId: BusId) => {
    const prev = Boolean(project.collapsedBusGroups?.[busId]);
    onUpdateProject(
      {
        collapsedBusGroups: {
          ...(project.collapsedBusGroups ?? {}),
          [busId]: !prev,
        },
      },
      false
    );
  };

  const drawerTracks = useMemo(
    () => project.tracks.filter((t) => t.busTarget === drawerBusId),
    [project.tracks, drawerBusId]
  );

  const activeRackEffects = insertRackTarget ? getTargetEffects(insertRackTarget) : [];

  return (
    <div
      dir="ltr"
      data-testid="mixer-view"
      className="flex-1 h-full min-h-0 flex flex-col bg-[var(--studio-bg)] text-[var(--studio-text)] overflow-hidden select-none relative"
    >
      {/* 1. Mixer Top Bar (32px exact height) */}
      <div
        data-testid="mixer-top-bar"
        className="h-8 shrink-0 px-2 bg-[var(--studio-surface)] border-b border-[var(--studio-border)] flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto no-scrollbar">
          {/* Channels / Buses Toggle */}
          <div className="h-6 rounded-[6px] bg-[var(--studio-bg)] border border-[var(--studio-border)] p-0.5 flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              data-testid="mixer-mode-channels"
              onClick={() => {
                setViewMode('channels');
                setFullScreenMode(false);
              }}
              className={`h-5 px-2.5 rounded-[4px] text-[10px] font-bold whitespace-nowrap touch-hit-44 transition-colors ${
                viewMode === 'channels' && !fullScreenMode
                  ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                  : 'text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              Channels
            </button>
            <button
              type="button"
              data-testid="mixer-mode-buses"
              onClick={() => {
                setViewMode('buses');
                setFullScreenMode(false);
              }}
              className={`h-5 px-2.5 rounded-[4px] text-[10px] font-bold whitespace-nowrap touch-hit-44 transition-colors ${
                viewMode === 'buses' && !fullScreenMode
                  ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                  : 'text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              Buses
            </button>
          </div>

          <button
            type="button"
            data-testid="mixer-btn-spectrum"
            aria-pressed={showSpectrum}
            onClick={() => setShowSpectrum((s) => !s)}
            className={`h-6 px-2.5 rounded-[6px] border text-[10px] font-bold shrink-0 whitespace-nowrap flex items-center gap-1 touch-hit-44 transition-colors ${
              showSpectrum
                ? 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            <Activity className="w-3 h-3 shrink-0" />
            <span>Spectrum</span>
          </button>

          <button
            type="button"
            data-testid="mixer-btn-bus-controls"
            aria-pressed={busDrawerOpen}
            onClick={() => setBusDrawerOpen((o) => !o)}
            className={`h-6 px-2.5 rounded-[6px] border text-[10px] font-bold shrink-0 whitespace-nowrap flex items-center gap-1 touch-hit-44 transition-colors ${
              busDrawerOpen
                ? 'bg-[var(--studio-secondary-tint)] border-[var(--studio-secondary-border)] text-[var(--studio-blue-text)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            <PanelLeft className="w-3 h-3 shrink-0" />
            <span>Bus Controls</span>
          </button>

          <button
            type="button"
            data-testid="mixer-btn-fullscreen"
            aria-pressed={fullScreenMode}
            onClick={() => setFullScreenMode((f) => !f)}
            className={`h-6 px-2.5 rounded-[6px] border text-[10px] font-bold shrink-0 whitespace-nowrap flex items-center gap-1 touch-hit-44 transition-colors ${
              fullScreenMode
                ? 'bg-[var(--studio-accent)] border-[var(--studio-accent-ring)] text-[var(--studio-accent-contrast)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            {fullScreenMode ? <Minimize2 className="w-3 h-3 shrink-0" /> : <Maximize2 className="w-3 h-3 shrink-0" />}
            <span>Full Screen</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            dir="ltr"
            className="hidden sm:inline font-mono text-[10px] text-[var(--studio-text-muted)] tabular-nums"
          >
            {project.tracks.length} CH · {meters.lufs <= -59.5 ? 'No signal' : `${meters.lufs.toFixed(1)} LUFS`}
          </span>
          <button
            type="button"
            data-testid="toggle-ai-mixing-btn"
            onClick={() => setShowAiMixer((v) => !v)}
            className={`h-6 px-2 rounded-[6px] border text-[10px] font-bold flex items-center gap-1 touch-hit-44 ${
              showAiMixer
                ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            <Sparkles className="w-3 h-3 text-[var(--studio-teal-text)]" />
            <span dir="auto">{lang === 'ar' ? 'AI مكس' : 'AI Mix'}</span>
          </button>
        </div>
      </div>

      {/* Optional AI Mixing Engineer Drawer */}
      {showAiMixer && (
        <div className="shrink-0 max-h-[240px] overflow-y-auto studio-scroll border-b border-[var(--studio-border)] bg-[var(--studio-bg)] p-2 z-30">
          <AIMixingPanel
            project={project}
            lang={lang}
            meters={meters}
            onSelectTrack={onSelectTrack}
            onUpdateTrack={onUpdateTrack}
            onApplyMixReport={(report) => onApplyAiMixReport?.(report)}
          />
        </div>
      )}

      {/* 2. Collapsible Live Spectrum Analyzer (Ref #1 Mixdown Ribbon) */}
      {showSpectrum && !fullScreenMode && (
        <div
          data-testid="mixer-spectrum-panel"
          className="shrink-0 h-[108px] bg-[var(--studio-well-bg)] border-b border-[var(--studio-border)] px-2.5 py-1.5 flex flex-col gap-1"
        >
          <div className="flex items-center justify-between text-[10px] font-mono">
            <div className="flex items-center gap-2">
              <span className="text-[var(--studio-teal-text)] font-bold">SPECTRUM</span>
              <button
                type="button"
                onClick={() => setSpectrumSource('selected')}
                className={`px-1.5 py-0.5 rounded text-[9px] border ${
                  spectrumSource === 'selected'
                    ? 'bg-[var(--studio-accent)] border-[var(--studio-violet)] text-[var(--studio-accent-contrast)]'
                    : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                }`}
              >
                {selectedTrack?.name ?? 'Track'}
              </button>
              <button
                type="button"
                onClick={() => setSpectrumSource('master')}
                className={`px-1.5 py-0.5 rounded text-[9px] border ${
                  spectrumSource === 'master'
                    ? 'bg-[var(--studio-secondary)] border-[var(--studio-blue)] text-white'
                    : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                }`}
              >
                Master
              </button>
            </div>
            <div dir="ltr" className="flex items-center gap-3 text-[9px] text-[var(--studio-text-muted)] tabular-nums">
              <span>{meters.lufs <= -59.5 ? 'No signal' : `LUFS ${meters.lufs.toFixed(1)}`}</span>
              <span>{meters.rmsDb <= -59.5 ? 'No signal' : `RMS ${meters.rmsDb.toFixed(1)} dB`}</span>
              <span>20Hz – 24kHz</span>
            </div>
          </div>
          <canvas
            ref={spectrumCanvasRef}
            width={640}
            height={72}
            data-testid="mixer-spectrum-canvas"
            className="w-full flex-1 min-h-0 rounded border border-[var(--studio-border)]"
          />
        </div>
      )}

      {/* 3. Main Mixer Workspace Row (Left Bus Controls Drawer + Center Console + Pinned Master OR Full Screen) */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Left Bus Controls Drawer (Ref #1, closed by default) */}
        {busDrawerOpen && !fullScreenMode && (
          <aside
            data-testid="mixer-bus-controls-drawer"
            aria-label="Bus Controls Drawer"
            className="w-[244px] sm:w-[272px] shrink-0 h-full bg-[var(--studio-surface)] border-r border-[var(--studio-border)] flex flex-col overflow-hidden z-20"
          >
            <div className="px-2 py-1.5 border-b border-[var(--studio-border)] flex items-center justify-between">
              <span className="text-[10px] font-bold tracking-wide text-[var(--studio-text-strong)] flex items-center gap-1.5">
                <Layers className="w-3 h-3 text-[var(--studio-teal-text)]" />
                <span>Bus Controls | {MIXER_BUS_META[drawerBusId].shortLabel}</span>
              </span>
              <button
                type="button"
                aria-label="Close Bus Controls Drawer"
                onClick={() => setBusDrawerOpen(false)}
                className="w-6 h-6 rounded hover:bg-[var(--studio-elevated)] flex items-center justify-center text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Bus selector pills */}
            <div className="px-2 py-1 border-b border-[var(--studio-border)] flex items-center gap-1 overflow-x-auto no-scrollbar">
              {MIXER_BUS_ORDER.map((bid) => {
                const meta = MIXER_BUS_META[bid];
                const active = drawerBusId === bid;
                return (
                  <button
                    key={bid}
                    type="button"
                    data-testid={`bus-drawer-tab-${bid}`}
                    onClick={() => setDrawerBusId(bid)}
                    className={`h-5 px-2 rounded text-[9px] font-bold border shrink-0 flex items-center gap-1 ${
                      active
                        ? 'text-[var(--studio-text-strong)] bg-[var(--studio-elevated)]'
                        : 'text-[var(--studio-text-muted)] bg-[var(--studio-bg)] border-[var(--studio-border)]'
                    }`}
                    style={active ? { borderColor: meta.accentColor } : undefined}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: meta.accentColor }}
                    />
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Bus Fader + Child Channel Faders */}
            <div className="flex-1 min-h-0 flex items-stretch gap-1 p-1.5 overflow-x-auto no-scrollbar bg-[var(--studio-bg)]">
              {/* Bus Master Mini Strip */}
              {(() => {
                const meta = MIXER_BUS_META[drawerBusId];
                const busVol = project.busVolumes![drawerBusId];
                const busMuted = project.busMutes![drawerBusId];
                const busSolo = project.busSolos![drawerBusId];
                return (
                  <div className="w-[54px] shrink-0 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] flex flex-col overflow-hidden">
                    <div className="h-1" style={{ backgroundColor: meta.accentColor }} />
                    <div className="px-1 py-0.5 text-[9px] font-bold text-center text-[var(--studio-text-strong)] truncate">
                      Bus
                    </div>
                    <div className="px-0.5 pb-1 flex gap-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateProject(
                            { busMutes: { ...project.busMutes!, [drawerBusId]: !busMuted } },
                            false
                          )
                        }
                        className={`flex-1 h-5 rounded text-[8px] font-bold ${
                          busMuted ? 'bg-[var(--studio-rec)] text-white' : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        M
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateProject(
                            { busSolos: { ...project.busSolos!, [drawerBusId]: !busSolo } },
                            false
                          )
                        }
                        className={`flex-1 h-5 rounded text-[8px] font-bold ${
                          busSolo ? 'bg-[var(--studio-secondary)] text-white' : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        S
                      </button>
                    </div>
                    <ConsoleFaderUnit
                      label={`${meta.shortLabel} Bus Volume`}
                      value={busVol}
                      color={meta.accentColor}
                      peak={meters.busPeaks[drawerBusId] ?? 0}
                      tracker={getTracker(`bus:${drawerBusId}`)}
                      muted={busMuted}
                      onClearClip={() => clearClipIndicator(`bus:${drawerBusId}`)}
                      onChange={(v) =>
                        onUpdateProject(
                          { busVolumes: { ...project.busVolumes!, [drawerBusId]: v } },
                          false
                        )
                      }
                      sliderTestId={`drawer-bus-fader-${drawerBusId}`}
                      clipTestId={`drawer-bus-clip-${drawerBusId}`}
                      meterTestId={`drawer-bus-meter-${drawerBusId}`}
                    />
                  </div>
                );
              })()}

              {/* Child Channels inside this Bus */}
              {drawerTracks.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-[10px] text-[var(--studio-text-muted)] text-center px-2">
                  No channels routed to {MIXER_BUS_META[drawerBusId].shortLabel}
                </div>
              ) : (
                drawerTracks.map((tr) => (
                  <div
                    key={`drawer-${tr.id}`}
                    onClick={() => onSelectTrack(tr.id)}
                    className={`w-[54px] shrink-0 rounded-[6px] border bg-[var(--studio-surface)] flex flex-col overflow-hidden cursor-pointer ${
                      project.selectedTrackId === tr.id
                        ? 'border-[var(--studio-violet)]'
                        : 'border-[var(--studio-border)]'
                    }`}
                  >
                    <div className="h-1" style={{ backgroundColor: tr.color }} />
                    <div className="px-1 py-0.5 text-[9px] font-semibold text-center text-[var(--studio-text-strong)] truncate">
                      {tr.name}
                    </div>
                    <div className="px-0.5 pb-1 flex gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateTrack(tr.id, { mute: !tr.mute });
                        }}
                        className={`flex-1 h-5 rounded text-[8px] font-bold ${
                          tr.mute ? 'bg-[var(--studio-rec)] text-white' : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        M
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateTrack(tr.id, { solo: !tr.solo });
                        }}
                        className={`flex-1 h-5 rounded text-[8px] font-bold ${
                          tr.solo ? 'bg-[var(--studio-secondary)] text-white' : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        S
                      </button>
                    </div>
                    <ConsoleFaderUnit
                      label={`${tr.name} Volume`}
                      value={tr.volume}
                      color={tr.color}
                      peak={meters.trackPeaks[tr.id] ?? 0}
                      tracker={getTracker(tr.id)}
                      muted={tr.mute}
                      onClearClip={() => clearClipIndicator(tr.id)}
                      onChange={(v) => onUpdateTrack(tr.id, { volume: v })}
                      sliderTestId={`drawer-ch-fader-${tr.id}`}
                      clipTestId={`drawer-ch-clip-${tr.id}`}
                      meterTestId={`drawer-ch-meter-${tr.id}`}
                    />
                  </div>
                ))
              )}
            </div>
          </aside>
        )}

        {/* FULL SCREEN SINGLE-CHANNEL MODE */}
        {fullScreenMode && selectedTrack ? (
          <div
            data-testid="mixer-fullscreen-panel"
            className="flex-1 min-w-0 min-h-0 flex flex-col sm:flex-row bg-[var(--studio-bg)] overflow-hidden"
          >
            {/* Left Strip: Tall Large Fader + Large Meter + M/S + Pan & Sends */}
            <div className="w-full sm:w-[276px] shrink-0 h-full bg-[var(--studio-surface)] border-b sm:border-b-0 sm:border-r border-[var(--studio-border)] p-2.5 flex flex-col gap-2 min-h-0">
              <div className="flex items-center justify-between gap-1.5 shrink-0 min-w-0">
                <select
                  aria-label="Full Screen Track Selector"
                  value={selectedTrack.id}
                  onChange={(e) => onSelectTrack(e.target.value)}
                  className="flex-1 min-w-0 h-7 rounded-[6px] bg-[var(--studio-bg)] border border-[var(--studio-border)] px-1.5 text-xs font-bold text-[var(--studio-text-strong)] truncate"
                >
                  {project.tracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Full Screen Output Routing"
                  value={selectedTrack.busTarget}
                  onChange={(e) =>
                    onUpdateTrack(selectedTrack.id, {
                      busTarget: e.target.value as Track['busTarget'],
                    })
                  }
                  className="w-[104px] shrink-0 h-7 rounded-[6px] bg-[var(--studio-bg)] border border-[var(--studio-border)] px-1.5 text-[10.5px] font-mono text-[var(--studio-teal-text)]"
                >
                  {MIXER_BUS_ORDER.map((bid) => (
                    <option key={bid} value={bid}>
                      Bus: {MIXER_BUS_META[bid].shortLabel}
                    </option>
                  ))}
                  <option value="master">Master</option>
                </select>
              </div>

              <div className="flex-1 min-h-0 flex gap-2">
                {/* Large Fader & Peak Meter */}
                <div className="w-[120px] shrink-0 flex flex-col rounded-[8px] border border-[var(--studio-border)] overflow-hidden">
                  <div className="h-1.5" style={{ backgroundColor: selectedTrack.color }} />
                  <ConsoleFaderUnit
                    label={`${selectedTrack.name} Full Fader`}
                    value={selectedTrack.volume}
                    color={selectedTrack.color}
                    peak={meters.trackPeaks[selectedTrack.id] ?? 0}
                    tracker={getTracker(selectedTrack.id)}
                    muted={selectedTrack.mute}
                    large
                    onClearClip={() => clearClipIndicator(selectedTrack.id)}
                    onChange={(v) => onUpdateTrack(selectedTrack.id, { volume: v })}
                    sliderTestId={`fs-fader-${selectedTrack.id}`}
                    clipTestId={`fs-clip-${selectedTrack.id}`}
                    meterTestId={`fs-meter-${selectedTrack.id}`}
                  />
                </div>

                {/* Pan + Reverb Send + Delay Send + M/S */}
                <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5 bg-[var(--studio-bg)] rounded-[8px] border border-[var(--studio-border)] p-2">
                  <div className="flex items-center justify-around gap-1">
                    <RotaryKnob
                      label="Pan"
                      value={selectedTrack.pan}
                      min={-1}
                      max={1}
                      step={0.02}
                      defaultValue={0}
                      bipolar
                      size="sm"
                      color={palette.blue}
                      formatValue={formatPanLabel}
                      onChange={(pan) => onUpdateTrack(selectedTrack.id, { pan })}
                    />
                    <RotaryKnob
                      label="Rev Send"
                      value={Math.round(selectedTrack.sendReverb * 100)}
                      min={0}
                      max={100}
                      step={1}
                      defaultValue={0}
                      unit="%"
                      size="sm"
                      color={palette.teal}
                      onChange={(v) => onUpdateTrack(selectedTrack.id, { sendReverb: v / 100 })}
                    />
                  </div>
                  <div className="flex items-center justify-around gap-1">
                    <RotaryKnob
                      label="Dly Send"
                      value={Math.round(selectedTrack.sendDelay * 100)}
                      min={0}
                      max={100}
                      step={1}
                      defaultValue={0}
                      unit="%"
                      size="sm"
                      color={palette.violet}
                      onChange={(v) => onUpdateTrack(selectedTrack.id, { sendDelay: v / 100 })}
                    />
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTrack(selectedTrack.id, { mute: !selectedTrack.mute })
                        }
                        className={`h-8 w-14 rounded-[6px] text-xs font-bold border ${
                          selectedTrack.mute
                            ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)] text-white'
                            : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        Mute
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTrack(selectedTrack.id, { solo: !selectedTrack.solo })
                        }
                        className={`h-8 w-14 rounded-[6px] text-xs font-bold border ${
                          selectedTrack.solo
                            ? 'bg-[var(--studio-secondary)] border-[var(--studio-secondary-border)] text-white'
                            : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                        }`}
                      >
                        Solo
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Pane: All Insert Slots + Live Channel Spectrum Analyzer */}
            <div className="flex-1 min-w-0 min-h-0 p-2.5 flex flex-col gap-2 overflow-hidden">
              {/* Live Channel Spectrum Analyzer */}
              <div className="h-[112px] shrink-0 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[var(--studio-teal-text)] font-bold">
                    CHANNEL SPECTRUM · {selectedTrack.name}
                  </span>
                  <span dir="ltr" className="text-[var(--studio-text-muted)]">
                    Peak {(meters.trackPeaks[selectedTrack.id] ?? 0).toFixed(2)} · Master{' '}
                    {meters.lufs <= -59.5 ? 'No signal' : `${meters.lufs.toFixed(1)} LUFS`}
                  </span>
                </div>
                <canvas
                  ref={fullScreenSpectrumRef}
                  width={560}
                  height={76}
                  className="w-full flex-1 min-h-0 rounded"
                />
              </div>

              {/* Full Insert Chain Rack */}
              <div className="flex-1 min-h-0 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-2 flex flex-col gap-1.5 overflow-hidden">
                <div className="flex items-center justify-between gap-2 shrink-0 flex-wrap">
                  <span className="text-xs font-bold text-[var(--studio-text-strong)] flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-[var(--studio-violet)]" />
                    <span>
                      Insert FX Chain ({getEnabledInsertCount(selectedTrack.effects)}/{selectedTrack.effects.length})
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedTrack.effects.length === 0}
                      onClick={() => {
                        const prev = fsRememberedBypassRef.current.get(selectedTrack.id) ?? null;
                        const { nextEffects, nextRememberedIds } = toggleBypassAllEffects(
                          selectedTrack.effects,
                          prev
                        );
                        fsRememberedBypassRef.current.set(selectedTrack.id, nextRememberedIds);
                        onUpdateTrack(selectedTrack.id, { effects: nextEffects });
                      }}
                      className={`h-7 px-2 rounded-[6px] border text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40 ${
                        isChainAllBypassed(selectedTrack.effects)
                          ? 'bg-[var(--studio-rec)]/20 border-[var(--studio-rec)]/60 text-[var(--studio-rec-text)]'
                          : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                      }`}
                    >
                      <Power className="w-3 h-3" />
                      <span>{lang === 'ar' ? 'تجاوز الكل' : 'Bypass all'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`fx-rack-btn-${selectedTrack.id}`}
                      onClick={() =>
                        setInsertRackTarget({
                          kind: 'track',
                          id: selectedTrack.id,
                          label: selectedTrack.name,
                          accentColor: selectedTrack.color,
                        })
                      }
                      className="h-7 px-2.5 rounded-[6px] studio-btn-primary text-[11px] font-bold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'إضافة / إدارة' : 'Add Effect'}</span>
                    </button>
                  </div>
                </div>

                {shouldShowInsertCpuHint(selectedTrack.effects) && (
                  <div className="px-2 py-1 rounded border border-[var(--studio-meter-warn)]/45 bg-[var(--studio-meter-warn)]/12 text-[var(--studio-amber-text)] text-[10.5px] shrink-0">
                    {lang === 'ar'
                      ? `تنبيه خفيف: ${selectedTrack.effects.length} مؤثرات قد تزيد حمل المعالج.`
                      : `CPU hint: ${selectedTrack.effects.length} inserts loaded on this channel.`}
                  </div>
                )}

                <div className="flex-1 min-h-0 overflow-y-auto studio-scroll space-y-1 pr-0.5">
                  {selectedTrack.effects.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-[var(--studio-text-muted)]">
                      No insert effects loaded on this channel.
                    </div>
                  ) : (
                    selectedTrack.effects.map((fx, idx) => (
                      <div
                        key={fx.id}
                        draggable
                        onDragStart={(e) =>
                          e.dataTransfer.setData('text/fs-fx-idx', String(idx))
                        }
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from = Number(e.dataTransfer.getData('text/fs-fx-idx'));
                          if (Number.isFinite(from) && from !== idx) {
                            onUpdateTrack(selectedTrack.id, {
                              effects: reorderEffectChain(selectedTrack.effects, from, idx),
                            });
                          }
                        }}
                        className="h-9 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-mono text-[var(--studio-text-muted)]">#{idx + 1}</span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateTrack(selectedTrack.id, {
                                effects: selectedTrack.effects.map((e) =>
                                  e.id === fx.id ? { ...e, enabled: !e.enabled } : e
                                ),
                              })
                            }
                            aria-label={`Toggle ${fx.name}`}
                            className={`w-6 h-6 rounded flex items-center justify-center ${
                              fx.enabled
                                ? 'bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                                : 'bg-[var(--studio-bg)] text-[var(--studio-text-muted)]'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPlugin('track', selectedTrack.id, fx.id)}
                            className="text-xs font-bold text-[var(--studio-text-strong)] hover:text-[var(--studio-teal-text)] truncate"
                          >
                            {fx.name}
                          </button>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Move ${fx.name} up`}
                            disabled={idx === 0}
                            onClick={() =>
                              onUpdateTrack(selectedTrack.id, {
                                effects: moveInsertStep(selectedTrack.effects, idx, -1),
                              })
                            }
                            className="w-6 h-6 rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] disabled:opacity-30 flex items-center justify-center"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${fx.name} down`}
                            disabled={idx === selectedTrack.effects.length - 1}
                            onClick={() =>
                              onUpdateTrack(selectedTrack.id, {
                                effects: moveInsertStep(selectedTrack.effects, idx, 1),
                              })
                            }
                            className="w-6 h-6 rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] disabled:opacity-30 flex items-center justify-center"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPlugin('track', selectedTrack.id, fx.id)}
                            className="h-6 px-2 rounded bg-[var(--studio-accent)] text-[10px] font-bold text-[var(--studio-accent-contrast)]"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${fx.name}`}
                            onClick={() =>
                              onUpdateTrack(selectedTrack.id, {
                                effects: selectedTrack.effects.filter((e) => e.id !== fx.id),
                              })
                            }
                            className="w-6 h-6 rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:text-[var(--studio-rec-text)] flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : isDesktopConsole ? (
          <DesktopMixerConsole
            project={project}
            meters={meters}
            theme={theme}
            palette={palette}
            viewMode={viewMode}
            isRecording={isRecording}
            trackGroups={trackGroups}
            lightGroupTextColors={LIGHT_GROUP_TEXT_COLORS}
            getTracker={getTracker}
            clearClipIndicator={clearClipIndicator}
            onSelectTrack={onSelectTrack}
            onUpdateTrack={onUpdateTrack}
            onUpdateProject={onUpdateProject}
            onUpdateMasterVolume={onUpdateMasterVolume}
            onUpdateMasterEffects={onUpdateMasterEffects}
            onOpenPlugin={onOpenPlugin}
            onToggleCollapseGroup={handleToggleCollapseGroup}
            onOpenInsertPicker={(target) =>
              setInsertRackTarget({
                kind: target.kind,
                id: target.id,
                busId: target.kind === 'bus' ? target.id : undefined,
                label: target.label,
                accentColor: target.accentColor,
              })
            }
          />
        ) : (
          /* MOBILE / COMPACT CHANNELS OR BUSES CONSOLE + PINNED RIGHT MASTER (Untouched) */
          <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
            {/* Horizontal Scrollable Channels / Buses Area */}
            <div
              data-testid="mixer-channels-scroll"
              className="flex-1 min-w-0 h-full overflow-x-auto overflow-y-hidden no-scrollbar flex items-stretch bg-[var(--studio-bg)]"
            >
              {viewMode === 'channels' ? (
                <div className="flex items-stretch h-full">
                  {trackGroups.map((group) => {
                    const isBusGroup = group.collapsible && group.key !== 'master';
                    const busId = isBusGroup ? (group.key as BusId) : null;
                    const collapsed = busId ? Boolean(project.collapsedBusGroups?.[busId]) : false;

                    const groupHeaderTextColor =
                      theme === 'light'
                        ? LIGHT_GROUP_TEXT_COLORS[group.key] ?? group.textColor
                        : group.textColor;

                    if (collapsed && busId) {
                      const meta = MIXER_BUS_META[busId];
                      const busVol = project.busVolumes![busId];
                      const busMuted = project.busMutes![busId];
                      const busSolo = project.busSolos![busId];
                      const busFx = project.busEffects?.[busId] ?? [];
                      return (
                        <div
                          key={`group-${group.key}`}
                          data-testid={`mixer-group-${group.key}`}
                          data-collapsed="true"
                          className="flex flex-col h-full shrink-0 border-r border-[var(--studio-border)]"
                        >
                          {/* Clickable Colored Group Header (expands on click) */}
                          <button
                            type="button"
                            data-testid={`group-header-${group.key}`}
                            onClick={() => handleToggleCollapseGroup(busId)}
                            className="h-3.5 w-[72px] px-1 flex items-center justify-between text-[8.5px] font-bold tracking-wider border-b border-[var(--studio-border)]"
                            style={{
                              backgroundColor: group.headerBg,
                              borderTop: `2px solid ${group.accentColor}`,
                            }}
                            title={`Click to expand ${meta.shortLabel} group (${group.tracks.length} tracks)`}
                          >
                            <span className="truncate" style={{ color: groupHeaderTextColor }}>
                              {group.label}
                            </span>
                            <ChevronRight className="w-2.5 h-2.5 shrink-0 text-[var(--studio-text-secondary)]" />
                          </button>

                          {/* Collapsed single 72px Bus Strip */}
                          <div
                            data-testid={`collapsed-bus-strip-${busId}`}
                            className="w-[72px] flex-1 min-h-0 flex flex-col bg-[var(--studio-surface)] overflow-hidden"
                          >
                            <div className="h-[3px] shrink-0" style={{ backgroundColor: meta.accentColor }} />
                            <div className="h-[19px] shrink-0 px-1 flex items-center justify-between gap-0.5 border-b border-[var(--studio-border)]">
                              <span className="text-[9.5px] font-bold text-[var(--studio-text-strong)] truncate">
                                {meta.shortLabel} ({group.tracks.length})
                              </span>
                            </div>

                            <div className="h-[20px] shrink-0 px-1 bg-[var(--studio-bg)] border-b border-[var(--studio-border)] flex items-center text-[9px] font-mono text-[var(--studio-teal-text)]">
                              Out: Master
                            </div>

                            <CompactFxRackButton
                              effects={busFx}
                              targetKey={`bus-${busId}`}
                              label={`${meta.shortLabel} Bus`}
                              onOpenRack={() =>
                                setInsertRackTarget({
                                  kind: 'bus',
                                  id: busId,
                                  busId,
                                  label: `${meta.shortLabel} Bus`,
                                  accentColor: meta.accentColor,
                                })
                              }
                            />

                            <div className="h-[24px] shrink-0 px-1 border-b border-[var(--studio-border)] flex items-center justify-center text-[8.5px] font-mono text-[var(--studio-text-muted)]">
                              BUS GROUP
                            </div>

                            <div className="h-[24px] shrink-0 px-1 border-b border-[var(--studio-border)] flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateProject(
                                    { busMutes: { ...project.busMutes!, [busId]: !busMuted } },
                                    false
                                  )
                                }
                                className={`flex-1 h-5 rounded-[4px] text-[10px] font-bold ${
                                  busMuted
                                    ? 'bg-[var(--studio-rec)] text-white'
                                    : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                                }`}
                              >
                                M
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateProject(
                                    { busSolos: { ...project.busSolos!, [busId]: !busSolo } },
                                    false
                                  )
                                }
                                className={`flex-1 h-5 rounded-[4px] text-[10px] font-bold ${
                                  busSolo
                                    ? 'bg-[var(--studio-secondary)] text-white'
                                    : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                                }`}
                              >
                                S
                              </button>
                            </div>

                            <ConsoleFaderUnit
                              label={`${meta.shortLabel} Bus Fader`}
                              value={busVol}
                              color={meta.accentColor}
                              peak={meters.busPeaks[busId] ?? 0}
                              tracker={getTracker(`bus:${busId}`)}
                              muted={busMuted}
                              onClearClip={() => clearClipIndicator(`bus:${busId}`)}
                              onChange={(v) =>
                                onUpdateProject(
                                  { busVolumes: { ...project.busVolumes!, [busId]: v } },
                                  false
                                )
                              }
                              sliderTestId={`bus-fader-${busId}`}
                              clipTestId={`clip-led-bus-${busId}`}
                              meterTestId={`meter-bus-${busId}`}
                            />
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={`group-${group.key}`}
                        data-testid={`mixer-group-${group.key}`}
                        data-collapsed="false"
                        className="flex flex-col h-full shrink-0"
                      >
                        {/* Group Colored Header Bar spanning child channels (14px, Ref #7 + #1 colors) */}
                        {isBusGroup && busId ? (
                          <button
                            type="button"
                            data-testid={`group-header-${group.key}`}
                            onClick={() => handleToggleCollapseGroup(busId)}
                            className="h-3.5 w-full px-1.5 flex items-center justify-between text-[8.5px] font-bold tracking-wider border-r border-b border-[var(--studio-border)]"
                            style={{
                              backgroundColor: group.headerBg,
                              borderTop: `2px solid ${group.accentColor}`,
                            }}
                            title={`Click to collapse ${group.label} group into single Bus strip`}
                          >
                            <span className="truncate" style={{ color: groupHeaderTextColor }}>
                              {group.label}
                            </span>
                            <ChevronDown className="w-2.5 h-2.5 shrink-0 text-[var(--studio-text-secondary)]" />
                          </button>
                        ) : (
                          <div
                            data-testid={`group-header-${group.key}`}
                            className="h-3.5 w-full px-1.5 flex items-center justify-between text-[8.5px] font-bold tracking-wider border-r border-b border-[var(--studio-border)]"
                            style={{
                              backgroundColor: group.headerBg,
                              borderTop: `2px solid ${group.accentColor}`,
                            }}
                          >
                            <span style={{ color: groupHeaderTextColor }}>{group.label}</span>
                          </div>
                        )}

                        {/* Channel Strips Row inside Group */}
                        <div className="flex-1 min-h-0 flex items-stretch">
                          {group.tracks.map((track) => {
                            const selected = track.id === project.selectedTrackId;
                            const trackPeak = meters.trackPeaks[track.id] ?? 0;
                            const tracker = getTracker(track.id);
                            return (
                              <div
                                key={track.id}
                                data-testid={`mixer-strip-${track.id}`}
                                onClick={() => onSelectTrack(track.id)}
                                className={`w-[72px] shrink-0 h-full flex flex-col border-r border-[var(--studio-border)] transition-colors cursor-pointer overflow-hidden ${
                                  selected
                                    ? 'bg-[var(--studio-elevated)] ring-1 ring-inset ring-[var(--studio-violet)]/70'
                                    : 'bg-[var(--studio-surface)]'
                                }`}
                              >
                                {/* 1. Channel Color Bar (3px) */}
                                <div
                                  className="h-[3px] shrink-0"
                                  style={{ backgroundColor: track.color }}
                                />

                                {/* 2. Channel Name (19px) */}
                                <div className="h-[19px] shrink-0 px-1 flex items-center justify-between gap-0.5 border-b border-[var(--studio-border)]">
                                  <span
                                    dir="auto"
                                    className="text-[9.5px] font-bold text-[var(--studio-text-strong)] truncate min-w-0"
                                    title={track.name}
                                  >
                                    {track.name}
                                  </span>
                                </div>

                                {/* 3. Output Routing Select (20px) */}
                                <div className="h-[20px] shrink-0 border-b border-[var(--studio-border)] bg-[var(--studio-bg)]">
                                  <select
                                    aria-label={`Output routing for ${track.name}`}
                                    data-testid={`routing-select-${track.id}`}
                                    value={track.busTarget}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      onUpdateTrack(track.id, {
                                        busTarget: e.target.value as Track['busTarget'],
                                      })
                                    }
                                    className="w-full h-full px-1 bg-transparent text-[9px] font-mono text-[var(--studio-teal-text)] focus:outline-none cursor-pointer"
                                  >
                                    {MIXER_BUS_ORDER.map((bid) => (
                                      <option
                                        key={bid}
                                        value={bid}
                                        className="bg-[var(--studio-surface)] text-[var(--studio-text)]"
                                      >
                                        Bus: {MIXER_BUS_META[bid].shortLabel}
                                      </option>
                                    ))}
                                    <option value="master" className="bg-[var(--studio-surface)] text-[var(--studio-text)]">
                                      Master
                                    </option>
                                  </select>
                                </div>

                                {/* 4. Single Compact FX Button + Count Badge */}
                                <CompactFxRackButton
                                  effects={track.effects}
                                  targetKey={track.id}
                                  label={track.name}
                                  onOpenRack={() =>
                                    setInsertRackTarget({
                                      kind: 'track',
                                      id: track.id,
                                      label: track.name,
                                      accentColor: track.color,
                                    })
                                  }
                                />

                                {/* 5. Send & Pan Rotary Knobs Row (26px, fits strictly inside 72px) */}
                                <div className="h-[26px] shrink-0 px-[2px] border-b border-[var(--studio-border)] grid grid-cols-2 items-center gap-[1px] bg-[var(--studio-surface)] overflow-hidden">
                                  <MiniStripKnob
                                    label="S"
                                    value={track.sendReverb}
                                    min={0}
                                    max={1}
                                    defaultValue={0}
                                    color={palette.teal}
                                    displayText={`${Math.round(track.sendReverb * 100)}`}
                                    ariaLabel={`Reverb Send for ${track.name}`}
                                    testId={`send-knob-${track.id}`}
                                    onChange={(val) =>
                                      onUpdateTrack(track.id, {
                                        sendReverb: val,
                                        sendDelay: Number((val * 0.65).toFixed(2)),
                                      })
                                    }
                                  />
                                  <MiniStripKnob
                                    label="P"
                                    value={track.pan}
                                    min={-1}
                                    max={1}
                                    defaultValue={0}
                                    bipolar
                                    color={palette.blue}
                                    displayText={formatPanLabel(track.pan)}
                                    ariaLabel={`Pan for ${track.name}`}
                                    testId={`pan-knob-${track.id}`}
                                    onChange={(pan) => onUpdateTrack(track.id, { pan })}
                                  />
                                </div>

                                {/* 6. Mute (M) & Solo (S) Row (24px) */}
                                <div className="h-[24px] shrink-0 px-1 border-b border-[var(--studio-border)] flex items-center gap-1 bg-[var(--studio-surface)]">
                                  <button
                                    type="button"
                                    data-testid={`mute-btn-${track.id}`}
                                    aria-label={`Mute ${track.name}`}
                                    aria-pressed={track.mute}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onUpdateTrack(track.id, { mute: !track.mute });
                                    }}
                                    className={`relative flex-1 h-5 rounded-[4px] text-[10px] font-bold transition-colors ${
                                      track.mute
                                        ? 'bg-[var(--studio-rec)] text-white'
                                        : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
                                    }`}
                                  >
                                    M
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`solo-btn-${track.id}`}
                                    aria-label={`Solo ${track.name}`}
                                    aria-pressed={track.solo}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onUpdateTrack(track.id, { solo: !track.solo });
                                    }}
                                    className={`relative flex-1 h-5 rounded-[4px] text-[10px] font-bold transition-colors ${
                                      track.solo
                                        ? 'bg-[var(--studio-secondary)] text-white'
                                        : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
                                    }`}
                                  >
                                    S
                                  </button>
                                </div>

                                {/* 7. Vertical dB Fader + dB Scale + Peak Hold Meter + Clip LED (>=120px) */}
                                <ConsoleFaderUnit
                                  label={`Volume Fader for ${track.name}`}
                                  value={track.volume}
                                  color={track.color}
                                  peak={trackPeak}
                                  tracker={tracker}
                                  muted={track.mute}
                                  onClearClip={() => clearClipIndicator(track.id)}
                                  onChange={(volume) => onUpdateTrack(track.id, { volume })}
                                  sliderTestId={`fader-${track.id}`}
                                  clipTestId={`clip-led-${track.id}`}
                                  meterTestId={`meter-${track.id}`}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* BUSES VIEW: 5 Group Buses + 2 Send Return Buses */
                <div data-testid="mixer-buses-grid" className="flex items-stretch h-full">
                  {MIXER_BUS_ORDER.map((busId) => {
                    const meta = MIXER_BUS_META[busId];
                    const busVol = project.busVolumes![busId];
                    const busMuted = project.busMutes![busId];
                    const busSolo = project.busSolos![busId];
                    const busFx = project.busEffects?.[busId] ?? [];
                    const routedCount = project.tracks.filter((t) => t.busTarget === busId).length;
                    return (
                      <div
                        key={`bus-strip-${busId}`}
                        data-testid={`mixer-bus-strip-${busId}`}
                        className="w-[80px] shrink-0 h-full flex flex-col bg-[var(--studio-surface)] border-r border-[var(--studio-border)]"
                      >
                        <div className="h-1 shrink-0" style={{ backgroundColor: meta.accentColor }} />
                        <div className="h-[20px] shrink-0 px-1.5 flex items-center justify-between border-b border-[var(--studio-border)]">
                          <span className="text-[10px] font-bold text-[var(--studio-text-strong)] truncate">
                            {meta.shortLabel}
                          </span>
                        </div>
                        <div className="h-[22px] shrink-0 px-1.5 bg-[var(--studio-bg)] border-b border-[var(--studio-border)] flex items-center justify-between text-[9px] font-mono text-[var(--studio-teal-text)]">
                          <span>Out: Master</span>
                          <span className="text-[var(--studio-text-muted)]">{routedCount}</span>
                        </div>

                        <CompactFxRackButton
                          effects={busFx}
                          targetKey={`bus-${busId}`}
                          label={`${meta.shortLabel} Bus`}
                          onOpenRack={() =>
                            setInsertRackTarget({
                              kind: 'bus',
                              id: busId,
                              busId,
                              label: `${meta.shortLabel} Bus`,
                              accentColor: meta.accentColor,
                            })
                          }
                        />

                        <div className="h-[28px] shrink-0 px-1 border-b border-[var(--studio-border)] flex items-center justify-center text-[9px] font-mono text-[var(--studio-text-muted)]">
                          GROUP BUS
                        </div>

                        <div className="h-[28px] shrink-0 px-1 border-b border-[var(--studio-border)] flex items-center gap-1">
                          <button
                            type="button"
                            data-testid={`bus-mute-${busId}`}
                            onClick={() =>
                              onUpdateProject(
                                { busMutes: { ...project.busMutes!, [busId]: !busMuted } },
                                false
                              )
                            }
                            className={`flex-1 h-5 rounded-[4px] text-[10px] font-bold ${
                              busMuted
                                ? 'bg-[var(--studio-rec)] text-white'
                                : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                            }`}
                          >
                            M
                          </button>
                          <button
                            type="button"
                            data-testid={`bus-solo-${busId}`}
                            onClick={() =>
                              onUpdateProject(
                                { busSolos: { ...project.busSolos!, [busId]: !busSolo } },
                                false
                              )
                            }
                            className={`flex-1 h-5 rounded-[4px] text-[10px] font-bold ${
                              busSolo
                                ? 'bg-[var(--studio-secondary)] text-white'
                                : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                            }`}
                          >
                            S
                          </button>
                        </div>

                        <ConsoleFaderUnit
                          label={`${meta.shortLabel} Bus Volume`}
                          value={busVol}
                          color={meta.accentColor}
                          peak={meters.busPeaks[busId] ?? 0}
                          tracker={getTracker(`bus:${busId}`)}
                          muted={busMuted}
                          onClearClip={() => clearClipIndicator(`bus:${busId}`)}
                          onChange={(v) =>
                            onUpdateProject(
                              { busVolumes: { ...project.busVolumes!, [busId]: v } },
                              false
                            )
                          }
                          sliderTestId={`bus-fader-${busId}`}
                          clipTestId={`clip-led-bus-${busId}`}
                          meterTestId={`meter-bus-${busId}`}
                        />
                      </div>
                    );
                  })}

                  {/* Send Return Strip 1: Reverb */}
                  <div
                    data-testid="mixer-send-reverb"
                    className="w-[82px] shrink-0 h-full flex flex-col bg-[var(--studio-surface)] border-r border-[var(--studio-border)]"
                  >
                    <div className="h-1 shrink-0 bg-[var(--studio-teal)]" />
                    <div className="h-[20px] shrink-0 px-1.5 flex items-center text-[10px] font-bold text-[var(--studio-teal-text)] border-b border-[var(--studio-border)] truncate">
                      Send: Reverb
                    </div>
                    <div className="h-[22px] shrink-0 px-1.5 bg-[var(--studio-bg)] border-b border-[var(--studio-border)] flex items-center text-[9px] font-mono text-[var(--studio-text-muted)]">
                      Out: Master
                    </div>
                    <div className="h-[66px] shrink-0 p-1.5 border-b border-[var(--studio-border)] bg-[var(--studio-bg)] flex flex-col justify-center gap-1">
                      <span className="text-[9px] font-mono text-[var(--studio-text-muted)]">Decay</span>
                      <input
                        type="range"
                        aria-label="Send Reverb Decay"
                        min={0.4}
                        max={4.5}
                        step={0.1}
                        value={project.sendReverbDecay}
                        onChange={(e) =>
                          onUpdateProject({ sendReverbDecay: Number(e.target.value) }, false)
                        }
                        className="studio-slider w-full"
                      />
                      <span dir="ltr" className="text-[9px] font-mono text-[var(--studio-teal-text)]">
                        {project.sendReverbDecay.toFixed(1)}s
                      </span>
                    </div>
                    <div className="h-[58px] shrink-0 px-1 border-b border-[var(--studio-border)] flex items-center justify-center text-[9px] font-mono text-[var(--studio-text-muted)] text-center">
                      FX RETURN
                    </div>
                    <ConsoleFaderUnit
                      label="Reverb Return Volume"
                      value={project.sendReverbVolume ?? 0.85}
                      color={palette.teal}
                      peak={meters.sendPeaks?.reverb ?? 0}
                      tracker={getTracker('send:reverb')}
                      onClearClip={() => clearClipIndicator('send:reverb')}
                      onChange={(sendReverbVolume) =>
                        onUpdateProject({ sendReverbVolume }, false)
                      }
                      sliderTestId="send-reverb-fader"
                      clipTestId="clip-led-send-reverb"
                      meterTestId="meter-send-reverb"
                    />
                  </div>

                  {/* Send Return Strip 2: Delay */}
                  <div
                    data-testid="mixer-send-delay"
                    className="w-[82px] shrink-0 h-full flex flex-col bg-[var(--studio-surface)] border-r border-[var(--studio-border)]"
                  >
                    <div className="h-1 shrink-0 bg-[var(--studio-blue)]" />
                    <div className="h-[20px] shrink-0 px-1.5 flex items-center text-[10px] font-bold text-[var(--studio-blue-text)] border-b border-[var(--studio-border)] truncate">
                      Send: Delay
                    </div>
                    <div className="h-[22px] shrink-0 px-1.5 bg-[var(--studio-bg)] border-b border-[var(--studio-border)] flex items-center text-[9px] font-mono text-[var(--studio-text-muted)]">
                      Out: Master
                    </div>
                    <div className="h-[66px] shrink-0 p-1.5 border-b border-[var(--studio-border)] bg-[var(--studio-bg)] flex flex-col justify-center gap-1">
                      <span className="text-[9px] font-mono text-[var(--studio-text-muted)]">Feedback</span>
                      <input
                        type="range"
                        aria-label="Send Delay Feedback"
                        min={0.05}
                        max={0.82}
                        step={0.02}
                        value={project.sendDelayFeedback}
                        onChange={(e) =>
                          onUpdateProject({ sendDelayFeedback: Number(e.target.value) }, false)
                        }
                        className="studio-slider w-full"
                      />
                      <span dir="ltr" className="text-[9px] font-mono text-[var(--studio-blue-text)]">
                        {Math.round(project.sendDelayFeedback * 100)}%
                      </span>
                    </div>
                    <div className="h-[58px] shrink-0 px-1 border-b border-[var(--studio-border)] flex items-center justify-center text-[9px] font-mono text-[var(--studio-text-muted)] text-center">
                      SYNC RETURN
                    </div>
                    <ConsoleFaderUnit
                      label="Delay Return Volume"
                      value={project.sendDelayVolume ?? 0.8}
                      color={palette.blue}
                      peak={meters.sendPeaks?.delay ?? 0}
                      tracker={getTracker('send:delay')}
                      onClearClip={() => clearClipIndicator('send:delay')}
                      onChange={(sendDelayVolume) =>
                        onUpdateProject({ sendDelayVolume }, false)
                      }
                      sliderTestId="send-delay-fader"
                      clipTestId="clip-led-send-delay"
                      meterTestId="meter-send-delay"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 4. PINNED RIGHT MASTER CHANNEL (Always 88px wide, fixed right) */}
            <aside
              data-testid="mixer-master-strip"
              aria-label="Master Channel Strip"
              className="w-[88px] shrink-0 h-full flex flex-col bg-[var(--studio-surface)] studio-copper-rim border-l-2 border-[var(--studio-accent-border)] z-10"
            >
              {/* Match 14px group header bar alignment when in channels mode */}
              {viewMode === 'channels' && (
                <div
                  className="h-3.5 shrink-0 px-1.5 flex items-center justify-between text-[8.5px] font-bold tracking-wider border-b border-[var(--studio-border)]"
                  style={{
                    backgroundColor: 'var(--studio-violet-tint)',
                    borderTop: '2px solid var(--studio-violet)',
                  }}
                >
                  <span className="text-[var(--studio-violet-light)]">MASTER</span>
                  <span className="text-[8px] font-mono text-[var(--studio-text-secondary)]">L/R</span>
                </div>
              )}

              {/* 3px Color Bar */}
              <div
                className="h-[3px] shrink-0"
                style={{ background: 'linear-gradient(to right, var(--studio-violet), var(--studio-blue), var(--studio-teal))' }}
              />

              {/* 19px Master Header */}
              <div className="h-[19px] shrink-0 px-1.5 flex items-center justify-between border-b border-[var(--studio-border)]">
                <span className="text-[10px] font-extrabold text-[var(--studio-text-strong)] tracking-wide">
                  MASTER
                </span>
              </div>

              {/* 20px Master Output / LUFS row */}
              <div
                dir="ltr"
                className="h-[20px] shrink-0 px-1.5 bg-[var(--studio-bg)] border-b border-[var(--studio-border)] flex items-center justify-between text-[9px] font-mono text-[var(--studio-teal-text)] tabular-nums"
              >
                <span>MAIN</span>
                <span>{meters.lufs <= -59.5 ? 'No signal' : meters.lufs.toFixed(1)}</span>
              </div>

              {/* Compact Master FX Button + Count Badge */}
              <CompactFxRackButton
                effects={project.masterEffects}
                targetKey="master"
                label="Master Bus"
                onOpenRack={() =>
                  setInsertRackTarget({
                    kind: 'master',
                    id: 'master',
                    label: 'Master Bus',
                    accentColor: palette.violet,
                  })
                }
              />

              {/* 26px Stereo RMS & Correlation readout */}
              <div
                dir="ltr"
                className="h-[26px] shrink-0 px-1.5 border-b border-[var(--studio-border)] flex flex-col justify-center bg-[var(--studio-surface)] text-[8px] font-mono leading-tight tabular-nums"
              >
                <div className="flex justify-between text-[var(--studio-text-secondary)]">
                  <span>RMS</span>
                  <span>{meters.rmsDb <= -59.5 ? 'No signal' : `${meters.rmsDb.toFixed(1)} dB`}</span>
                </div>
                <div className="flex justify-between text-[var(--studio-text-muted)]">
                  <span>CORR</span>
                  <span>{meters.masterStereoScope.correlation.toFixed(2)}</span>
                </div>
              </div>

              {/* 24px Clip / Safe Reset Row */}
              <div className="h-[24px] shrink-0 px-1 border-b border-[var(--studio-border)] flex items-center gap-1 bg-[var(--studio-surface)]">
                <button
                  type="button"
                  onClick={() => clearClipIndicator('masterL', 'masterR')}
                  className={`flex-1 h-5 rounded-[4px] text-[9px] font-mono font-bold transition-colors ${
                    getTracker('masterL').clipped || getTracker('masterR').clipped
                      ? 'bg-[var(--studio-rec)] text-white'
                      : 'bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-play-text)]'
                  }`}
                >
                  {getTracker('masterL').clipped || getTracker('masterR').clipped
                    ? 'CLIP!'
                    : 'SAFE'}
                </button>
                <button
                  type="button"
                  aria-label="Reset Master Fader to 0 dB"
                  onClick={() => onUpdateMasterVolume(1.0)}
                  className="w-5 h-5 rounded-[4px] bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] flex items-center justify-center"
                  title="Reset Master to 0.0 dB"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                </button>
              </div>

              {/* Master Vertical Fader + Dual L/R Peak Meters */}
              <ConsoleFaderUnit
                label="Master Volume Fader"
                value={project.masterVolume}
                color={palette.violet}
                peak={meters.peakL}
                peakR={meters.peakR}
                tracker={getTracker('masterL')}
                trackerR={getTracker('masterR')}
                onClearClip={() => clearClipIndicator('masterL', 'masterR')}
                onChange={onUpdateMasterVolume}
                sliderTestId="fader-master"
                clipTestId="clip-led-master"
                meterTestId="meter-master"
              />
            </aside>
          </div>
        )}
      </div>

      {/* 5. Responsive Dynamic Insert Rack Drawer (16+ inserts, reorder, bypass all, 26 plugins) */}
      {insertRackTarget && (
        <InsertRackDrawer
          target={insertRackTarget}
          effects={activeRackEffects}
          lang={lang}
          onUpdateEffects={(nextChain) => setTargetEffects(insertRackTarget, nextChain)}
          onOpenPlugin={(fxId) => {
            const tgt = insertRackTarget;
            setInsertRackTarget(null);
            onOpenPlugin(
              tgt.kind,
              tgt.kind === 'master' ? null : tgt.busId ?? tgt.id,
              fxId
            );
          }}
          onNotifyWithUndo={onNotifyWithUndo}
          onClose={() => setInsertRackTarget(null)}
        />
      )}
    </div>
  );
});
