import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pause,
  Play,
  Power,
  RotateCcw,
  Save,
  Sliders,
  X,
} from 'lucide-react';
import { MeterSnapshot } from '../core/audioEngine';
import { useLiveMeters } from '../core/useAudioTelemetry';
import {
  computeCompressorTransferDb,
  computeEq8TotalResponseDb,
  Eq8BandConfig,
  extractEq8Bands,
  gainToDb,
  makeSaturationTransferCurve,
} from '../core/dsp';
import { formatMixerDb } from '../core/mixerLogic';
import {
  applyPresetParamsToEffect,
  copyEffectAToB,
  filterUserPresetsForEffect,
  isChainAllBypassed,
  materializeAndPatchEq8Params,
  reorderEffectChain,
  swapEffectABSlot,
  toggleBypassAllEffects,
} from '../core/effectChainLogic';
import { EFFECT_CATALOG, EFFECT_PLUGIN_PRESETS } from '../core/presets';
import { hexToRgba, readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';
import { EffectInstance, Language, UserPresetRecord } from '../core/types';
import { useViewportOrientation } from '../hooks/useViewportOrientation';
import { normalizeNumericDigits } from '../core/numericInput';
import { RotaryKnob } from './RotaryKnob';
import { FilterPanel, FitPanel, isFilterPanel } from './FilterPanels';
import { ProPanel } from './ProPanels';
import { PRO_TYPES } from '../core/proFilters';
import { AutoTunePanel } from './AutoTunePanel';
import { EffectLiveVisual, hasLiveVisual } from './EffectLiveVisual';

interface EffectPluginWindowProps {
  effect: EffectInstance;
  effectsChain: EffectInstance[];
  targetName: string;
  targetVolume: number;
  trackId?: string;
  bpm: number;
  isPlaying?: boolean;
  meters?: MeterSnapshot;
  lang: Language;
  userPresets: UserPresetRecord[];
  onTogglePlay?: () => void;
  onChange: (updated: EffectInstance) => void;
  onSelectPlugin: (fxId: string) => void;
  onUpdateChain: (nextChain: EffectInstance[]) => void;
  onChangeTargetVolume: (vol: number) => void;
  onClose: () => void;
  onSavePreset?: (fx: EffectInstance, customName?: string) => void;
  /** Render only the editor body, for the thumbnail on effect cards. */
  previewOnly?: boolean;
}

function getPaletteBandColors(palette: ReturnType<typeof readStudioCanvasPalette>): string[] {
  return [
    palette.rec,
    palette.blue,
    palette.teal,
    palette.violet,
    palette.play,
    palette.violetLight,
    palette.trackDrums,
    palette.neonAccent,
  ];
}

const EQ_TYPE_SHORT = ['HPF', 'LS', 'Bell', 'HS', 'LPF'];
const SAT_MODE_NAMES = ['Tape Warmth', 'Tube Triode', 'Soft Clip', 'Hard Fuzz', 'Quantized Grit'];
const DELAY_DIVS = [
  { label: '1/16', val: 0.25 },
  { label: '1/8', val: 0.5 },
  { label: '.1/8', val: 0.75 },
  { label: '1/4', val: 1.0 },
];

const LOG_MIN = Math.log10(20);
const LOG_MAX = Math.log10(20000);

function freqToX(freq: number, width = 600): number {
  const clamped = Math.max(20, Math.min(20000, freq));
  return ((Math.log10(clamped) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * width;
}

function xToFreq(x: number, width = 600): number {
  const ratio = Math.max(0, Math.min(1, x / width));
  return Math.round(Math.pow(10, LOG_MIN + ratio * (LOG_MAX - LOG_MIN)));
}

function gainToY(db: number, height = 220): number {
  const clamped = Math.max(-18, Math.min(18, db));
  return ((18 - clamped) / 36) * height;
}

function yToGain(y: number, height = 220): number {
  const ratio = Math.max(0, Math.min(1, y / height));
  return Number((18 - ratio * 36).toFixed(1));
}

function formatDbStr(db: number): string {
  if (!Number.isFinite(db) || db <= -59.5) return 'No signal';
  return `${db > 0 ? `+${db.toFixed(1)}` : db.toFixed(1)} dB`;
}

function linearToMeterPct(lin: number): number {
  const db = lin > 0.0001 ? Math.max(-60, Math.min(3, gainToDb(lin))) : -60;
  return Math.max(0, Math.min(100, ((db + 60) / 63) * 100));
}

function dbToMeterPct(db: number): number {
  return Math.max(0, Math.min(100, ((Math.max(-60, Math.min(3, db)) + 60) / 63) * 100));
}

const LimiterWaveformCanvas: React.FC<{
  history: Array<{ inDb: number; outDb: number }>;
  ceilingDb: number;
  thresholdDb: number;
}> = ({ history, ceilingDb, thresholdDb }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const theme = useStudioThemeSignal();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(180, Math.round(rect.width) || 340);
    const cssH = Math.max(76, Math.round(rect.height) || 98);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = readStudioCanvasPalette();
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    // Background & grid
    ctx.fillStyle = palette.canvasBg;
    ctx.fillRect(0, 0, cssW, cssH);

    const dbToY = (db: number) => {
      const clamped = Math.max(-36, Math.min(2, db));
      return 6 + ((2 - clamped) / 38) * (cssH - 12);
    };

    ctx.strokeStyle = palette.canvasGrid;
    ctx.lineWidth = 1;
    for (const dbTick of [0, -6, -12, -24]) {
      const y = Math.round(dbToY(dbTick)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cssW, y);
      ctx.stroke();
    }

    // Threshold & Ceiling reference lines
    const threshY = dbToY(thresholdDb);
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = palette.violet;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, threshY);
    ctx.lineTo(cssW, threshY);
    ctx.stroke();

    const ceilY = dbToY(ceilingDb);
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = palette.rec;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, ceilY);
    ctx.lineTo(cssW, ceilY);
    ctx.stroke();
    ctx.restore();

    const hasLiveSignal = history.some((pt) => pt.inDb > -58 || pt.outDb > -58);
    if (history.length > 1 && hasLiveSignal) {
      const n = history.length;

      // Gain reduction fill from top downward
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * cssW;
        const gr = Math.max(0, history[i].inDb - history[i].outDb);
        const grY = Math.min(cssH * 0.65, (gr / 18) * (cssH * 0.65));
        ctx.lineTo(x, grY);
      }
      ctx.lineTo(cssW, 0);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(palette.rec, 0.24);
      ctx.fill();

      // Input waveform envelope
      ctx.beginPath();
      ctx.moveTo(0, cssH);
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * cssW;
        ctx.lineTo(x, dbToY(history[i].inDb));
      }
      ctx.lineTo(cssW, cssH);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(palette.blue, 0.16);
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * cssW;
        const y = dbToY(history[i].inDb);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = hexToRgba(palette.blue, 0.72);
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Limited Output waveform trace
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * cssW;
        const y = dbToY(history[i].outDb);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = palette.teal;
      ctx.lineWidth = 2.1;
      ctx.stroke();
    } else {
      ctx.fillStyle = palette.textMuted;
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('No signal — play audio to monitor real-time limiting & GR', cssW / 2, cssH / 2 + 3);
    }

    ctx.restore();
  }, [history, ceilingDb, thresholdDb, theme]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="limiter-waveform-canvas"
      className="w-full flex-1 min-h-[78px] rounded-lg block"
    />
  );
};

/**
 * Live 2D Lissajous Stereo Vectorscope Canvas driven purely by real L/R audio samples.
 */
const StereoLissajousCanvas: React.FC<{
  lSamples: number[];
  rSamples: number[];
  widthParam?: number;
  monoCheck?: boolean;
  correlation: number;
}> = ({ lSamples, rSamples, widthParam = 100, monoCheck = false, correlation }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const theme = useStudioThemeSignal();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = readStudioCanvasPalette();
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const rad = Math.min(w, h) * 0.44;

    ctx.fillStyle = palette.canvasBg;
    ctx.fillRect(0, 0, w, h);

    // Subtle polar / L-R diagonal grid
    ctx.strokeStyle = palette.canvasGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy - rad);
    ctx.lineTo(cx, cy + rad);
    ctx.moveTo(cx - rad, cy);
    ctx.lineTo(cx + rad, cy);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(palette.violet, 0.30);
    ctx.beginPath();
    ctx.moveTo(cx - rad * 0.7, cy - rad * 0.7);
    ctx.lineTo(cx + rad * 0.7, cy + rad * 0.7);
    ctx.moveTo(cx + rad * 0.7, cy - rad * 0.7);
    ctx.lineTo(cx - rad * 0.7, cy + rad * 0.7);
    ctx.stroke();

    if (lSamples.length > 0) {
      const sideScale = monoCheck ? 0 : Math.max(0, Math.min(2.2, widthParam / 100));
      ctx.fillStyle = palette.teal;
      ctx.strokeStyle = palette.teal;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < lSamples.length; i++) {
        const rawL = lSamples[i] ?? 0;
        const rawR = rSamples[i] ?? rawL;
        const mid = (rawL + rawR) * 0.5;
        const side = (rawL - rawR) * 0.5 * sideScale;
        const px = cx + side * rad * 1.4;
        const py = cy - mid * rad * 1.4;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = palette.canvasLabel;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('IDLE SCOPE', cx, cy + 3);
    }
  }, [lSamples, rSamples, widthParam, monoCheck, correlation, theme]);

  return (
    <div className="relative w-full h-full flex items-center justify-center rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] overflow-hidden">
      <canvas
        ref={canvasRef}
        data-testid="stereo-vectorscope"
        width={180}
        height={180}
        className="w-full h-full object-contain"
      />
      <span className="absolute top-1 left-1.5 text-[9px] font-mono text-[var(--studio-text-muted)]">L</span>
      <span className="absolute top-1 right-1.5 text-[9px] font-mono text-[var(--studio-text-muted)]">R</span>
      <span
        dir="ltr"
        data-testid="stereo-correlation-readout"
        className={`absolute bottom-1 right-1.5 text-[9px] font-mono px-1 rounded bg-[var(--studio-bg)]/90 border border-[var(--studio-border)] ${
          correlation < 0 ? 'text-[var(--studio-rec-text)]' : 'text-[var(--studio-teal-text)]'
        }`}
      >
        CORR {correlation >= 0 ? `+${correlation.toFixed(2)}` : correlation.toFixed(2)}
      </span>
    </div>
  );
};

