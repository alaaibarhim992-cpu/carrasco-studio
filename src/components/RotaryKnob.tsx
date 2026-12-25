import React, { useEffect, useRef, useState } from 'react';
import { normalizeNumericDigits } from '../core/numericInput';

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  size?: 'sm' | 'md' | 'fx' | 'lg';
  color?: string;
  bipolar?: boolean;
  disabled?: boolean;
  formatValue?: (val: number) => string;
  onChange: (val: number) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundToStep(val: number, min: number, step: number): number {
  const safeStep = step > 0 ? step : 0.01;
  const steps = Math.round((val - min) / safeStep);
  const raw = min + steps * safeStep;
  const decimals = (safeStep.toString().split('.')[1] ?? '').length;
  return Number(raw.toFixed(decimals));
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const diff = Math.abs(endAngle - startAngle);
  const largeArcFlag = diff <= 180 ? '0' : '1';
  const sweepFlag = endAngle >= startAngle ? '1' : '0';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} ${sweepFlag} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  unit = '',
  size = 'md',
  color = 'var(--studio-violet)',
  bipolar = false,
  disabled = false,
  formatValue,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startVal: number; moved: boolean } | null>(null);
  const lastTapRef = useRef<number>(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const pxSize = size === 'sm' ? 40 : size === 'fx' ? 56 : size === 'lg' ? 62 : 48;
  const radius = size === 'sm' ? 15 : size === 'fx' ? 22 : size === 'lg' ? 24 : 18;
  const center = pxSize / 2;

  const span = Math.max(0.0001, max - min);
  const safeVal = Number.isFinite(value) ? value : min;
  const norm = clamp((safeVal - min) / span, 0, 1);

  const minAngle = -135;
  const maxAngle = 135;
  const currentAngle = minAngle + norm * (maxAngle - minAngle);
  const zeroNorm = clamp((0 - min) / span, 0, 1);
  const zeroAngle = bipolar ? minAngle + zeroNorm * (maxAngle - minAngle) : minAngle;

  const arcStart = Math.min(zeroAngle, currentAngle);
  const arcEnd = Math.max(zeroAngle, currentAngle);
  const hasArc = Math.abs(arcEnd - arcStart) > 0.5;

  const trackPath = describeArc(center, center, radius, minAngle, maxAngle);
  const activePath = hasArc ? describeArc(center, center, radius, arcStart, arcEnd) : '';
  const indicatorEnd = polarToCartesian(center, center, radius - 4, currentAngle);
  const indicatorStart = polarToCartesian(center, center, radius * 0.34, currentAngle);

  const displayText = formatValue
    ? formatValue(safeVal)
    : `${step < 1 ? safeVal.toFixed(step < 0.1 ? 2 : 1) : Math.round(safeVal)}${unit ? ` ${unit}` : ''}`;

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const openNumericEditor = () => {
    if (disabled) return;
    setDraft(step < 1 ? safeVal.toFixed(step < 0.1 ? 2 : 1) : String(Math.round(safeVal)));
    setEditing(true);
  };

  const commitNumericDraft = () => {
    const normalized = normalizeNumericDigits(draft).trim();
    const parsed = Number(normalized);
    if (normalized.length > 0 && Number.isFinite(parsed)) {
      const next = clamp(roundToStep(parsed, min, step), min, max);
      onChange(next);
    }
    setEditing(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.stopPropagation();
    const now = Date.now();
    if (e.pointerType === 'touch' && now - lastTapRef.current < 320) {
      lastTapRef.current = 0;
      openNumericEditor();
      return;
    }
    lastTapRef.current = now;
    dragRef.current = { startY: e.clientY, startVal: safeVal, moved: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || disabled) return;
    const dy = dragRef.current.startY - e.clientY;
    if (Math.abs(dy) > 2) dragRef.current.moved = true;
    const sensitivity = e.shiftKey ? 280 : 120;
    const delta = (dy / sensitivity) * span;
    const next = clamp(roundToStep(dragRef.current.startVal + delta, min, step), min, max);
    onChange(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const fineStep = e.shiftKey ? step * 5 : step;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(clamp(roundToStep(safeVal + fineStep, min, step), min, max));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(clamp(roundToStep(safeVal - fineStep, min, step), min, max));
    } else if (e.key === 'Home' && defaultValue !== undefined) {
      e.preventDefault();
      onChange(defaultValue);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      openNumericEditor();
    }
  };

  return (
    <div
      dir="ltr"
      className={`flex flex-col items-center gap-0.5 select-none min-w-0 ${
        disabled ? 'opacity-45 pointer-events-none' : ''
      }`}
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={safeVal}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (e.shiftKey && defaultValue !== undefined) {
            onChange(defaultValue);
          } else {
            openNumericEditor();
          }
        }}
        onKeyDown={handleKeyDown}
        title={`${label}: ${displayText} (Drag up/down · Double-click to type value · Shift+Double-click/Home to reset)`}
        className="touch-hit-44 relative flex items-center justify-center cursor-ns-resize touch-none rounded-full focus-visible:outline-2 focus-visible:outline-[var(--studio-violet)]"
        style={{ width: pxSize, height: pxSize }}
      >
        <svg width={pxSize} height={pxSize} viewBox={`0 0 ${pxSize} ${pxSize}`}>
          <path
            d={trackPath}
            fill="none"
            stroke="var(--studio-knob-track)"
            strokeWidth={size === 'sm' ? 3 : 3.5}
            strokeLinecap="round"
          />
          <circle
            cx={center}
            cy={center}
            r={radius - 5}
            fill="var(--studio-knob-fill)"
            stroke="var(--studio-knob-rim)"
            strokeWidth={1.2}
          />
          <circle
            cx={center}
            cy={center}
            r={Math.max(4, radius - 9)}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={1}
          />
          {activePath && (
            <path
              d={activePath}
              fill="none"
              stroke={color}
              strokeWidth={size === 'sm' ? 3 : 3.5}
              strokeLinecap="round"
            />
          )}
          <line
            x1={indicatorStart.x}
            y1={indicatorStart.y}
            x2={indicatorEnd.x}
            y2={indicatorEnd.y}
            stroke="var(--studio-knob-needle)"
            strokeWidth={2.2}
            strokeLinecap="round"
          />
        </svg>
      </div>

      <span className="text-[10px] font-medium text-[var(--studio-text-secondary)] truncate max-w-[78px] text-center leading-tight">
        {label}
      </span>

      {editing ? (
        <input
          ref={inputRef}
          type="text"
          inputMode={step < 1 ? 'decimal' : 'numeric'}
          dir="ltr"
          aria-label={`${label} numeric input`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitNumericDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitNumericDraft();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(false);
            }
          }}
          className="w-16 h-5 px-1 text-[10px] font-mono text-center rounded bg-[var(--studio-bg)] border border-[var(--studio-teal)] text-[var(--studio-teal-text)] focus:outline-none"
        />
      ) : (
        <button
          type="button"
          onDoubleClick={(e) => {
            e.stopPropagation();
            openNumericEditor();
          }}
          onClick={(e) => {
            if (e.detail === 2) openNumericEditor();
          }}
          dir="ltr"
          title="Double-click to type exact value"
          className="text-[10px] font-mono text-[var(--studio-teal-text)] tabular-nums leading-none px-1 py-0.5 rounded hover:bg-[var(--studio-elevated)] cursor-text"
        >
          {displayText}
        </button>
      )}
    </div>
  );
};
