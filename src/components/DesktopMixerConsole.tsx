import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Sliders } from 'lucide-react';
import { MeterSnapshot } from '../core/audioEngine';
import { getEnabledInsertCount } from '../core/effectChainLogic';
import {
  computeFaderDragGain,
  faderRatioToGain,
  formatMixerDb,
  formatPanLabel,
  gainToFaderRatio,
  MIXER_BUS_META,
  MIXER_BUS_ORDER,
  MIXER_CLIP_THRESHOLD,
  MIXER_DESKTOP_DB_TICKS,
  MIXER_MAX_GAIN,
  MixerTrackGroup,
  PeakHoldTrackerState,
  stepFaderGainByWheel,
} from '../core/mixerLogic';
import { gainToDb } from '../core/dsp';
import { StudioCanvasPalette, StudioTheme } from '../core/theme';
import { BusId, EffectInstance, ProjectState, Track } from '../core/types';

/* -------------------------------------------------------------------------- */
/* Desktop LED Meter (Green / Yellow / Red Segmented Bar + Peak Hold + Clip)  */
/* -------------------------------------------------------------------------- */

interface DesktopLedMeterProps {
  peak: number;
  peakHold: number;
  clipped: boolean;
  onClearClip: () => void;
  clipTestId: string;
  meterTestId: string;
  wide?: boolean;
}