interface InlineBandValueProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  disabled?: boolean;
  onCommit: (next: number) => void;
}

const InlineBandValue: React.FC<InlineBandValueProps> = ({
  label,
  value,
  min,
  max,
  step,
  display,
  disabled,
  onCommit,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const commit = () => {
    const normalized = normalizeNumericDigits(draft).trim();
    const parsed = Number(normalized);
    if (normalized.length > 0 && Number.isFinite(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      const decimals = (step.toString().split('.')[1] ?? '').length;
      onCommit(Number(clamped.toFixed(decimals)));
    }
    setEditing(false);
  };

  if (editing && !disabled) {
    return (
      <input
        ref={inputRef}
        type="text"
        inputMode={step < 1 ? 'decimal' : 'numeric'}
        dir="ltr"
        aria-label={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setEditing(false);
          }
        }}
        className="w-full h-4 px-0.5 text-[9px] font-mono text-center rounded bg-[var(--studio-bg)] border border-[var(--studio-teal-border)] text-[var(--studio-teal-text)] focus:outline-none"
      />
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (disabled) return;
        setDraft(step < 1 ? value.toFixed(1) : String(Math.round(value)));
        setEditing(true);
      }}
      dir="ltr"
      aria-label={label}
      className={`w-full text-[9px] font-mono tabular-nums truncate leading-tight rounded px-0.5 hover:bg-[var(--studio-elevated)] ${
        disabled ? 'text-[var(--studio-text-muted)]/60 cursor-not-allowed' : 'text-[var(--studio-teal-text)] cursor-text'
      }`}
    >
      {display}
    </button>
  );
};

export const EffectPluginWindow: React.FC<EffectPluginWindowProps> = React.memo((props) => {
  const {
  effect,
  effectsChain,
  targetName,
  targetVolume,
  trackId,
  bpm,
  isPlaying,
  meters: metersProp,
  lang,
  userPresets,
  onTogglePlay,
  onChange,
  onSelectPlugin,
  onUpdateChain,
  onChangeTargetVolume,
  onClose,
  onSavePreset,
  } = props;
  const liveMeters = useLiveMeters('full', Boolean(isPlaying), false, 240, metersProp === undefined && !props.previewOnly);
  const meters = metersProp ?? liveMeters;
  const meta = EFFECT_CATALOG.find((c) => c.type === effect.type);
  const viewport = useViewportOrientation();
  const isLandscape = viewport.isLandscape;
  const theme = useStudioThemeSignal();
  const palette = useMemo(() => readStudioCanvasPalette(), [theme]);
  const bandColors = useMemo(() => getPaletteBandColors(palette), [palette]);

  const [selectedBand, setSelectedBand] = useState<number>(4);
  const [draggingBand, setDraggingBand] = useState<number | null>(null);
  const [draggingCompThresh, setDraggingCompThresh] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [customPresetName, setCustomPresetName] = useState('');
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [draggedChainIndex, setDraggedChainIndex] = useState<number | null>(null);

  const rememberedBypassRef = useRef<Set<string> | null>(null);
  const eqSvgRef = useRef<SVGSVGElement>(null);
  const compSvgRef = useRef<SVGSVGElement>(null);
  const faderTrackRef = useRef<HTMLDivElement>(null);
  const pinchRef = useRef<{
    pointers: Map<number, { x: number; y: number }>;
    startDist: number;
    startQ: number;
  }>({
    pointers: new Map(),
    startDist: 0,
    startQ: 1.2,
  });

  const activeSlot = effect.activeSlot ?? 'A';
  const reductionDb = meters.fxGainReduction[effect.id] ?? 0;
  const fxLv = meters.fxLevels[effect.id];
  const grHistory = meters.fxReductionHistory[effect.id] ?? [];
  const limHistory = meters.limiterHistory[effect.id] ?? [];
  const allBypassed = isChainAllBypassed(effectsChain);

  const factoryPresets = useMemo(
    () => EFFECT_PLUGIN_PRESETS.filter((pr) => pr.effectType === effect.type),
    [effect.type]
  );
  const matchingUserPresets = useMemo(
    () => filterUserPresetsForEffect(effect.type, userPresets),
    [effect.type, userPresets]
  );

  const scopeData = trackId
    ? meters.trackStereoScope[trackId] ?? meters.masterStereoScope
    : meters.masterStereoScope;
  const spectrum = trackId ? meters.trackSpectra[trackId] ?? meters.spectrum : meters.spectrum;

  const trackOutLin = trackId ? meters.trackPeaks[trackId] ?? 0 : Math.max(meters.peakL, meters.peakR);
  const trackInLin = trackId ? meters.trackInputPeaks[trackId] ?? trackOutLin : meters.masterInputPeak;
  const inputMeterDb = fxLv ? fxLv.inDb : trackInLin > 0.0001 ? gainToDb(trackInLin) : -60;
  const outputMeterPctL = trackId ? linearToMeterPct(trackOutLin) : linearToMeterPct(meters.peakL);
  const outputMeterPctR = trackId ? linearToMeterPct(trackOutLin) : linearToMeterPct(meters.peakR);
  const inputMeterPct = fxLv ? dbToMeterPct(fxLv.inDb) : linearToMeterPct(trackInLin);
  const targetVolDb = targetVolume > 0.001 ? gainToDb(targetVolume) : -60;

  const updateParams = (patch: Record<string, number>) => {
    const nextParams =
      effect.type === 'parametric-eq'
        ? materializeAndPatchEq8Params(effect.params, patch)
        : { ...effect.params, ...patch };
    onChange({
      ...effect,
      params: nextParams,
    });
  };

  const handleToggleAB = (slot: 'A' | 'B') => {
    onChange(swapEffectABSlot(effect, slot));
  };

  const handleCopyAToB = () => {
    onChange(copyEffectAToB(effect));
  };

  const handleReset = () => {
    if (!meta) return;
    const defaults: Record<string, number> = {};
    meta.params.forEach((pm) => {
      defaults[pm.key] = pm.defaultValue;
    });
    onChange(
      effect.type === 'parametric-eq'
        ? { ...effect, params: materializeAndPatchEq8Params({}, defaults) }
        : { ...effect, params: defaults }
    );
  };

  const handleApplyPresetId = (val: string) => {
    if (!val) return;
    const fac = factoryPresets.find((pr) => pr.id === val);
    if (fac) {
      onChange(applyPresetParamsToEffect(effect, fac.params));
      return;
    }
    const usr = matchingUserPresets.find((u) => u.id === val);
    if (usr && usr.effects[0]) {
      onChange(applyPresetParamsToEffect(effect, usr.effects[0].params));
    }
  };

  const handleToggleBypassAll = () => {
    const { nextEffects, nextRememberedIds } = toggleBypassAllEffects(
      effectsChain,
      rememberedBypassRef.current
    );
    rememberedBypassRef.current = nextRememberedIds;
    onUpdateChain(nextEffects);
  };

  const handleToggleChainItemPower = (targetId: string) => {
    onUpdateChain(
      effectsChain.map((item) =>
        item.id === targetId ? { ...item, enabled: !item.enabled } : item
      )
    );
  };

  const handleMoveChainItem = (fromIdx: number, dir: -1 | 1) => {
    const toIdx = fromIdx + dir;
    if (toIdx < 0 || toIdx >= effectsChain.length) return;
    onUpdateChain(reorderEffectChain(effectsChain, fromIdx, toIdx));
  };

  const eqBands: Eq8BandConfig[] = useMemo(
    () => (effect.type === 'parametric-eq' ? extractEq8Bands(effect.params) : []),
    [effect.type, effect.params]
  );

  const eqResponsePoints = useMemo(() => {
    if (effect.type !== 'parametric-eq') return '';
    const pts: string[] = [];
    const samples = 96;
    for (let i = 0; i <= samples; i++) {
      const f = Math.pow(10, LOG_MIN + (i / samples) * (LOG_MAX - LOG_MIN));
      const db = computeEq8TotalResponseDb(eqBands, f, 48000);
      pts.push(`${freqToX(f, 600).toFixed(1)},${gainToY(db, 220).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [effect.type, eqBands]);

  const eqAreaPath = useMemo(() => {
    if (!eqResponsePoints) return '';
    return `M 0,110 L ${eqResponsePoints.replace(/ /g, ' L ')} L 600,110 Z`;
  }, [eqResponsePoints]);

  const spectrumPolyline = useMemo(() => {
    if (!spectrum || spectrum.length === 0) return '';
    const binCount = spectrum.length;
    const pts: string[] = ['0,220'];
    for (let i = 1; i < binCount; i++) {
      const freq = Math.max(22, (i / binCount) * 20000);
      const x = freqToX(freq, 600);
      const y = 220 - (spectrum[i] / 255) * 195;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    pts.push('600,220');
    return pts.join(' ');
  }, [spectrum]);

  const activeBand = eqBands[selectedBand - 1];

  const handleEqPointer = (clientX: number, clientY: number, bandIndex: number) => {
    const svg = eqSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * 600;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * 220;
    const freq = xToFreq(x, 600);
    const band = eqBands[bandIndex - 1];
    const isFilter = band && (band.type === 'highpass' || band.type === 'lowpass');
    const gain = isFilter ? 0 : yToGain(y, 220);
    updateParams({
      [`b${bandIndex}Freq`]: freq,
      [`b${bandIndex}Gain`]: gain,
    });
  };

  const handleFaderPointer = (clientY: number) => {
    const el = faderTrackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    onChangeTargetVolume(Number((ratio * 1.25).toFixed(3)));
  };

  const renderLeftInputStrip = () => {
    const hasInputTrim = effect.params.inputGain !== undefined || effect.type === 'compressor' || effect.type === 'limiter';
    const trimVal = effect.params.inputGain ?? 0;

    return (
      <div
        className="w-[56px] shrink-0 border-r border-[var(--studio-border)] studio-glass-panel flex flex-col items-center py-1.5 px-1 justify-between gap-1"
        aria-label="Input Section"
      >
        <span className="text-[9px] font-bold tracking-wider text-[var(--studio-text-muted)]">INPUT</span>

        {hasInputTrim ? (
          <RotaryKnob
            label="TRIM"
            value={trimVal}
            min={-18}
            max={18}
            step={0.5}
            defaultValue={0}
            unit="dB"
            size="sm"
            bipolar
            color={palette.blue}
            onChange={(val) => updateParams({ inputGain: val })}
          />
        ) : (
          <div className="text-[9px] font-mono text-[var(--studio-blue-text)] text-center">PRE</div>
        )}

        <div className="flex-1 min-h-[70px] w-full flex items-center justify-center gap-1 py-1">
          <div className="w-2.5 h-full rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] overflow-hidden flex flex-col justify-end">
            <div
              data-testid="fx-input-meter"
              className="w-full transition-all duration-75"
              style={{
                height: `${inputMeterPct}%`,
                background: 'linear-gradient(to top, var(--studio-blue), var(--studio-teal), var(--studio-rec))',
              }}
            />
          </div>
          <div className="w-2.5 h-full rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] overflow-hidden flex flex-col justify-end">
            <div
              className="w-full transition-all duration-75"
              style={{
                height: `${inputMeterPct}%`,
                background: 'linear-gradient(to top, var(--studio-blue), var(--studio-teal), var(--studio-rec))',
              }}
            />
          </div>
        </div>

        <span dir="ltr" className="text-[9px] font-mono text-[var(--studio-teal-text)] tabular-nums text-center">
          {formatDbStr(inputMeterDb)}
        </span>
      </div>
    );
  };

  const renderRightOutputStrip = () => {
    const faderPct = Math.max(0, Math.min(100, (targetVolume / 1.25) * 100));

    return (
      <div
        className="w-[62px] shrink-0 border-l border-[var(--studio-border)] studio-glass-panel flex flex-col items-center py-1.5 px-1 justify-between gap-1"
        aria-label="Output Section"
      >
        <span className="text-[9px] font-bold tracking-wider text-[var(--studio-text-muted)]">OUTPUT</span>

        <div className="flex-1 min-h-[90px] w-full flex items-stretch justify-center gap-2 py-1">
          {/* Stereo L/R Output Bars */}
          <div className="flex gap-0.5 h-full">
            <div className="w-2 h-full rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] overflow-hidden flex flex-col justify-end">
              <div
                data-testid="fx-output-meter-l"
                className="w-full transition-all duration-75"
                style={{
                  height: `${outputMeterPctL}%`,
                  background: 'linear-gradient(to top, var(--studio-violet), var(--studio-teal), var(--studio-rec))',
                }}
              />
            </div>
            <div className="w-2 h-full rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] overflow-hidden flex flex-col justify-end">
              <div
                data-testid="fx-output-meter-r"
                className="w-full transition-all duration-75"
                style={{
                  height: `${outputMeterPctR}%`,
                  background: 'linear-gradient(to top, var(--studio-violet), var(--studio-teal), var(--studio-rec))',
                }}
              />
            </div>
          </div>

          {/* Interactive Output Volume Fader */}
          <div
            ref={faderTrackRef}
            role="slider"
            tabIndex={0}
            aria-label="Target Output Volume Fader"
            aria-valuemin={0}
            aria-valuemax={1.25}
            aria-valuenow={targetVolume}
            onPointerDown={(e) => {
              e.stopPropagation();
              handleFaderPointer(e.clientY);
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            }}
            onPointerMove={(e) => {
              if (e.buttons > 0) handleFaderPointer(e.clientY);
            }}
            onDoubleClick={() => onChangeTargetVolume(1)}
            className="touch-hit-44 relative w-5 h-full flex items-center justify-center cursor-ns-resize touch-none"
          >
            <div className="w-1.5 h-full rounded-full bg-[var(--studio-bg)] border border-[var(--studio-border)] relative overflow-hidden">
              <div
                className="absolute bottom-0 left-0 right-0 bg-[var(--studio-violet)]"
                style={{ height: `${faderPct}%` }}
              />
            </div>
            <div
              className="studio-fader-cap absolute left-0 right-0 h-3 rounded border-[var(--studio-violet)] shadow"
              style={{ bottom: `calc(${faderPct}% - 6px)` }}
            />
          </div>
        </div>

        <span dir="ltr" className="text-[9px] font-mono text-[var(--studio-teal-text)] tabular-nums">
          {formatMixerDb(targetVolume)}
        </span>
      </div>
    );
  };

  const renderSpecializedBody = () => {
    const p = effect.params;

    if (PRO_TYPES.includes(effect.type)) {
      const panel = <ProPanel effect={effect} onParams={updateParams} onChange={onChange} full={!props.previewOnly} />;
      return props.previewOnly ? panel : <FitPanel>{panel}</FitPanel>;
    }

    if (isFilterPanel(effect.type)) {
      const panel = <FilterPanel effect={effect} onParams={updateParams} onChange={onChange} full={!props.previewOnly} />;
      return props.previewOnly ? panel : <FitPanel>{panel}</FitPanel>;
    }

    if (effect.type === 'autotune') {
      return (
        <AutoTunePanel
          effectId={effect.id}
          params={p}
          onChange={updateParams}
          isPlaying={Boolean(isPlaying)}
          compact={Boolean(props.previewOnly)}
          lang={lang}
        />
      );
    }

    if (effect.type === 'parametric-eq') {
      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1">
          {/* Interactive 8-Band Frequency Curve (>= 55% height in Landscape 844x390) */}
          <div className="flex-1 min-h-[218px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-0.5 relative overflow-hidden flex flex-col">
            <svg
              ref={eqSvgRef}
              data-testid="eq-curve-svg"
              viewBox="0 0 600 220"
              preserveAspectRatio="none"
              className="w-full h-full flex-1 min-h-[216px] select-none touch-none"
              onWheel={(e) => {
                if (!activeBand) return;
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.25 : -0.25;
                const nextQ = Math.max(0.3, Math.min(10, Number((activeBand.q + delta).toFixed(1))));
                updateParams({ [`b${activeBand.index}Q`]: nextQ });
              }}
              onPointerDown={(e) => {
                pinchRef.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (pinchRef.current.pointers.size === 2 && activeBand) {
                  const pts = Array.from(pinchRef.current.pointers.values());
                  pinchRef.current.startDist = Math.max(
                    8,
                    Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
                  );
                  pinchRef.current.startQ = activeBand.q;
                }
              }}
              onPointerMove={(e) => {
                if (pinchRef.current.pointers.has(e.pointerId)) {
                  pinchRef.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                }
                if (pinchRef.current.pointers.size >= 2 && activeBand) {
                  const pts = Array.from(pinchRef.current.pointers.values());
                  const dist = Math.max(
                    8,
                    Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
                  );
                  const ratio = pinchRef.current.startDist / dist;
                  const nextQ = Math.max(
                    0.3,
                    Math.min(10, Number((pinchRef.current.startQ * ratio).toFixed(1)))
                  );
                  updateParams({ [`b${activeBand.index}Q`]: nextQ });
                  return;
                }
                if (draggingBand !== null) {
                  handleEqPointer(e.clientX, e.clientY, draggingBand);
                }
              }}
              onPointerUp={(e) => {
                pinchRef.current.pointers.delete(e.pointerId);
                setDraggingBand(null);
              }}
              onPointerCancel={(e) => {
                pinchRef.current.pointers.delete(e.pointerId);
                setDraggingBand(null);
              }}
              onPointerLeave={() => setDraggingBand(null)}
            >
              <defs>
                <linearGradient id="eqSpecFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={palette.blue} stopOpacity="0.45" />
                  <stop offset="100%" stopColor={palette.violet} stopOpacity="0.06" />
                </linearGradient>
                <linearGradient id="eqCurveFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={palette.teal} stopOpacity="0.24" />
                  <stop offset="100%" stopColor={palette.violet} stopOpacity="0.04" />
                </linearGradient>
              </defs>

              {[30, 60, 100, 250, 500, 1000, 2500, 5000, 10000, 16000].map((f) => {
                const x = freqToX(f, 600);
                return (
                  <g key={f}>
                    <line x1={x} y1={0} x2={x} y2={220} stroke="var(--studio-canvas-grid)" />
                    <text x={x + 2} y={214} fill="var(--studio-canvas-label)" fontSize="9" fontFamily="monospace">
                      {f >= 1000 ? `${f / 1000}k` : f}
                    </text>
                  </g>
                );
              })}

              {[-12, -6, 0, 6, 12].map((db) => {
                const y = gainToY(db, 220);
                return (
                  <g key={db}>
                    <line
                      x1={0}
                      y1={y}
                      x2={600}
                      y2={y}
                      stroke={db === 0 ? 'var(--studio-border)' : 'var(--studio-canvas-grid)'}
                      strokeDasharray={db === 0 ? '4 4' : undefined}
                    />
                    <text x={4} y={y - 3} fill="var(--studio-canvas-label)" fontSize="9" fontFamily="monospace">
                      {db > 0 ? `+${db}` : db} dB
                    </text>
                  </g>
                );
              })}

              {spectrumPolyline && (
                <polygon
                  data-testid="eq-fft-spectrum"
                  points={spectrumPolyline}
                  fill="url(#eqSpecFill)"
                  stroke={palette.blue}
                  strokeOpacity="0.6"
                  strokeWidth="1"
                />
              )}

              {eqAreaPath && <path d={eqAreaPath} fill="url(#eqCurveFill)" />}
              {eqResponsePoints && (
                <polyline
                  fill="none"
                  stroke={palette.teal}
                  strokeWidth="2.4"
                  points={eqResponsePoints}
                />
              )}

              {eqBands.map((b) => {
                const cx = freqToX(b.freq, 600);
                const cy =
                  b.type === 'highpass' || b.type === 'lowpass'
                    ? gainToY(0, 220)
                    : gainToY(b.gain, 220);
                const color = bandColors[(b.index - 1) % bandColors.length];
                const isSel = selectedBand === b.index;
                return (
                  <g
                    key={b.index}
                    data-testid={`eq-band-node-${b.index}`}
                    className="cursor-grab active:cursor-grabbing"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedBand(b.index);
                      setDraggingBand(b.index);
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }}
                    onPointerUp={() => setDraggingBand(null)}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSel ? 12 : 9}
                      fill={b.enabled ? color : palette.textMuted}
                      fillOpacity={b.enabled ? 0.94 : 0.55}
                      stroke={isSel ? 'var(--studio-text-strong)' : 'var(--studio-border)'}
                      strokeWidth={isSel ? 2 : 1.5}
                    />
                    <text
                      x={cx}
                      y={cy + 3.5}
                      textAnchor="middle"
                      fill="var(--studio-accent-contrast)"
                      fontSize="9.5"
                      fontWeight="bold"
                    >
                      {b.index}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* 8 Editable Bottom Band Columns (ACE EQ Spec — zero scroll) */}
          <div
            className={`shrink-0 grid gap-1 ${
              isLandscape ? 'grid-cols-8 h-[78px]' : 'grid-cols-4'
            }`}
          >
            {eqBands.map((b) => {
              const color = bandColors[(b.index - 1) % bandColors.length];
              const isSel = selectedBand === b.index;
              const isFilter = b.type === 'highpass' || b.type === 'lowpass';
              return (
                <div
                  key={b.index}
                  onClick={() => setSelectedBand(b.index)}
                  className={`rounded-lg border px-1 py-1 flex flex-col justify-between transition-colors ${
                    isSel
                      ? 'bg-[var(--studio-elevated)] border-[var(--studio-violet)]'
                      : 'bg-[var(--studio-surface)] border-[var(--studio-border)] hover:border-[var(--studio-violet)]/50'
                  } ${!b.enabled ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        aria-label={`Toggle EQ Band ${b.index}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          updateParams({ [`b${b.index}On`]: b.enabled ? 0 : 1 });
                        }}
                        className="w-3 h-3 rounded-full shrink-0 border border-black/30"
                        style={{ backgroundColor: b.enabled ? color : 'var(--studio-text-muted)' }}
                      />
                      <span className="text-[9px] font-bold text-[var(--studio-text-strong)]">B{b.index}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Cycle EQ Band ${b.index} Type`}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateParams({ [`b${b.index}Type`]: (b.typeCode + 1) % 5 });
                      }}
                      className="text-[8px] font-mono px-1 py-0.5 rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text)] hover:border-[var(--studio-teal)]"
                    >
                      {EQ_TYPE_SHORT[b.typeCode] ?? 'Bell'}
                    </button>
                  </div>

                  <InlineBandValue
                    label={`Band ${b.index} Freq`}
                    value={b.freq}
                    min={20}
                    max={20000}
                    step={1}
                    display={b.freq >= 1000 ? `${(b.freq / 1000).toFixed(2)}k` : `${Math.round(b.freq)}Hz`}
                    onCommit={(val) => updateParams({ [`b${b.index}Freq`]: val })}
                  />

                  <InlineBandValue
                    label={`Band ${b.index} Gain`}
                    value={b.gain}
                    min={-18}
                    max={18}
                    step={0.1}
                    disabled={isFilter}
                    display={isFilter ? '0.0 dB' : `${b.gain > 0 ? `+${b.gain.toFixed(1)}` : b.gain.toFixed(1)}dB`}
                    onCommit={(val) => updateParams({ [`b${b.index}Gain`]: val })}
                  />

                  <InlineBandValue
                    label={`Band ${b.index} Q`}
                    value={b.q}
                    min={0.3}
                    max={10}
                    step={0.1}
                    display={`Q ${b.q.toFixed(1)}`}
                    onCommit={(val) => updateParams({ [`b${b.index}Q`]: val })}
                  />
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    if (effect.type === 'compressor') {
      const thresh = p.threshold ?? -18;
      const ratio = Math.max(1, p.ratio ?? 4);
      const knee = p.knee ?? 6;
      const makeup = p.makeup ?? 3;
      const attack = p.attack ?? 12;
      const release = p.release ?? 160;
      const outputGain = p.outputGain ?? 0;

      const curvePts: string[] = [];
      for (let db = -48; db <= 0; db += 2) {
        const outDb = computeCompressorTransferDb(db, thresh, ratio, knee, makeup);
        const x = ((db + 48) / 48) * 180;
        const y = 128 - ((Math.max(-48, Math.min(0, outDb)) + 48) / 48) * 120;
        curvePts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
      const threshX = ((thresh + 48) / 48) * 180;
      const threshY = 128 - ((Math.max(-48, Math.min(0, thresh + makeup)) + 48) / 48) * 120;

      const grPts = grHistory.map((gr, idx) => {
        const x = (idx / Math.max(1, grHistory.length - 1)) * 220;
        const y = Math.min(70, Math.max(18, (gr / 18) * 50 + 18));
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });

      const handleCompDrag = (clientX: number) => {
        const svg = compSvgRef.current;
        if (!svg) return;
        const rect = svg.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        const nextThresh = Math.max(-48, Math.min(0, Number((-48 + normX * 48).toFixed(1))));
        updateParams({ threshold: nextThresh });
      };

      return (
        <div
          className={`flex-1 min-h-0 grid gap-2 ${
            isLandscape ? 'grid-cols-12' : 'grid-cols-1'
          }`}
        >
          {/* Left 4x2 56px RotaryKnobs */}
          <div
            className={`${
              isLandscape ? 'col-span-6' : ''
            } rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-2 grid grid-cols-3 sm:grid-cols-4 place-items-center gap-1`}
          >
            <RotaryKnob
              label="Threshold"
              value={thresh}
              min={-48}
              max={0}
              step={0.5}
              defaultValue={-18}
              unit="dB"
              size="fx"
              color={palette.violet}
              onChange={(v) => updateParams({ threshold: v })}
            />
            <RotaryKnob
              label="Ratio"
              value={ratio}
              min={1}
              max={20}
              step={0.5}
              defaultValue={4}
              unit=":1"
              size="fx"
              color={palette.blue}
              onChange={(v) => updateParams({ ratio: v })}
            />
            <RotaryKnob
              label="Attack"
              value={attack}
              min={1}
              max={120}
              step={1}
              defaultValue={12}
              unit="ms"
              size="fx"
              color={palette.teal}
              onChange={(v) => updateParams({ attack: v })}
            />
            <RotaryKnob
              label="Release"
              value={release}
              min={20}
              max={800}
              step={5}
              defaultValue={160}
              unit="ms"
              size="fx"
              color={palette.teal}
              onChange={(v) => updateParams({ release: v })}
            />
            <RotaryKnob
              label="Knee"
              value={knee}
              min={0}
              max={24}
              step={1}
              defaultValue={6}
              unit="dB"
              size="fx"
              color={palette.violetLight}
              onChange={(v) => updateParams({ knee: v })}
            />
            <RotaryKnob
              label="Makeup"
              value={makeup}
              min={0}
              max={24}
              step={0.5}
              defaultValue={3}
              unit="dB"
              size="fx"
              color={palette.violet}
              onChange={(v) => updateParams({ makeup: v })}
            />
            <RotaryKnob
              label="Output"
              value={outputGain}
              min={-12}
              max={12}
              step={0.5}
              defaultValue={0}
              unit="dB"
              size="fx"
              bipolar
              color={palette.blue}
              onChange={(v) => updateParams({ outputGain: v })}
            />
            <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-bg)] px-2.5 py-2 flex flex-col items-center justify-center">
              <span className="text-[9px] font-mono text-[var(--studio-text-muted)]">GR NOW</span>
              <span dir="ltr" className="text-sm font-mono font-bold text-[var(--studio-rec-text)] tabular-nums">
                -{reductionDb.toFixed(1)} dB
              </span>
            </div>
          </div>

          {/* Right Transfer Curve + Live GR Time Graph + GR Meter */}
          <div className={`${isLandscape ? 'col-span-6' : ''} flex flex-col gap-1.5 min-h-0`}>
            <div className="flex-1 min-h-[120px] flex gap-1.5">
              <div className="flex-1 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-1.5">
                <svg
                  ref={compSvgRef}
                  data-testid="comp-transfer-svg"
                  viewBox="0 0 185 132"
                  className="w-full h-full touch-none select-none"
                  onPointerMove={(e) => {
                    if (draggingCompThresh) handleCompDrag(e.clientX);
                  }}
                  onPointerUp={() => setDraggingCompThresh(false)}
                  onPointerLeave={() => setDraggingCompThresh(false)}
                >
                  <line x1={0} y1={128} x2={180} y2={8} stroke="var(--studio-canvas-grid)" strokeDasharray="3 3" />
                  <polyline fill="none" stroke={palette.teal} strokeWidth="2.4" points={curvePts.join(' ')} />
                  <line x1={threshX} y1={0} x2={threshX} y2={132} stroke={palette.violet} strokeDasharray="2 3" />
                  <circle
                    data-testid="comp-threshold-handle"
                    cx={threshX}
                    cy={threshY}
                    r={7}
                    fill={palette.violet}
                    stroke="var(--studio-accent-contrast)"
                    strokeWidth={1.8}
                    className="cursor-ew-resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDraggingCompThresh(true);
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }}
                    onPointerUp={() => setDraggingCompThresh(false)}
                  />
                  <text x={5} y={12} fill="var(--studio-canvas-label)" fontSize="9" fontFamily="monospace">
                    {ratio}:1 · Thresh {thresh}dB
                  </text>
                </svg>
              </div>

              {/* Vertical GR Bar */}
              <div className="w-12 shrink-0 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-1.5 flex flex-col items-center justify-between">
                <span className="text-[8px] font-mono text-[var(--studio-text-muted)]">GR</span>
                <div className="w-4 flex-1 my-1 bg-[var(--studio-surface)] rounded border border-[var(--studio-border)] overflow-hidden flex flex-col justify-start">
                  <div
                    data-testid="fx-gr-meter"
                    className="w-full bg-gradient-to-b from-[var(--studio-rec)] to-[var(--studio-violet)] transition-all duration-75"
                    style={{ height: `${Math.min(100, (reductionDb / 18) * 100)}%` }}
                  />
                </div>
                <span dir="ltr" className="text-[8px] font-mono text-[var(--studio-rec-text)] tabular-nums">
                  -{reductionDb.toFixed(1)}
                </span>
              </div>
            </div>

            {/* Live Gain Reduction Trace (TonalBrain Center GR Trace) */}
            <div className="h-[88px] shrink-0 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-1.5 flex flex-col">
              <div className="flex items-center justify-between text-[9px] font-mono px-0.5 pb-0.5">
                <span className="text-[var(--studio-text-muted)]">0 dB</span>
                <span dir="ltr" className="text-[var(--studio-teal-text)] font-semibold">
                  -{reductionDb.toFixed(1)} dB Gain Reduction
                </span>
              </div>
              <svg viewBox="0 16 220 56" preserveAspectRatio="none" className="w-full flex-1">
                <line x1={0} y1={18} x2={220} y2={18} stroke="var(--studio-canvas-grid)" />
                {grPts.length > 1 ? (
                  <polyline
                    data-testid="comp-gr-trace"
                    fill="none"
                    stroke={palette.teal}
                    strokeWidth="2"
                    points={grPts.join(' ')}
                  />
                ) : (
                  <line x1={0} y1={18} x2={220} y2={18} stroke={palette.teal} strokeOpacity="0.45" />
                )}
              </svg>
            </div>
          </div>
        </div>
      );
    }

    if (effect.type === 'limiter') {
      const inputGain = p.inputGain ?? p.gain ?? 2.5;
      const threshold = p.threshold ?? -3;
      const ceiling = p.ceiling ?? -0.3;
      const release = p.release ?? 60;
      const lookahead = p.lookahead ?? 3;
      const truePeak = (p.truePeak ?? 1) >= 0.5;
      const outputGain = p.outputGain ?? 0;

      const inDbNow = fxLv?.inDb ?? -60;
      const outDbNow = fxLv?.outDb ?? -60;

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          {/* Top Real-Time Canvas Waveform + Gain Reduction Graph & Meters */}
          <div className="flex-1 min-h-[146px] flex gap-1.5">
            <div className="flex-1 rounded-xl border border-[var(--studio-border)] studio-glass-card bg-[var(--studio-canvas-bg)] p-2 flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-1 text-[10px] font-mono flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-[var(--studio-text-strong)] font-semibold tracking-wide">LIMITER MONITOR</span>
                  <span dir="ltr" className="text-[9px] text-[var(--studio-rec-text)]">
                    Ceil {ceiling.toFixed(1)} dB
                  </span>
                  <span dir="ltr" className="text-[9px] text-[var(--studio-violet-light)]">
                    Thr {threshold.toFixed(1)} dB
                  </span>
                  <span dir="ltr" className="text-[9px] text-[var(--studio-teal-text)]">
                    Lookahead {lookahead.toFixed(1)} ms
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="limiter-mode-badge"
                    onClick={() => updateParams({ truePeak: truePeak ? 0 : 1 })}
                    className={`px-2 py-0.5 rounded text-[9px] font-bold border ${
                      truePeak
                        ? 'bg-[var(--studio-accent)] border-[var(--studio-accent-ring)] text-[var(--studio-accent-contrast)]'
                        : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                    }`}
                  >
                    {truePeak
                      ? meters.limiterEngineMode === 'native-fallback'
                        ? 'Sample Peak'
                        : 'True Peak (4x OS)'
                      : 'Sample Peak'}
                  </button>
                  <span className="text-[9px] text-[var(--studio-text-muted)]">
                    {meters.limiterEngineMode === 'audioworklet-4x-os'
                      ? 'Worklet'
                      : meters.limiterEngineMode === 'scriptprocessor-4x-os'
                      ? 'DSP 4x'
                      : 'Native'}
                  </span>
                </div>
              </div>

              <LimiterWaveformCanvas
                history={limHistory}
                ceilingDb={ceiling}
                thresholdDb={threshold}
              />
            </div>

            {/* 3 Vertical LSP Meters: GR / IN / OUT */}
            <div className="w-[128px] shrink-0 rounded-xl border border-[var(--studio-border)] studio-glass-card bg-[var(--studio-canvas-bg)] p-1.5 flex flex-col gap-1">
              <div className="flex-1 min-h-0 grid grid-cols-3 gap-1">
                <div className="flex flex-col items-center">
                  <span className="text-[8px] font-mono text-[var(--studio-text-muted)]">GR</span>
                  <div className="w-3 flex-1 my-1 bg-[var(--studio-surface)] rounded border border-[var(--studio-border)] overflow-hidden flex flex-col justify-start">
                    <div
                      data-testid="fx-gr-meter"
                      className="w-full bg-[var(--studio-rec)]/85 transition-all duration-75"
                      style={{ height: `${Math.min(100, (reductionDb / 18) * 100)}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-col items-center">
                  <span className="text-[8px] font-mono text-[var(--studio-text-muted)]">IN</span>
                  <div className="w-3 flex-1 my-1 bg-[var(--studio-surface)] rounded border border-[var(--studio-border)] overflow-hidden flex flex-col justify-end">
                    <div
                      className="w-full bg-[var(--studio-blue)] transition-all duration-75"
                      style={{ height: `${dbToMeterPct(inDbNow)}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-col items-center">
                  <span className="text-[8px] font-mono text-[var(--studio-text-muted)]">OUT</span>
                  <div className="w-3 flex-1 my-1 bg-[var(--studio-surface)] rounded border border-[var(--studio-border)] overflow-hidden flex flex-col justify-end">
                    <div
                      className="w-full bg-[var(--studio-teal)] transition-all duration-75"
                      style={{ height: `${dbToMeterPct(outDbNow)}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1 items-center text-center">
                <span dir="ltr" className="text-[8px] font-mono text-[var(--studio-rec-text)] tabular-nums">
                  -{reductionDb.toFixed(1)}
                </span>
                {inDbNow <= -59 && outDbNow <= -59 ? (
                  <span dir="ltr" className="col-span-2 text-[8px] font-mono text-[var(--studio-text-muted)] whitespace-nowrap">
                    No signal
                  </span>
                ) : (
                  <>
                    <span dir="ltr" className="text-[8px] font-mono text-[var(--studio-blue-text)] tabular-nums">
                      {inDbNow <= -59 ? 'No sig' : inDbNow.toFixed(1)}
                    </span>
                    <span dir="ltr" className="text-[8px] font-mono text-[var(--studio-teal-text)] tabular-nums">
                      {outDbNow <= -59 ? 'No sig' : outDbNow.toFixed(1)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 6 LSP Limiter RotaryKnobs (56px) */}
          <div className="shrink-0 rounded-xl border border-[var(--studio-border)] studio-glass-card p-2 grid grid-cols-3 sm:grid-cols-6 place-items-center gap-1">
            <RotaryKnob
              label="Input"
              value={inputGain}
              min={0}
              max={18}
              step={0.5}
              defaultValue={2.5}
              unit="dB"
              size="fx"
              color={palette.blue}
              onChange={(v) => updateParams({ inputGain: v, gain: v })}
            />
            <RotaryKnob
              label="Threshold"
              value={threshold}
              min={-24}
              max={0}
              step={0.5}
              defaultValue={-3}
              unit="dB"
              size="fx"
              color={palette.violet}
              onChange={(v) => updateParams({ threshold: v })}
            />
            <RotaryKnob
              label="Ceiling"
              value={ceiling}
              min={-6}
              max={0}
              step={0.1}
              defaultValue={-0.3}
              unit="dB"
              size="fx"
              color={palette.rec}
              onChange={(v) => updateParams({ ceiling: v })}
            />
            <RotaryKnob
              label="Release"
              value={release}
              min={10}
              max={500}
              step={5}
              defaultValue={60}
              unit="ms"
              size="fx"
              color={palette.teal}
              onChange={(v) => updateParams({ release: v })}
            />
            <RotaryKnob
              label="Lookahead"
              value={lookahead}
              min={0}
              max={10}
              step={0.5}
              defaultValue={3}
              unit="ms"
              size="fx"
              color={palette.violetLight}
              onChange={(v) => updateParams({ lookahead: v })}
            />
            <RotaryKnob
              label="Output"
              value={outputGain}
              min={-12}
              max={6}
              step={0.5}
              defaultValue={0}
              unit="dB"
              size="fx"
              bipolar
              color={palette.teal}
              onChange={(v) => updateParams({ outputGain: v })}
            />
          </div>
        </div>
      );
    }

    if (effect.type === 'saturation' || effect.type === 'distortion') {
      const distType = Math.round(p.distType ?? (effect.type === 'distortion' ? 2 : 0));
      const drive = p.drive ?? 30;
      const tone = p.tone ?? 9000;
      const mix = p.mix ?? 65;
      const outputGain = p.outputGain ?? 0;

      const curve = makeSaturationTransferCurve(distType, drive);
      const pts: string[] = [];
      for (let i = 0; i < curve.length; i += 16) {
        const x = (i / (curve.length - 1)) * 180;
        const y = 55 - curve[i] * 45;
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          {/* Mode Selector Strip */}
          <div className="shrink-0 flex flex-wrap items-center gap-1.5">
            {SAT_MODE_NAMES.map((name, idx) => (
              <button
                key={name}
                type="button"
                onClick={() => updateParams({ distType: idx })}
                className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                  distType === idx
                    ? 'bg-[var(--studio-accent)] border-[var(--studio-accent-ring)] text-[var(--studio-accent-contrast)]'
                    : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:border-[var(--studio-violet)]'
                }`}
              >
                {name}
              </button>
            ))}
          </div>

          {effect.type === 'distortion' ? (
            <div className="flex-1 min-h-[120px]">
              <EffectLiveVisual
                type="distortion"
                params={p}
                enabled={effect.enabled !== false}
                animate={!props.previewOnly}
                className="h-full"
              />
            </div>
          ) : (
            <>
          {/* Transfer Curve + Tape Reels + Live Stereo Lissajous Scope */}
          <div className="flex-1 min-h-[120px] grid grid-cols-12 gap-1.5">
            <div className="col-span-4 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-1">
              <svg data-testid="saturation-curve-svg" viewBox="0 0 180 110" className="w-full h-full">
                <line x1={0} y1={55} x2={180} y2={55} stroke="var(--studio-canvas-grid)" />
                <line x1={90} y1={0} x2={90} y2={110} stroke="var(--studio-canvas-grid)" />
                <polyline fill="none" stroke={palette.teal} strokeWidth="2.4" points={pts.join(' ')} />
              </svg>
            </div>

            <div className="col-span-4 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-1 flex items-center justify-center">
              <svg viewBox="0 0 180 96" className="w-full h-full">
                <g className={isPlaying ? 'origin-[52px_42px] animate-[spin_4s_linear_infinite]' : ''}>
                  <circle cx={52} cy={42} r={26} fill="var(--studio-surface)" stroke={palette.violet} strokeWidth="2.2" />
                  <circle cx={52} cy={42} r={7} fill="var(--studio-bg)" stroke={palette.teal} strokeWidth="1.5" />
                  <circle cx={52} cy={24} r={3.5} fill="var(--studio-border)" />
                  <circle cx={37} cy={51} r={3.5} fill="var(--studio-border)" />
                  <circle cx={67} cy={51} r={3.5} fill="var(--studio-border)" />
                </g>
                <g className={isPlaying ? 'origin-[128px_42px] animate-[spin_4s_linear_infinite]' : ''}>
                  <circle cx={128} cy={42} r={26} fill="var(--studio-surface)" stroke={palette.violet} strokeWidth="2.2" />
                  <circle cx={128} cy={42} r={7} fill="var(--studio-bg)" stroke={palette.teal} strokeWidth="1.5" />
                  <circle cx={128} cy={24} r={3.5} fill="var(--studio-border)" />
                  <circle cx={113} cy={51} r={3.5} fill="var(--studio-border)" />
                  <circle cx={143} cy={51} r={3.5} fill="var(--studio-border)" />
                </g>
                <line x1={38} y1={68} x2={142} y2={68} stroke={palette.blue} strokeWidth="1.5" />
                <rect x={78} y={72} width={24} height={9} rx={3} fill="var(--studio-elevated)" stroke={palette.violet} />
              </svg>
            </div>

            <div className="col-span-4 min-h-0">
              <StereoLissajousCanvas
                lSamples={scopeData.l}
                rSamples={scopeData.r}
                correlation={scopeData.correlation}
              />
            </div>
          </div>
            </>
          )}

          {/* 4 56px Knobs */}
          <div className="shrink-0 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-2 grid grid-cols-2 sm:grid-cols-4 place-items-center gap-1">
            <RotaryKnob
              label="Drive"
              value={drive}
              min={0}
              max={100}
              step={1}
              defaultValue={30}
              unit="%"
              size="fx"
              color={palette.violet}
              onChange={(v) => updateParams({ drive: v })}
            />
            <RotaryKnob
              label="Tone LP"
              value={tone}
              min={1500}
              max={18000}
              step={100}
              defaultValue={9000}
              unit="Hz"
              size="fx"
              color={palette.blue}
              onChange={(v) => updateParams({ tone: v })}
            />
            <RotaryKnob
              label="Mix"
              value={mix}
              min={0}
              max={100}
              step={1}
              defaultValue={65}
              unit="%"
              size="fx"
              color={palette.teal}
              onChange={(v) => updateParams({ mix: v })}
            />
            <RotaryKnob
              label="Output"
              value={outputGain}
              min={-12}
              max={12}
              step={0.5}
              defaultValue={0}
              unit="dB"
              size="fx"
              bipolar
              color={palette.violetLight}
              onChange={(v) => updateParams({ outputGain: v })}
            />
          </div>
        </div>
      );
    }

    if (effect.type === 'stereo-widener' || effect.type === 'stereo-imager') {
      const width = p.width ?? 125;
      const mono = (p.monoCheck ?? 0) >= 0.5;
      const balance = p.balance ?? 0;

      return (
        <div
          className={`flex-1 min-h-0 grid gap-2 ${
            isLandscape ? 'grid-cols-12' : 'grid-cols-1'
          }`}
        >
          <div
            className={`${
              isLandscape ? 'col-span-6' : ''
            } rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-2.5 flex flex-col justify-between gap-2`}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => updateParams({ monoCheck: mono ? 0 : 1 })}
                className={`h-9 px-3 rounded-lg text-xs font-bold border ${
                  mono
                    ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)] text-white'
                    : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text)] hover:border-[var(--studio-teal)]'
                }`}
              >
                {mono ? 'Mono Check ON' : 'Mono Check'}
              </button>
              <span dir="ltr" className="text-xs font-mono text-[var(--studio-teal-text)]">
                {mono ? 'MONO (0%)' : `${width}%`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 place-items-center gap-2">
              <RotaryKnob
                label="Width"
                value={width}
                min={0}
                max={200}
                step={2}
                defaultValue={125}
                unit="%"
                size="fx"
                color={palette.teal}
                onChange={(v) => updateParams({ width: v })}
              />
              {effect.type === 'stereo-imager' && (
                <>
                  <RotaryKnob
                    label="Low Width"
                    value={p.lowWidth ?? 65}
                    min={0}
                    max={150}
                    step={2}
                    defaultValue={65}
                    unit="%"
                    size="fx"
                    color={palette.blue}
                    onChange={(v) => updateParams({ lowWidth: v })}
                  />
                  <RotaryKnob
                    label="High Width"
                    value={p.highWidth ?? 135}
                    min={0}
                    max={200}
                    step={2}
                    defaultValue={135}
                    unit="%"
                    size="fx"
                    color={palette.violet}
                    onChange={(v) => updateParams({ highWidth: v })}
                  />
                </>
              )}
              <RotaryKnob
                label="Balance"
                value={balance}
                min={-100}
                max={100}
                step={2}
                defaultValue={0}
                unit="%"
                size="fx"
                bipolar
                color={palette.violetLight}
                onChange={(v) => updateParams({ balance: v })}
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[10px] font-mono text-[var(--studio-text-muted)]">
                <span>-1 OUT OF PHASE</span>
                <span>0</span>
                <span>+1 MONO/IN PHASE</span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--studio-bg)] border border-[var(--studio-border)] relative overflow-hidden">
                <div
                  className="absolute top-0 bottom-0 w-2.5 rounded-full bg-[var(--studio-teal)] transition-all duration-75"
                  style={{ left: `calc(${((scopeData.correlation + 1) / 2) * 100}% - 5px)` }}
                />
              </div>
            </div>
          </div>

          <div className={`${isLandscape ? 'col-span-6' : 'h-56'} min-h-0`}>
            {effect.type === 'stereo-imager' ? (
              <EffectLiveVisual
                type="stereo-imager"
                params={p}
                enabled={effect.enabled !== false}
                animate={!props.previewOnly}
                className="h-full"
              />
            ) : (
              <StereoLissajousCanvas
                lSamples={scopeData.l}
                rSamples={scopeData.r}
                widthParam={width}
                monoCheck={mono}
                correlation={scopeData.correlation}
              />
            )}
          </div>
        </div>
      );
    }

    if (effect.type === 'delay' || effect.type === 'ping-pong-delay') {
      const syncBpm = (p.syncBpm ?? 0) >= 0.5;
      const div = p.syncDiv ?? 0.5;
      const effectiveMs = syncBpm ? Math.round((div * 60000) / Math.max(40, bpm)) : p.timeMs ?? 300;
      const fb = (p.feedback ?? 35) / 100;
      const isPingPong = effect.type === 'ping-pong-delay' || (p.pingPong ?? 0) >= 0.5;

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          <div className="flex-1 min-h-[120px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-2 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => updateParams({ syncBpm: syncBpm ? 0 : 1 })}
                  className={`h-7 px-2.5 rounded-md font-semibold border ${
                    syncBpm
                      ? 'bg-[var(--studio-teal)] border-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  {syncBpm ? 'BPM Sync ON' : 'Free ms'}
                </button>
                {syncBpm &&
                  DELAY_DIVS.map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => updateParams({ syncDiv: d.val })}
                      className={`h-7 px-2 rounded-md font-mono text-[10px] border ${
                        Math.abs(div - d.val) < 0.05
                          ? 'bg-[var(--studio-accent)] border-[var(--studio-accent-ring)] text-[var(--studio-accent-contrast)]'
                          : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                {effect.type === 'delay' && (
                  <button
                    type="button"
                    onClick={() => updateParams({ pingPong: isPingPong ? 0 : 1 })}
                    className={`h-7 px-2.5 rounded-md font-semibold border ${
                      isPingPong
                        ? 'bg-[var(--studio-secondary)] border-[var(--studio-secondary-border)] text-white'
                        : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                    }`}
                  >
                    Ping-Pong
                  </button>
                )}
              </div>
              <span dir="ltr" className="font-mono text-[var(--studio-teal-text)] text-[11px]">
                {effectiveMs} ms · {bpm} BPM
              </span>
            </div>

            {effect.type === 'ping-pong-delay' ? (
              <div className="w-full flex-1 mt-1 min-h-[56px]">
                <EffectLiveVisual
                  type="ping-pong-delay"
                  params={{ ...p, effectiveMs }}
                  enabled={effect.enabled !== false}
                  animate={!props.previewOnly}
                  className="h-full"
                />
              </div>
            ) : (
            <svg viewBox="0 0 320 68" className="w-full flex-1 mt-1">
              {[0, 1, 2, 3, 4, 5, 6].map((tap) => {
                const amp = Math.pow(fb, tap);
                const x = 18 + tap * 42;
                const h = Math.max(5, amp * 52);
                const isR = isPingPong && tap % 2 === 1;
                return (
                  <g key={tap}>
                    <rect
                      x={x}
                      y={60 - h}
                      width={18}
                      height={h}
                      rx={4}
                      fill={isR ? palette.teal : palette.blue}
                      fillOpacity={Math.max(0.28, amp)}
                    />
                    <text x={x + 5} y={66} fill="var(--studio-canvas-label)" fontSize="7" fontFamily="monospace">
                      {isR ? 'R' : 'L'}
                    </text>
                  </g>
                );
              })}
            </svg>
            )}
          </div>

          <div className="shrink-0 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-2 grid grid-cols-2 sm:grid-cols-4 place-items-center gap-1">
            <RotaryKnob
              label="Time"
              value={p.timeMs ?? 300}
              min={30}
              max={1200}
              step={5}
              defaultValue={300}
              unit="ms"
              size="fx"
              disabled={syncBpm}
              color={palette.blue}
              onChange={(v) => updateParams({ timeMs: v })}
            />
            <RotaryKnob
              label="Feedback"
              value={p.feedback ?? 35}
              min={0}
              max={88}
              step={1}
              defaultValue={35}
              unit="%"
              size="fx"
              color={palette.violet}
              onChange={(v) => updateParams({ feedback: v })}
            />
            <RotaryKnob
              label="Filter LP"
              value={p.filterHz ?? 4500}
              min={500}
              max={12000}
              step={100}
              defaultValue={4500}
              unit="Hz"
              size="fx"
              color={palette.violetLight}
              onChange={(v) => updateParams({ filterHz: v })}
            />
            <RotaryKnob
              label="Mix"
              value={p.mix ?? 24}
              min={0}
              max={100}
              step={1}
              defaultValue={24}
              unit="%"
              size="fx"
              color={palette.teal}
              onChange={(v) => updateParams({ mix: v })}
            />
          </div>
        </div>
      );
    }

    if (effect.type === 'reverb') {
      const decay = p.decay ?? 1.8;
      const preDelay = p.preDelay ?? 16;
      const xStart = Math.min(48, (preDelay / 120) * 48);
      const pts = Array.from({ length: 28 }, (_, idx) => {
        const t = idx / 27;
        const x = xStart + t * (290 - xStart);
        const y = 78 - Math.exp(-t * (4.2 / Math.max(0.3, decay))) * 64;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ');

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          <div className="flex-1 min-h-[115px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-2">
            <svg viewBox="0 0 300 84" className="w-full h-full">
              <line x1={xStart} y1={78} x2={xStart} y2={12} stroke={palette.blue} strokeWidth="2.5" />
              <polyline fill="none" stroke={palette.violet} strokeWidth="2.5" points={`${xStart},14 ${pts}`} />
              <text x={8} y={14} fill="var(--studio-teal-text)" fontSize="9.5" fontFamily="monospace">
                Pre {preDelay}ms · Tail {decay.toFixed(1)}s · Room {p.roomSize ?? 55}% · Width {p.width ?? 110}%
              </text>
            </svg>
          </div>

          <div className="shrink-0 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-2 grid grid-cols-3 sm:grid-cols-7 place-items-center gap-1">
            {(meta?.params ?? []).map((pm) => (
              <RotaryKnob
                key={pm.key}
                label={pm.label}
                value={p[pm.key] ?? pm.defaultValue}
                min={pm.min}
                max={pm.max}
                step={pm.step}
                defaultValue={pm.defaultValue}
                unit={pm.unit}
                size="fx"
                color={palette.violet}
                onChange={(v) => updateParams({ [pm.key]: v })}
              />
            ))}
          </div>
        </div>
      );
    }

    if (effect.type === 'de-esser') {
      const targetFreq = p.freq ?? 6500;
      const x = freqToX(targetFreq, 380);
      const grPct = Math.min(100, (reductionDb / 18) * 100);

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          <div className="flex-1 min-h-[115px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-2 flex items-center gap-3">
            <svg viewBox="0 0 380 86" className="flex-1 h-full">
              <line x1={0} y1={68} x2={380} y2={68} stroke="var(--studio-canvas-grid)" />
              <path
                d={`M ${Math.max(15, x - 40)} 68 Q ${x} ${Math.max(10, 66 - (p.amount ?? 6) * 2.8)} ${Math.min(370, x + 40)} 68`}
                fill={hexToRgba(palette.rec, 0.22)}
                stroke={palette.rec}
                strokeWidth="2.4"
              />
              <text x={Math.min(270, Math.max(8, x - 28))} y={16} fill="var(--studio-teal-text)" fontSize="10" fontFamily="monospace">
                Sibilance {targetFreq} Hz
              </text>
            </svg>
            <div className="w-24 shrink-0 text-right font-mono">
              <div className="text-[10px] text-[var(--studio-text-muted)]">DE-ESS GR</div>
              <div dir="ltr" className="text-base font-bold text-[var(--studio-rec-text)] tabular-nums">
                -{reductionDb.toFixed(1)} dB
              </div>
              <div className="w-full h-2.5 bg-[var(--studio-surface)] rounded-full overflow-hidden mt-1 border border-[var(--studio-border)]">
                <div className="h-full bg-[var(--studio-rec)] transition-all duration-75" style={{ width: `${grPct}%` }} />
              </div>
            </div>
          </div>

          <div className="shrink-0 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-2 grid grid-cols-3 sm:grid-cols-5 place-items-center gap-1">
            {(meta?.params ?? []).map((pm) => (
              <RotaryKnob
                key={pm.key}
                label={pm.label}
                value={p[pm.key] ?? pm.defaultValue}
                min={pm.min}
                max={pm.max}
                step={pm.step}
                defaultValue={pm.defaultValue}
                unit={pm.unit}
                size="fx"
                color={palette.rec}
                onChange={(v) => updateParams({ [pm.key]: v })}
              />
            ))}
          </div>
        </div>
      );
    }

    // Fallback Rack for all remaining catalog plugins (56px RotaryKnobs + boolean toggles)
    const params = meta?.params ?? [];
    const knobParams = params.filter((pm) => !(pm.min === 0 && pm.max === 1 && pm.step === 1));
    const toggleParams = params.filter((pm) => pm.min === 0 && pm.max === 1 && pm.step === 1);

    return (
      <div className="flex-1 min-h-0 flex flex-col justify-between gap-2 rounded-xl border border-[var(--studio-border)] studio-glass-card p-3">
        <div className="flex items-center justify-between text-[11px] font-mono text-[var(--studio-text-muted)]">
          <span className="flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
            DSP RACK · {effect.name.toUpperCase()}
          </span>
          {reductionDb > 0.05 && (
            <span dir="ltr" className="text-[var(--studio-rec-text)]">
              GR -{reductionDb.toFixed(1)} dB
            </span>
          )}
        </div>

        {hasLiveVisual(effect.type) && (
          <div className="flex-1 min-h-[84px]">
            <EffectLiveVisual
              type={effect.type}
              params={p}
              enabled={effect.enabled !== false}
              animate={!props.previewOnly}
              className="h-full"
            />
          </div>
        )}

        <div className={`${hasLiveVisual(effect.type) ? 'shrink-0' : 'flex-1'} flex items-center justify-center`}>
          <div className="w-full grid grid-cols-3 sm:grid-cols-5 place-items-center gap-2">
            {knobParams.map((pm) => (
              <RotaryKnob
                key={pm.key}
                label={pm.label}
                value={p[pm.key] ?? pm.defaultValue}
                min={pm.min}
                max={pm.max}
                step={pm.step}
                defaultValue={pm.defaultValue}
                unit={pm.unit}
                size="fx"
                bipolar={pm.min < 0 && pm.max > 0}
                color={palette.violet}
                onChange={(val) => updateParams({ [pm.key]: val })}
              />
            ))}
          </div>
        </div>

        {toggleParams.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {toggleParams.map((pm) => {
              const active = (p[pm.key] ?? pm.defaultValue) >= 0.5;
              return (
                <button
                  key={pm.key}
                  type="button"
                  onClick={() => updateParams({ [pm.key]: active ? 0 : 1 })}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold border ${
                    active
                      ? 'bg-[var(--studio-teal)] border-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  {pm.label}: {active ? 'ON' : 'OFF'}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  if (props.previewOnly) return <>{renderSpecializedBody()}</>;

  return (
    <div
      dir="ltr"
      role="dialog"
      aria-label={`${effect.name} Plugin Window`}
      data-testid="effect-plugin-window"
      className="fixed inset-0 z-50 bg-[var(--studio-bg)]/95 backdrop-blur-md text-[var(--studio-text)] flex flex-col overflow-hidden safe-area-shell"
    >
      {/* Top Header Bar (38px compact Landscape / clean wrap Portrait) */}
      <header className="shrink-0 min-h-[38px] border-b border-[var(--studio-border)] studio-glass-panel px-2.5 py-1 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onChange({ ...effect, enabled: !effect.enabled })}
            aria-label={`Plugin Power ${effect.name}`}
            className={`touch-hit-44 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
              effect.enabled
                ? 'bg-[var(--studio-play)] border-[var(--studio-play)] text-[var(--studio-teal-contrast)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
          </button>

          <div className="min-w-0 leading-tight">
            <div className="text-xs font-bold text-[var(--studio-text-strong)] truncate flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[var(--studio-violet)] shrink-0" />
              <span dir="auto">{lang === 'ar' && meta ? meta.nameAr : effect.name}</span>
            </div>
            <div className="text-[10px] font-mono text-[var(--studio-text-muted)] truncate">
              CARRASCO FX · {targetName}
            </div>
          </div>
        </div>

        {/* Presets + Save + A/B + Reset + Audition + Close */}
        <div className="flex items-center gap-1 flex-wrap">
          <select
            aria-label="Effect Preset Selector"
            defaultValue=""
            onChange={(e) => {
              handleApplyPresetId(e.target.value);
              e.target.value = '';
            }}
            className="h-7 max-w-[140px] rounded-md bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[11px] text-[var(--studio-text)] px-1.5 focus:outline-none focus:border-[var(--studio-violet)]"
          >
            <option value="">Presets...</option>
            {factoryPresets.length > 0 && (
              <optgroup label="Factory Presets">
                {factoryPresets.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {lang === 'ar' ? pr.nameAr : pr.name}
                  </option>
                ))}
              </optgroup>
            )}
            {matchingUserPresets.length > 0 && (
              <optgroup label="Saved Presets">
                {matchingUserPresets.map((up) => (
                  <option key={up.id} value={up.id}>
                    ★ {up.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          {onSavePreset && (
            <button
              type="button"
              aria-label="Save Custom Effect Preset"
              onClick={() => {
                setCustomPresetName(`${effect.name} Custom`);
                setSaveOpen((s) => !s);
              }}
              className="touch-hit-44 h-7 px-2 rounded-md bg-[var(--studio-secondary)] hover:bg-[var(--studio-secondary-hover)] text-[11px] font-semibold text-white flex items-center gap-1"
            >
              <Save className="w-3 h-3" />
              <span className="hidden sm:inline">{savedFeedback ? 'Saved!' : 'Save'}</span>
            </button>
          )}

          <div className="flex items-center rounded-md bg-[var(--studio-bg)] p-0.5 border border-[var(--studio-border)]">
            <button
              type="button"
              onClick={() => handleToggleAB('A')}
              className={`h-6 px-2 rounded text-[11px] font-bold ${
                activeSlot === 'A'
                  ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                  : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              A
            </button>
            <button
              type="button"
              onClick={() => handleToggleAB('B')}
              className={`h-6 px-2 rounded text-[11px] font-bold ${
                activeSlot === 'B'
                  ? 'bg-[var(--studio-secondary)] text-white'
                  : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              B
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyAToB}
            title="Copy active slot to comparison A/B slot"
            aria-label="Copy A to B"
            className="touch-hit-44 h-7 px-2 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] text-[var(--studio-text)] flex items-center gap-1"
          >
            <Copy className="w-3 h-3 text-[var(--studio-teal-text)]" />
            <span className="hidden md:inline">Copy A/B</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset Plugin Defaults"
            className="touch-hit-44 h-7 px-2 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] text-[var(--studio-text)] flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden md:inline">Reset</span>
          </button>

          {onTogglePlay && (
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause Playback' : 'Play Playback'}
              className={`touch-hit-44 h-7 px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 ${
                isPlaying ? 'bg-[var(--studio-play)] text-[var(--studio-teal-contrast)]' : 'studio-btn-primary'
              }`}
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
              <span className="hidden sm:inline">{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Plugin Window"
            className="touch-hit-44 w-7 h-7 rounded-md bg-[var(--studio-rec)]/15 hover:bg-[var(--studio-rec)]/30 text-[var(--studio-rec-text)] border border-[var(--studio-rec)]/40 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Inline Custom Preset Naming Bar (no window.prompt) */}
      {saveOpen && onSavePreset && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = customPresetName.trim();
            if (!trimmed) return;
            onSavePreset(effect, trimmed);
            setSaveOpen(false);
            setSavedFeedback(true);
            window.setTimeout(() => setSavedFeedback(false), 1800);
          }}
          className="shrink-0 bg-[var(--studio-elevated)] border-b border-[var(--studio-violet)] px-3 py-1 flex items-center justify-end gap-2"
        >
          <span className="text-[11px] text-[var(--studio-text-secondary)]">Preset Name:</span>
          <input
            type="text"
            aria-label="Custom Preset Name"
            value={customPresetName}
            onChange={(e) => setCustomPresetName(e.target.value)}
            className="h-7 px-2 rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] focus:outline-none focus:border-[var(--studio-teal)]"
            autoFocus
          />
          <button
            type="submit"
            className="h-7 px-2.5 rounded bg-[var(--studio-play)] text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1"
          >
            <Check className="w-3.5 h-3.5" />
            Confirm
          </button>
          <button
            type="button"
            onClick={() => setSaveOpen(false)}
            className="h-7 px-2 rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] text-xs"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Horizontal FX Chain Rack Strip (BYP ALL + Reorderable FX Cards — Image 4 Spec) */}
      <nav
        aria-label="Effects Chain Strip"
        className="shrink-0 h-[36px] border-b border-[var(--studio-border)] bg-[var(--studio-well-bg)]/90 px-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
      >
        <button
          type="button"
          data-testid="fx-bypass-all-btn"
          onClick={handleToggleBypassAll}
          className={`h-7 px-2 rounded-md text-[10px] font-bold border shrink-0 transition-colors ${
            allBypassed
              ? 'bg-[var(--studio-rec)]/20 border-[var(--studio-rec)] text-[var(--studio-rec-text)]'
              : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text)] hover:border-[var(--studio-violet)]'
          }`}
        >
          BYP ALL
        </button>

        <div className="flex items-center gap-1 flex-1 min-w-0">
          {effectsChain.map((item, idx) => {
            const isActive = item.id === effect.id;
            return (
              <div
                key={item.id}
                draggable
                onDragStart={() => setDraggedChainIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedChainIndex !== null && draggedChainIndex !== idx) {
                    onUpdateChain(reorderEffectChain(effectsChain, draggedChainIndex, idx));
                  }
                  setDraggedChainIndex(null);
                }}
                className={`h-7 rounded-md border px-1.5 flex items-center gap-1 shrink-0 transition-colors ${
                  isActive
                    ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-violet)] text-[var(--studio-text-strong)]'
                    : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:border-[var(--studio-violet)]/60'
                } ${!item.enabled ? 'opacity-50' : ''}`}
              >
                <button
                  type="button"
                  aria-label={`Bypass ${item.name} in chain`}
                  onClick={() => handleToggleChainItemPower(item.id)}
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    item.enabled ? 'bg-[var(--studio-play)]' : 'bg-[var(--studio-text-muted)]'
                  }`}
                />
                <button
                  type="button"
                  data-testid={`chain-card-${item.id}`}
                  onClick={() => onSelectPlugin(item.id)}
                  className="text-[10px] font-semibold truncate max-w-[92px]"
                >
                  {item.name}
                </button>
                {isActive && effectsChain.length > 1 && (
                  <div className="flex items-center gap-0.5 ml-0.5">
                    <button
                      type="button"
                      aria-label="Move FX Earlier in Chain"
                      disabled={idx === 0}
                      onClick={() => handleMoveChainItem(idx, -1)}
                      className="p-0.5 text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] disabled:opacity-25"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="Move FX Later in Chain"
                      disabled={idx === effectsChain.length - 1}
                      onClick={() => handleMoveChainItem(idx, 1)}
                      className="p-0.5 text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] disabled:opacity-25"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </nav>

      {/* Main Body: Left INPUT | Center DSP Workspace | Right OUTPUT */}
      {isLandscape ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {renderLeftInputStrip()}
          <main className="flex-1 min-w-0 min-h-0 p-1.5 flex flex-col overflow-hidden">
            {renderSpecializedBody()}
          </main>
          {renderRightOutputStrip()}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto studio-scroll p-2 gap-2">
          <div className="shrink-0 rounded-xl border border-[var(--studio-border)] studio-glass-card px-3 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <span className="text-[var(--studio-text-muted)]">IN</span>
              <span dir="ltr" className="text-[var(--studio-blue-text)]">
                {formatDbStr(inputMeterDb)}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-1 min-w-0 justify-end">
              <span className="text-[11px] font-mono text-[var(--studio-text-muted)] shrink-0">OUT</span>
              <input
                type="range"
                aria-label="Target Output Volume"
                min={0}
                max={1.25}
                step={0.01}
                value={targetVolume}
                onChange={(e) => onChangeTargetVolume(Number(e.target.value))}
                className="studio-slider w-24 sm:w-32 shrink"
              />
              <span dir="ltr" className="text-[11px] font-mono text-[var(--studio-teal-text)] whitespace-nowrap shrink-0">
                {formatMixerDb(targetVolume)}
              </span>
            </div>
          </div>

          <div className="flex-1 flex flex-col gap-2">{renderSpecializedBody()}</div>
        </div>
      )}
    </div>
  );
});