const DesktopLedMeter: React.FC<DesktopLedMeterProps> = ({
  peak,
  peakHold,
  clipped,
  onClearClip,
  clipTestId,
  meterTestId,
  wide = false,
}) => {
  const normPeak = Math.max(0, Math.min(1, gainToFaderRatio(peak)));
  const normHold = Math.max(0, Math.min(1, gainToFaderRatio(peakHold)));

  return (
    <div className="h-full flex flex-col items-center gap-1 shrink-0">
      <button
        type="button"
        data-testid={clipTestId}
        data-clipped={clipped ? 'true' : 'false'}
        onClick={(e) => {
          e.stopPropagation();
          onClearClip();
        }}
        title={clipped ? 'Clipped (> 0 dBFS) — Click to clear' : 'Peak Safe'}
        aria-label={`Clip indicator ${clipped ? 'clipped, click to reset' : 'safe'}`}
        className={`${
          wide ? 'w-3.5 h-3' : 'w-3 h-2.5'
        } rounded-[2px] border text-[6px] font-mono font-bold flex items-center justify-center transition-colors duration-150 ${
          clipped
            ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)] text-white shadow-[0_0_8px_var(--studio-rec)]'
            : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-transparent hover:border-[var(--studio-text-muted)]'
        }`}
      >
        •
      </button>

      <div
        className={`relative flex-1 ${
          wide ? 'w-3.5' : 'w-3'
        } rounded-[3px] border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] overflow-hidden`}
      >
        {/* Subtle unlit LED track backdrop */}
        <div
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{
            background:
              'linear-gradient(to top, var(--studio-meter-low) 0%, var(--studio-meter-low) 64%, var(--studio-meter-warn) 66%, var(--studio-meter-warn) 86%, var(--studio-meter-high) 88%, var(--studio-meter-high) 100%)',
          }}
        />
        {/* Active live signal bar */}
        <div
          data-testid={meterTestId}
          data-peak={peak.toFixed(3)}
          className="absolute left-0 right-0 bottom-0 transition-[height] duration-75"
          style={{
            height: `${(normPeak * 100).toFixed(1)}%`,
            background:
              peak >= MIXER_CLIP_THRESHOLD
                ? 'var(--studio-meter-high)'
                : 'linear-gradient(to top, var(--studio-meter-low) 0%, var(--studio-meter-low) 64%, var(--studio-meter-warn) 66%, var(--studio-meter-warn) 86%, var(--studio-meter-high) 88%, var(--studio-meter-high) 100%)',
          }}
        />
        {/* Crisp hardware LED segment mask */}
        <div className="absolute inset-0 mixer-led-mask pointer-events-none" />
        {/* Peak hold marker */}
        {normHold > 0.01 && (
          <div
            data-testid={`${meterTestId}-hold`}
            className="absolute left-0 right-0 h-[2px] pointer-events-none shadow-[0_0_4px_rgba(255,255,255,0.45)]"
            style={{
              bottom: `calc(${(normHold * 100).toFixed(1)}% - 1px)`,
              backgroundColor:
                normHold >= 0.86
                  ? 'var(--studio-meter-high)'
                  : normHold >= 0.66
                  ? 'var(--studio-meter-warn)'
                  : 'var(--studio-meter-low)',
            }}
          />
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Desktop Console Fader + dB Scale (0, -6, -12, -24) + Wheel / Shift+Drag    */
/* -------------------------------------------------------------------------- */

interface DesktopConsoleFaderProps {
  label: string;
  value: number;
  accentColor: string;
  peak: number;
  peakR?: number;
  tracker: PeakHoldTrackerState;
  trackerR?: PeakHoldTrackerState;
  muted?: boolean;
  isMaster?: boolean;
  onClearClip: () => void;
  onChange: (val: number) => void;
  sliderTestId: string;
  clipTestId: string;
  meterTestId: string;
}

const DesktopConsoleFader: React.FC<DesktopConsoleFaderProps> = ({
  label,
  value,
  accentColor,
  peak,
  peakR,
  tracker,
  trackerR,
  muted = false,
  isMaster = false,
  onClearClip,
  onChange,
  sliderTestId,
  clipTestId,
  meterTestId,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragAnchorRef = useRef<{
    anchorY: number;
    anchorRatio: number;
    lastShift: boolean;
  } | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [isDragging, setIsDragging] = useState(false);
  const [fineModeActive, setFineModeActive] = useState(false);

  const ratio = gainToFaderRatio(value);

  // Non-passive mouse wheel listener for smooth gain stepping without page scroll
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const next = stepFaderGainByWheel(valueRef.current, e.deltaY, e.shiftKey);
      onChangeRef.current(next);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, []);

  return (
    <div
      dir="ltr"
      className="flex-1 min-h-0 flex flex-col px-1.5 pt-1.5 pb-1 gap-1 bg-[var(--studio-well-bg)]/70 border-t border-[var(--studio-border)]"
    >
      {/* Fader + Scale + LED Meter (~55% viewport height via responsive flex) */}
      <div className="flex-1 min-h-[160px] flex items-stretch justify-center gap-1.5 relative">
        {fineModeActive && (
          <span className="absolute -top-1 left-1 z-20 px-1 py-0.5 rounded text-[8px] font-mono font-bold bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)] pointer-events-none shadow-sm">
            FINE
          </span>
        )}

        {/* Exact dB Scale Ticks (+6, 0, -6, -12, -24, -∞) */}
        <div
          dir="ltr"
          aria-hidden="true"
          className="relative w-6 shrink-0 select-none font-mono text-[9px] leading-none"
        >
          {MIXER_DESKTOP_DB_TICKS.map((tick) => {
            const posStyle =
              tick.ratio >= 0.999
                ? { top: '1px' }
                : tick.ratio <= 0.001
                ? { bottom: '1px' }
                : { bottom: `${(tick.ratio * 100).toFixed(2)}%`, transform: 'translateY(50%)' };
            return (
              <div
                key={tick.label}
                className={`absolute right-0 flex items-center gap-0.5 ${
                  tick.isUnity
                    ? 'text-[var(--studio-teal-text)] font-bold'
                    : tick.isHot
                    ? 'text-[var(--studio-rec-text)] font-semibold'
                    : 'text-[var(--studio-text-muted)]'
                }`}
                style={posStyle}
              >
                <span>{tick.label}</span>
                <span
                  className={`inline-block h-[1px] ${
                    tick.isUnity
                      ? 'w-1.5 bg-[var(--studio-teal)]'
                      : 'w-1 bg-[var(--studio-border)]'
                  }`}
                />
              </div>
            );
          })}
        </div>

        {/* Interactive Dark Recessed Fader Track + Large Tactile Cap */}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          data-testid={sliderTestId}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Number(MIXER_MAX_GAIN.toFixed(3))}
          aria-valuenow={Number(value.toFixed(3))}
          title={`${label}: ${formatMixerDb(value)} · Wheel adjusts · Shift+Drag fine-tunes · Double-click resets to 0.0 dB`}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onChange(1.0);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            const el = trackRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const pointerRatio =
              1 - Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
            const isShift = e.shiftKey;

            // Standard click-to-jump unless Shift is held (Shift preserves current position for fine adjustment)
            const initialRatio = isShift ? gainToFaderRatio(valueRef.current) : pointerRatio;
            if (!isShift) {
              onChange(faderRatioToGain(pointerRatio));
            }
            dragAnchorRef.current = {
              anchorY: e.clientY,
              anchorRatio: initialRatio,
              lastShift: isShift,
            };
            setIsDragging(true);
            setFineModeActive(isShift);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerMove={(e) => {
            const anchor = dragAnchorRef.current;
            const el = trackRef.current;
            if (!anchor || !el) return;
            const trackHeight = Math.max(40, el.getBoundingClientRect().height);

            // If user presses or releases Shift mid-drag, re-anchor smoothly with zero jump
            if (e.shiftKey !== anchor.lastShift) {
              anchor.anchorY = e.clientY;
              anchor.anchorRatio = gainToFaderRatio(valueRef.current);
              anchor.lastShift = e.shiftKey;
              setFineModeActive(e.shiftKey);
            }

            const deltaPx = anchor.anchorY - e.clientY;
            const nextGain = computeFaderDragGain(
              anchor.anchorRatio,
              deltaPx,
              trackHeight,
              e.shiftKey
            );
            onChange(nextGain);
          }}
          onPointerUp={(e) => {
            dragAnchorRef.current = null;
            setIsDragging(false);
            setFineModeActive(false);
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
          }}
          onPointerCancel={() => {
            dragAnchorRef.current = null;
            setIsDragging(false);
            setFineModeActive(false);
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.01 : 0.04;
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
              e.preventDefault();
              onChange(faderRatioToGain(Math.min(1, ratio + step)));
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
              e.preventDefault();
              onChange(faderRatioToGain(Math.max(0, ratio - step)));
            } else if (e.key === 'Home') {
              e.preventDefault();
              onChange(1.0);
            }
          }}
          className={`group relative ${
            isMaster ? 'w-10' : 'w-9'
          } h-full rounded-[6px] border cursor-ns-resize touch-none select-none flex items-end justify-center transition-colors duration-150 ${
            isDragging
              ? 'bg-[var(--studio-canvas-bg)] border-[var(--studio-accent-ring)]'
              : 'bg-[var(--studio-canvas-bg)] border-[var(--studio-border)] hover:border-[var(--studio-text-muted)]'
          }`}
        >
          {/* Recessed vertical hardware slot groove */}
          <div className="absolute inset-y-2 left-1/2 -translate-x-1/2 w-[5px] rounded-full bg-black/60 border-x border-white/5 pointer-events-none" />

          {/* Scale guide tick hairlines inside fader trough */}
          {MIXER_DESKTOP_DB_TICKS.slice(1, -1).map((tick) => (
            <div
              key={`slot-${tick.label}`}
              className={`absolute left-1 right-1 h-[1px] pointer-events-none ${
                tick.isUnity ? 'bg-[var(--studio-teal)]/55' : 'bg-[var(--studio-border)]/60'
              }`}
              style={{ bottom: `${(tick.ratio * 100).toFixed(1)}%` }}
            />
          ))}

          {/* Channel-tinted active level bar inside groove */}
          <div
            className="relative z-[1] w-[5px] rounded-b-full transition-[height,background-color] duration-75 pointer-events-none"
            style={{
              height: `${(ratio * 100).toFixed(1)}%`,
              backgroundColor: muted ? 'var(--studio-text-muted)' : accentColor,
              opacity: muted ? 0.5 : 0.9,
            }}
          />

          {/* Large Tactile Machined Console Fader Cap */}
          <div
            className={`studio-fader-cap absolute z-10 left-0.5 right-0.5 h-6 rounded-[4px] pointer-events-none flex flex-col items-center justify-center gap-[2px] transition-shadow duration-150 ${
              isDragging
                ? 'shadow-[0_3px_12px_rgba(0,0,0,0.65),0_0_8px_var(--studio-accent-glow)] border-[var(--studio-accent-ring)]'
                : 'shadow-[0_2px_7px_rgba(0,0,0,0.45)]'
            }`}
            style={{
              bottom: `calc(${(ratio * 100).toFixed(2)}% - 12px)`,
            }}
          >
            <div className="w-4/5 h-[1px] bg-[var(--studio-fader-cap-border)]/50" />
            <div className="w-full h-[2px] bg-[var(--studio-fader-cap-line)] opacity-85" />
            <div className="w-4/5 h-[1px] bg-[var(--studio-fader-cap-border)]/50" />
          </div>
        </div>

        {/* LED Meter(s) */}
        <DesktopLedMeter
          peak={peak}
          peakHold={tracker.peakHold}
          clipped={tracker.clipped}
          onClearClip={onClearClip}
          clipTestId={clipTestId}
          meterTestId={meterTestId}
          wide={isMaster}
        />
        {typeof peakR === 'number' && trackerR && (
          <DesktopLedMeter
            peak={peakR}
            peakHold={trackerR.peakHold}
            clipped={trackerR.clipped}
            onClearClip={onClearClip}
            clipTestId={`${clipTestId}-r`}
            meterTestId={`${meterTestId}-r`}
            wide={isMaster}
          />
        )}
      </div>

      {/* Numeric Digital dB Readout below Fader & Meter */}
      <div
        dir="ltr"
        data-testid={`${sliderTestId}-db`}
        className="h-[22px] shrink-0 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] px-1.5 flex items-center justify-center font-mono text-[10.5px] font-semibold text-[var(--studio-text-strong)] tabular-nums"
      >
        {formatMixerDb(value, true)}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Desktop Rotary Pan & Send Controls                                         */
/* -------------------------------------------------------------------------- */

interface DesktopKnobControlProps {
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

const DesktopKnobControl: React.FC<DesktopKnobControlProps> = ({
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
  const r = 9.5;
  const cx = 13;
  const cy = 13;
  const x2 = cx + (r - 2) * Math.cos(rad);
  const y2 = cy + (r - 2) * Math.sin(rad);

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
      title={`${ariaLabel}: ${displayText} (Drag vertically · Shift fine-tunes · Double-click resets)`}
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
        const sensitivity = e.shiftKey ? 260 : 95;
        const next = Math.max(
          min,
          Math.min(max, dragRef.current.startVal + (dy / sensitivity) * span)
        );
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
      className="flex-1 min-w-0 flex items-center justify-center gap-1.5 px-1 py-1 rounded-[5px] cursor-ns-resize touch-none select-none hover:bg-[var(--studio-elevated)] transition-colors duration-150"
    >
      <svg width="26" height="26" viewBox="0 0 26 26" className="shrink-0">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--studio-knob-track)" strokeWidth="2.4" />
        <circle
          cx={cx}
          cy={cy}
          r={r - 2.6}
          fill="var(--studio-knob-fill)"
          stroke="var(--studio-knob-rim)"
          strokeWidth="0.9"
        />
        {hasArc && (
          <path d={arcPath} fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" />
        )}
        <line
          x1={cx}
          y1={cy}
          x2={x2}
          y2={y2}
          stroke="var(--studio-knob-needle)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
      <div className="flex flex-col leading-tight min-w-0">
        <span className="text-[8px] font-bold uppercase tracking-wider text-[var(--studio-text-muted)]">
          {label}
        </span>
        <span className="text-[10px] font-mono font-semibold text-[var(--studio-text-strong)] tabular-nums">
          {displayText}
        </span>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Compact FX Rack Button + Count Badge (Replaces 3 Fixed Insert Slots)       */
/* -------------------------------------------------------------------------- */

interface DesktopFxRackButtonProps {
  effects: EffectInstance[];
  targetKey: string;
  label: string;
  onOpenRack: () => void;
}

const DesktopFxRackButton: React.FC<DesktopFxRackButtonProps> = ({
  effects,
  targetKey,
  label,
  onOpenRack,
}) => {
  const enabledCount = getEnabledInsertCount(effects);
  const totalCount = effects.length;
  const hasActive = enabledCount >= 1;

  return (
    <div className="w-full px-1.5 py-1 border-b border-[var(--studio-border)] bg-[var(--studio-well-bg)]/50 shrink-0">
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
        className={`w-full h-7 px-2 rounded-lg border text-[10.5px] font-mono font-bold flex items-center justify-between gap-1.5 transition-all duration-150 ${
          hasActive
            ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)] text-[var(--studio-text-strong)] shadow-[0_0_10px_var(--studio-accent-glow)] hover:brightness-110'
            : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] hover:border-[var(--studio-accent-border)]'
        }`}
        title={`Open Insert FX Rack (${enabledCount} active / ${totalCount} total)`}
      >
        <span className="flex items-center gap-1 min-w-0">
          <Sliders className="w-3 h-3 shrink-0" />
          <span>FX</span>
        </span>
        <span
          dir="ltr"
          className={`px-1.5 py-0.5 rounded text-[9.5px] leading-none tabular-nums ${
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
/* Main Desktop Console View (Channels/Buses + Pinned Master Strip)           */
/* -------------------------------------------------------------------------- */

export type DesktopInsertTarget =
  | { kind: 'track'; id: string; label: string; accentColor?: string }
  | { kind: 'bus'; id: BusId; label: string; accentColor?: string }
  | { kind: 'master'; id: 'master'; label: string; accentColor?: string };

interface DesktopMixerConsoleProps {
  project: ProjectState;
  meters: MeterSnapshot;
  theme: StudioTheme;
  palette: StudioCanvasPalette;
  viewMode: 'channels' | 'buses';
  isRecording: boolean;
  trackGroups: MixerTrackGroup[];
  lightGroupTextColors: Record<string, string>;
  getTracker: (key: string) => PeakHoldTrackerState;
  clearClipIndicator: (...keys: string[]) => void;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateProject: (patch: Partial<ProjectState>, recordHistory?: boolean) => void;
  onUpdateMasterVolume: (vol: number) => void;
  onUpdateMasterEffects?: (effects: EffectInstance[]) => void;
  onOpenPlugin?: (target: 'track' | 'bus' | 'master', trackId: string | null, fxId: string) => void;
  onToggleCollapseGroup: (busId: BusId) => void;
  onOpenInsertPicker: (target: DesktopInsertTarget) => void;
}

export const DesktopMixerConsole: React.FC<DesktopMixerConsoleProps> = ({
  project,
  meters,
  theme,
  palette,
  viewMode,
  isRecording,
  trackGroups,
  lightGroupTextColors,
  getTracker,
  clearClipIndicator,
  onSelectTrack,
  onUpdateTrack,
  onUpdateProject,
  onUpdateMasterVolume,
  onToggleCollapseGroup,
  onOpenInsertPicker,
}) => {
  return (
    <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
      {/* Flexible Horizontal Scrollable Channel Strips Area */}
      <div
        data-testid="mixer-channels-scroll"
        className="flex-1 min-w-0 h-full overflow-x-auto overflow-y-hidden studio-scroll flex items-stretch bg-[var(--studio-bg)]"
      >
        {viewMode === 'channels' ? (
          <div className="flex items-stretch h-full min-w-full gap-1.5 px-1.5 py-1.5">
            {trackGroups.length === 0 && (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 rounded-[12px] border border-dashed border-[var(--studio-border)] bg-[var(--studio-surface)]/45">
                <p className="text-xs font-semibold text-[var(--studio-text-secondary)]">
                  No mixer channels yet
                </p>
                <p className="text-[11px] text-[var(--studio-text-muted)] mt-1">
                  Add Audio, MIDI, Drum, or Automation tracks in the Playlist to route them through buses and Master.
                </p>
              </div>
            )}
            {trackGroups.map((group) => {
              const isBusGroup = group.collapsible && group.key !== 'master';
              const busId = isBusGroup ? (group.key as BusId) : null;
              const collapsed = busId ? Boolean(project.collapsedBusGroups?.[busId]) : false;

              const groupHeaderTextColor =
                theme === 'light'
                  ? lightGroupTextColors[group.key] ?? group.textColor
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
                    className="flex flex-col h-full shrink-0 w-[112px] rounded-[10px] border border-[var(--studio-border)] overflow-hidden mixer-desktop-card"
                  >
                    {/* 1. Group Color Bar */}
                    <div className="h-[5px] shrink-0" style={{ backgroundColor: group.accentColor }} />

                    {/* Group Collapse Header + Name */}
                    <button
                      type="button"
                      data-testid={`group-header-${group.key}`}
                      onClick={() => onToggleCollapseGroup(busId)}
                      className="h-5 px-2 flex items-center justify-between text-[9.5px] font-bold tracking-wider border-b border-[var(--studio-border)]"
                      style={{ backgroundColor: group.headerBg }}
                      title={`Expand ${meta.shortLabel} group (${group.tracks.length} tracks)`}
                    >
                      <span className="truncate" style={{ color: groupHeaderTextColor }}>
                        {group.label}
                      </span>
                      <ChevronRight className="w-3 h-3 shrink-0 text-[var(--studio-text-secondary)]" />
                    </button>

                    <div
                      data-testid={`collapsed-bus-strip-${busId}`}
                      className="flex-1 min-h-0 flex flex-col overflow-hidden"
                    >
                      <div className="px-2 py-1.5 flex items-center justify-between gap-1 border-b border-[var(--studio-border)]">
                        <span className="text-[12px] font-bold text-[var(--studio-text-strong)] truncate">
                          {meta.shortLabel} ({group.tracks.length})
                        </span>
                      </div>

                      <DesktopFxRackButton
                        effects={busFx}
                        targetKey={`bus-${busId}`}
                        label={`${meta.shortLabel} Bus`}
                        onOpenRack={() =>
                          onOpenInsertPicker({
                            kind: 'bus',
                            id: busId,
                            label: `${meta.shortLabel} Bus`,
                            accentColor: meta.accentColor,
                          })
                        }
                      />

                      <div className="h-[36px] shrink-0 px-2 border-b border-[var(--studio-border)] flex items-center justify-center text-[9.5px] font-mono text-[var(--studio-text-muted)]">
                        GROUP BUS
                      </div>

                      <div className="px-2 py-1.5 shrink-0 border-b border-[var(--studio-border)] grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProject(
                              { busMutes: { ...project.busMutes!, [busId]: !busMuted } },
                              false
                            )
                          }
                          className={`h-7 rounded-[5px] text-[11px] font-bold border transition-colors ${
                            busMuted
                              ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)] text-white'
                              : 'bg-[var(--studio-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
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
                          className={`h-7 rounded-[5px] text-[11px] font-bold border transition-colors ${
                            busSolo
                              ? 'bg-[var(--studio-meter-warn)] border-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)]'
                              : 'bg-[var(--studio-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
                          }`}
                        >
                          S
                        </button>
                      </div>

                      <DesktopConsoleFader
                        label={`${meta.shortLabel} Bus Fader`}
                        value={busVol}
                        accentColor={meta.accentColor}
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

              const trackCount = group.tracks.length;
              return (
                <div
                  key={`group-${group.key}`}
                  data-testid={`mixer-group-${group.key}`}
                  data-collapsed="false"
                  className="flex flex-col h-full"
                  style={{
                    flexGrow: trackCount,
                    flexShrink: 1,
                    flexBasis: `${trackCount * 112}px`,
                    minWidth: `${trackCount * 90 + Math.max(0, trackCount - 1) * 4}px`,
                    maxWidth: `${trackCount * 140 + Math.max(0, trackCount - 1) * 4}px`,
                  }}
                >
                  {/* Group Colored Header Bar spanning child cards */}
                  {isBusGroup && busId ? (
                    <button
                      type="button"
                      data-testid={`group-header-${group.key}`}
                      onClick={() => onToggleCollapseGroup(busId)}
                      className="h-[18px] mb-1 w-full px-2 rounded-t-[6px] flex items-center justify-between text-[9px] font-bold tracking-wider border border-[var(--studio-border)] transition-colors hover:brightness-110"
                      style={{
                        backgroundColor: group.headerBg,
                        borderTop: `2px solid ${group.accentColor}`,
                      }}
                      title={`Click to collapse ${group.label} group`}
                    >
                      <span className="truncate" style={{ color: groupHeaderTextColor }}>
                        {group.label}
                      </span>
                      <ChevronDown className="w-3 h-3 shrink-0 text-[var(--studio-text-secondary)]" />
                    </button>
                  ) : (
                    <div
                      data-testid={`group-header-${group.key}`}
                      className="h-[18px] mb-1 w-full px-2 rounded-t-[6px] flex items-center justify-between text-[9px] font-bold tracking-wider border border-[var(--studio-border)]"
                      style={{
                        backgroundColor: group.headerBg,
                        borderTop: `2px solid ${group.accentColor}`,
                      }}
                    >
                      <span style={{ color: groupHeaderTextColor }}>{group.label}</span>
                    </div>
                  )}

                  {/* Channel Cards Row inside Group (90px..140px flexible per card) */}
                  <div className="flex-1 min-h-0 flex items-stretch gap-1">
                    {group.tracks.map((track) => {
                      const selected = track.id === project.selectedTrackId;
                      const trackPeak = meters.trackPeaks[track.id] ?? 0;
                      const tracker = getTracker(track.id);
                      const isActivelyRecording = Boolean(track.armed && isRecording);

                      return (
                        <div
                          key={track.id}
                          data-testid={`mixer-strip-${track.id}`}
                          onClick={() => onSelectTrack(track.id)}
                          className={`min-w-[90px] max-w-[140px] flex-1 basis-[112px] h-full rounded-[10px] border flex flex-col cursor-pointer overflow-hidden mixer-desktop-card ${
                            selected
                              ? 'border-[var(--studio-accent-ring)]'
                              : 'border-[var(--studio-border)] hover:border-[var(--studio-text-muted)]/60'
                          }`}
                          style={
                            selected
                              ? {
                                  boxShadow: `0 0 14px -4px ${group.accentColor}40, inset 0 1px 0 ${group.accentColor}55`,
                                }
                              : undefined
                          }
                        >
                          {/* 1. Group Color Bar across top of card */}
                          <div
                            className="h-[5px] shrink-0"
                            style={{
                              background: `linear-gradient(90deg, ${group.accentColor} 0%, ${track.color} 100%)`,
                            }}
                          />

                          {/* 2. Full Channel Name + Routing */}
                          <div className="px-1.5 pt-1 pb-1 shrink-0 flex flex-col gap-0.5 border-b border-[var(--studio-border)]">
                            <div className="flex items-start justify-between gap-1 min-h-[22px]">
                              <span
                                dir="auto"
                                className="text-[12px] font-bold leading-[1.15] text-[var(--studio-text-strong)] line-clamp-2 break-words min-w-0"
                                title={track.name}
                              >
                                {track.name}
                              </span>
                            </div>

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
                              className="w-full h-[17px] px-1 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)]/70 text-[9px] font-mono text-[var(--studio-teal-text)] focus:outline-none cursor-pointer"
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
                              <option
                                value="master"
                                className="bg-[var(--studio-surface)] text-[var(--studio-text)]"
                              >
                                Master
                              </option>
                            </select>
                          </div>

                          {/* 3. Compact FX Button + Count Badge */}
                          <DesktopFxRackButton
                            effects={track.effects}
                            targetKey={track.id}
                            label={track.name}
                            onOpenRack={() =>
                              onOpenInsertPicker({
                                kind: 'track',
                                id: track.id,
                                label: track.name,
                                accentColor: track.color,
                              })
                            }
                          />

                          {/* 4. Pan (and Send) Controls */}
                          <div className="px-1 py-0.5 shrink-0 border-b border-[var(--studio-border)] flex items-center gap-0.5">
                            <DesktopKnobControl
                              label="PAN"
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
                            <DesktopKnobControl
                              label="SND"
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
                          </div>

                          {/* 5. M / S / R Buttons (M=Red, S=Yellow, R=Pulsing Red when recording) */}
                          <div className="px-1.5 py-1 shrink-0 border-b border-[var(--studio-border)] grid grid-cols-3 gap-1">
                            <button
                              type="button"
                              data-testid={`mute-btn-${track.id}`}
                              aria-label={`Mute ${track.name}`}
                              aria-pressed={track.mute}
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateTrack(track.id, { mute: !track.mute });
                              }}
                              className={`h-7 rounded-[5px] text-[11px] font-extrabold border transition-all duration-150 ${
                                track.mute
                                  ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)]/70 text-white shadow-[0_0_8px_var(--studio-rec)]/35'
                                  : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] hover:border-[var(--studio-rec)]/50'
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
                              className={`h-7 rounded-[5px] text-[11px] font-extrabold border transition-all duration-150 ${
                                track.solo
                                  ? 'bg-[var(--studio-meter-warn)] border-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)] shadow-[0_0_8px_var(--studio-meter-warn)]/35'
                                  : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] hover:border-[var(--studio-meter-warn)]/50'
                              }`}
                            >
                              S
                            </button>
                            <button
                              type="button"
                              data-testid={`arm-btn-${track.id}`}
                              aria-label={`Record Arm ${track.name}`}
                              aria-pressed={track.armed}
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateTrack(track.id, { armed: !track.armed });
                              }}
                              className={`h-7 rounded-[5px] text-[11px] font-extrabold border transition-all duration-150 ${
                                isActivelyRecording
                                  ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)] text-white mixer-rec-pulse'
                                  : track.armed
                                  ? 'bg-[var(--studio-rec)]/85 border-[var(--studio-rec-text)]/70 text-white shadow-[0_0_6px_var(--studio-rec)]/30'
                                  : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] hover:border-[var(--studio-rec)]/50'
                              }`}
                            >
                              R
                            </button>
                          </div>

                          {/* Live Signal Readout (displays 'No signal' on silent or automation tracks) */}
                          <div
                            dir="ltr"
                            data-testid={`signal-readout-${track.id}`}
                            className="h-[18px] px-1.5 shrink-0 bg-[var(--studio-canvas-bg)]/80 border-b border-[var(--studio-border)] flex items-center justify-between text-[9px] font-mono tabular-nums"
                          >
                            <span className="text-[var(--studio-text-muted)]">SIG</span>
                            <span
                              className={
                                track.type === 'automation' || trackPeak <= 0.0002
                                  ? 'text-[var(--studio-text-muted)]'
                                  : 'text-[var(--studio-teal-text)]'
                              }
                            >
                              {track.type === 'automation' || trackPeak <= 0.0002
                                ? 'No signal'
                                : `${gainToDb(trackPeak).toFixed(1)} dB`}
                            </span>
                          </div>

                          {/* 6 & 7. Fader + LED Level Meter + Digital dB Readout */}
                          <DesktopConsoleFader
                            label={`Volume Fader for ${track.name}`}
                            value={track.volume}
                            accentColor={track.color}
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
          /* DESKTOP BUSES VIEW */
          <div data-testid="mixer-buses-grid" className="flex items-stretch h-full min-w-full gap-1.5 p-1.5">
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
                  className="min-w-[104px] max-w-[140px] flex-1 h-full rounded-[10px] border border-[var(--studio-border)] flex flex-col overflow-hidden mixer-desktop-card"
                >
                  <div className="h-[5px] shrink-0" style={{ backgroundColor: meta.accentColor }} />
                  <div className="px-2 py-1.5 shrink-0 flex items-center justify-between border-b border-[var(--studio-border)]">
                    <span className="text-[12.5px] font-bold text-[var(--studio-text-strong)] truncate">
                      {meta.shortLabel}
                    </span>
                  </div>
                  <div className="h-[22px] shrink-0 px-2 bg-[var(--studio-well-bg)]/60 border-b border-[var(--studio-border)] flex items-center justify-between text-[9.5px] font-mono text-[var(--studio-teal-text)]">
                    <span>Out: Master</span>
                    <span className="text-[var(--studio-text-muted)]">{routedCount} ch</span>
                  </div>

                  <DesktopFxRackButton
                    effects={busFx}
                    targetKey={`bus-${busId}`}
                    label={`${meta.shortLabel} Bus`}
                    onOpenRack={() =>
                      onOpenInsertPicker({
                        kind: 'bus',
                        id: busId,
                        label: `${meta.shortLabel} Bus`,
                        accentColor: meta.accentColor,
                      })
                    }
                  />

                  <div className="h-[32px] shrink-0 px-2 border-b border-[var(--studio-border)] flex items-center justify-center text-[9.5px] font-mono text-[var(--studio-text-muted)]">
                    GROUP BUS
                  </div>

                  <div className="px-2 py-1.5 shrink-0 border-b border-[var(--studio-border)] grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid={`bus-mute-${busId}`}
                      onClick={() =>
                        onUpdateProject(
                          { busMutes: { ...project.busMutes!, [busId]: !busMuted } },
                          false
                        )
                      }
                      className={`h-7 rounded-[5px] text-[11px] font-extrabold border ${
                        busMuted
                          ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)]/70 text-white'
                          : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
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
                      className={`h-7 rounded-[5px] text-[11px] font-extrabold border ${
                        busSolo
                          ? 'bg-[var(--studio-meter-warn)] border-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)]'
                          : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                      }`}
                    >
                      S
                    </button>
                  </div>

                  <DesktopConsoleFader
                    label={`${meta.shortLabel} Bus Volume`}
                    value={busVol}
                    accentColor={meta.accentColor}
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

            {/* Send Return 1: Reverb */}
            <div
              data-testid="mixer-send-reverb"
              className="min-w-[104px] max-w-[140px] flex-1 h-full rounded-[10px] border border-[var(--studio-border)] flex flex-col overflow-hidden mixer-desktop-card"
            >
              <div className="h-[5px] shrink-0 bg-[var(--studio-teal)]" />
              <div className="px-2 py-1.5 shrink-0 text-[12.5px] font-bold text-[var(--studio-teal-text)] border-b border-[var(--studio-border)] truncate">
                Send: Reverb
              </div>
              <div className="h-[22px] shrink-0 px-2 bg-[var(--studio-well-bg)]/60 border-b border-[var(--studio-border)] flex items-center text-[9.5px] font-mono text-[var(--studio-text-muted)]">
                Out: Master
              </div>
              <div className="h-[78px] shrink-0 p-2 border-b border-[var(--studio-border)] bg-[var(--studio-well-bg)]/40 flex flex-col justify-center gap-1.5">
                <div className="flex items-center justify-between text-[9.5px] font-mono">
                  <span className="text-[var(--studio-text-muted)]">Decay</span>
                  <span dir="ltr" className="text-[var(--studio-teal-text)] font-bold">
                    {project.sendReverbDecay.toFixed(1)}s
                  </span>
                </div>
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
              </div>
              <div className="h-[72px] shrink-0 px-2 border-b border-[var(--studio-border)] flex items-center justify-center text-[9.5px] font-mono text-[var(--studio-text-muted)] text-center">
                FX RETURN
              </div>
              <DesktopConsoleFader
                label="Reverb Return Volume"
                value={project.sendReverbVolume ?? 0.85}
                accentColor={palette.teal}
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

            {/* Send Return 2: Delay */}
            <div
              data-testid="mixer-send-delay"
              className="min-w-[104px] max-w-[140px] flex-1 h-full rounded-[10px] border border-[var(--studio-border)] flex flex-col overflow-hidden mixer-desktop-card"
            >
              <div className="h-[5px] shrink-0 bg-[var(--studio-blue)]" />
              <div className="px-2 py-1.5 shrink-0 text-[12.5px] font-bold text-[var(--studio-blue-text)] border-b border-[var(--studio-border)] truncate">
                Send: Delay
              </div>
              <div className="h-[22px] shrink-0 px-2 bg-[var(--studio-well-bg)]/60 border-b border-[var(--studio-border)] flex items-center text-[9.5px] font-mono text-[var(--studio-text-muted)]">
                Out: Master
              </div>
              <div className="h-[78px] shrink-0 p-2 border-b border-[var(--studio-border)] bg-[var(--studio-well-bg)]/40 flex flex-col justify-center gap-1.5">
                <div className="flex items-center justify-between text-[9.5px] font-mono">
                  <span className="text-[var(--studio-text-muted)]">Feedback</span>
                  <span dir="ltr" className="text-[var(--studio-blue-text)] font-bold">
                    {Math.round(project.sendDelayFeedback * 100)}%
                  </span>
                </div>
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
              </div>
              <div className="h-[72px] shrink-0 px-2 border-b border-[var(--studio-border)] flex items-center justify-center text-[9.5px] font-mono text-[var(--studio-text-muted)] text-center">
                SYNC RETURN
              </div>
              <DesktopConsoleFader
                label="Delay Return Volume"
                value={project.sendDelayVolume ?? 0.8}
                accentColor={palette.blue}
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

      {/* Pinned Right Master Channel Card (Always wider: 158px) */}
      <aside
        data-testid="mixer-master-strip"
        aria-label="Master Channel Strip"
        className="w-[158px] shrink-0 h-full p-1.5 pl-2 bg-[var(--studio-bg)] border-l border-[var(--studio-border)] flex flex-col z-10"
      >
        {viewMode === 'channels' && (
          <div
            className="h-[18px] mb-1 shrink-0 px-2 rounded-t-[6px] flex items-center justify-between text-[9px] font-bold tracking-wider border border-[var(--studio-border)]"
            style={{
              backgroundColor: 'var(--studio-violet-tint)',
              borderTop: '2px solid var(--studio-violet)',
            }}
          >
            <span className="text-[var(--studio-violet-light)]">MASTER</span>
            <span className="text-[8.5px] font-mono text-[var(--studio-text-secondary)]">
              STEREO L/R
            </span>
          </div>
        )}

        <div className="flex-1 min-h-0 rounded-[10px] border border-[var(--studio-accent-border)] studio-copper-rim flex flex-col overflow-hidden mixer-desktop-card">
          {/* 1. Master Accent Color Bar */}
          <div
            className="h-[5px] shrink-0"
            style={{
              background:
                'linear-gradient(to right, var(--studio-violet), var(--studio-blue), var(--studio-teal))',
            }}
          />

          {/* 2. Master Full Name + LUFS */}
          <div className="px-1.5 pt-1 pb-1 shrink-0 flex flex-col gap-0.5 border-b border-[var(--studio-border)]">
            <div className="flex items-center justify-between gap-1 min-h-[22px]">
              <span className="text-[12.5px] font-extrabold tracking-wide text-[var(--studio-text-strong)]">
                MASTER
              </span>
            </div>
            <div
              dir="ltr"
              className="h-[17px] px-1.5 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)]/70 flex items-center justify-between text-[9px] font-mono text-[var(--studio-teal-text)] tabular-nums"
            >
              <span>MAIN OUT</span>
              <span>{meters.lufs <= -59.5 ? 'No signal' : `${meters.lufs.toFixed(1)} LUFS`}</span>
            </div>
          </div>

          {/* 3. Master Compact FX Button + Count Badge */}
          <DesktopFxRackButton
            effects={project.masterEffects}
            targetKey="master"
            label="Master Bus"
            onOpenRack={() =>
              onOpenInsertPicker({
                kind: 'master',
                id: 'master',
                label: 'Master Bus',
                accentColor: palette.violet,
              })
            }
          />

          {/* 4. Stereo Metering Readout (RMS & Correlation) */}
          <div
            dir="ltr"
            className="px-2 py-1 shrink-0 border-b border-[var(--studio-border)] flex flex-col justify-center gap-0.5 text-[9.5px] font-mono tabular-nums"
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

          {/* 5. Master Safe / Clip & 0 dB Reset Buttons */}
          <div className="px-2 py-1 shrink-0 border-b border-[var(--studio-border)] flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => clearClipIndicator('masterL', 'masterR')}
              className={`flex-1 h-7 rounded-[5px] text-[10px] font-mono font-bold border transition-colors ${
                getTracker('masterL').clipped || getTracker('masterR').clipped
                  ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)] text-white'
                  : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-play-text)]'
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
              className="w-7 h-7 rounded-[5px] bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] flex items-center justify-center transition-colors"
              title="Reset Master to 0.0 dB"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 6 & 7. Master Fader + Dual L/R LED Meters + Digital dB Readout */}
          <DesktopConsoleFader
            label="Master Volume Fader"
            value={project.masterVolume}
            accentColor={palette.violet}
            peak={meters.peakL}
            peakR={meters.peakR}
            tracker={getTracker('masterL')}
            trackerR={getTracker('masterR')}
            isMaster
            onClearClip={() => clearClipIndicator('masterL', 'masterR')}
            onChange={onUpdateMasterVolume}
            sliderTestId="fader-master"
            clipTestId="clip-led-master"
            meterTestId="meter-master"
          />
        </div>
      </aside>
    </div>
  );
};
