import React, { useMemo, useRef } from 'react';
import {
  buildEffectGraphic,
  getEffectCategoryTheme,
  serializeEffectGraphicParams,
} from '../core/effectGraphics';
import { EFFECT_CATEGORIES } from '../core/presets';
import { EffectCatalogEntry, EffectType, Language } from '../core/types';

interface EffectMiniGraphicProps {
  type: EffectType;
  category: EffectCatalogEntry['category'];
  params?: Record<string, number>;
  enabled?: boolean;
  variant?: 'card' | 'row';
  className?: string;
}

export const EffectMiniGraphic: React.FC<EffectMiniGraphicProps> = React.memo(
  ({ type, category, params, enabled = true, variant = 'card', className = '' }) => {
    const paramKey = serializeEffectGraphicParams(params);
    const theme = getEffectCategoryTheme(category);
    const spec = useMemo(
      () => buildEffectGraphic(type, params, enabled),
      [type, paramKey, enabled]
    );

    const isRow = variant === 'row';

    return (
      <div
        dir="ltr"
        aria-hidden="true"
        data-testid={`effect-graphic-${type}`}
        className={`relative overflow-hidden rounded-lg border select-none ${
          isRow ? 'w-[54px] sm:w-[68px] md:w-[78px] h-[34px] shrink-0' : 'w-full h-[54px]'
        } ${className}`}
        style={{
          backgroundColor: 'var(--studio-canvas-bg)',
          borderColor: enabled ? theme.border : 'var(--studio-border)',
        }}
      >
        {/* Subtle category glow fill behind graphic */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at 50% 45%, ${theme.tint} 0%, transparent 78%)`,
            opacity: enabled ? 0.9 : 0.35,
          }}
        />
        <svg
          viewBox={spec.viewBox}
          preserveAspectRatio="none"
          className="relative w-full h-full block"
        >
          {spec.lines.map((ln, idx) => (
            <line
              key={`ln-${idx}`}
              x1={ln.x1}
              y1={ln.y1}
              x2={ln.x2}
              y2={ln.y2}
              stroke={ln.secondary ? theme.text : 'var(--studio-canvas-label)'}
              strokeWidth={ln.secondary ? 1.1 : 0.85}
              strokeDasharray={ln.dashed ? '2.5 2.5' : undefined}
              strokeOpacity={ln.opacity ?? 0.45}
            />
          ))}

          {spec.bars.map((b, idx) => (
            <rect
              key={`bar-${idx}`}
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
              rx={b.rx ?? 1.5}
              fill={b.secondary ? theme.text : theme.accent}
              fillOpacity={b.opacity ?? 0.85}
            />
          ))}

          {spec.paths.map((pth, idx) =>
            pth.fillArea ? (
              <path
                key={`area-${idx}`}
                d={pth.d}
                fill={pth.secondary ? theme.text : theme.accent}
                fillOpacity={pth.opacity ?? 0.22}
              />
            ) : (
              <path
                key={`path-${idx}`}
                d={pth.d}
                fill="none"
                stroke={pth.secondary ? theme.text : theme.accent}
                strokeWidth={pth.strokeWidth ?? 1.85}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={pth.dashed ? '2.5 2.5' : undefined}
                strokeOpacity={pth.opacity ?? 0.95}
              />
            )
          )}

          {spec.circles.map((c, idx) => (
            <circle
              key={`cir-${idx}`}
              cx={c.cx}
              cy={c.cy}
              r={c.r}
              fill={c.filled ? (c.secondary ? theme.text : theme.accent) : 'var(--studio-canvas-bg)'}
              stroke={c.secondary ? theme.text : theme.accent}
              strokeWidth={1}
              fillOpacity={c.opacity ?? 1}
              strokeOpacity={c.opacity ?? 1}
            />
          ))}
        </svg>
      </div>
    );
  },
  (prev, next) =>
    prev.type === next.type &&
    prev.category === next.category &&
    (prev.enabled ?? true) === (next.enabled ?? true) &&
    (prev.variant ?? 'card') === (next.variant ?? 'card') &&
    prev.className === next.className &&
    serializeEffectGraphicParams(prev.params) === serializeEffectGraphicParams(next.params)
);

interface EffectCardProps {
  spec: EffectCatalogEntry;
  lang: Language;
  size?: 'full' | 'compact';
  testId?: string;
  isScrollingRef?: React.MutableRefObject<number>;
  onSelect: (spec: EffectCatalogEntry) => void;
}

export const EffectCard: React.FC<EffectCardProps> = React.memo(
  ({ spec, lang, size = 'full', testId, isScrollingRef, onSelect }) => {
    const theme = getEffectCategoryTheme(spec.category);
    const categoryMeta = EFFECT_CATEGORIES.find((c) => c.id === spec.category);
    const categoryLabel =
      (lang === 'ar' ? categoryMeta?.labelAr : categoryMeta?.label) ?? spec.category;
    const effectTitle = lang === 'ar' ? spec.nameAr : spec.name;

    const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
    const movedTooFarRef = useRef(false);

    return (
      <button
        type="button"
        data-testid={testId ?? `pick-fx-${spec.type}`}
        aria-label={`${effectTitle} — ${categoryLabel}`}
        onPointerDown={(e) => {
          pointerStartRef.current = { x: e.clientX, y: e.clientY };
          movedTooFarRef.current = false;
        }}
        onPointerMove={(e) => {
          if (!pointerStartRef.current) return;
          if (e.pointerType !== 'mouse') {
            const dist = Math.hypot(
              e.clientX - pointerStartRef.current.x,
              e.clientY - pointerStartRef.current.y
            );
            if (dist > 8) {
              movedTooFarRef.current = true;
            }
          }
        }}
        onPointerCancel={() => {
          pointerStartRef.current = null;
          movedTooFarRef.current = true;
        }}
        onClick={(e) => {
          if (movedTooFarRef.current) {
            movedTooFarRef.current = false;
            pointerStartRef.current = null;
            e.preventDefault();
            return;
          }
          if (isScrollingRef && Date.now() - isScrollingRef.current < 160) {
            pointerStartRef.current = null;
            e.preventDefault();
            return;
          }
          pointerStartRef.current = null;
          onSelect(spec);
        }}
        className={`group relative w-full min-h-[44px] rounded-xl studio-glass-card border text-start flex flex-col justify-between overflow-hidden transition-colors transition-transform active:scale-[0.985] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-accent-ring)] ${
          size === 'compact' ? 'p-2.5 gap-2' : 'p-3 gap-2.5'
        }`}
        style={{
          borderColor: 'var(--studio-border)',
        }}
      >
        {/* Top thin category accent bar */}
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[3px]"
          style={{ backgroundColor: theme.accent }}
        />

        {/* Real DSP Graphic Canvas */}
        <div className="pt-0.5 w-full">
          <EffectMiniGraphic
            type={spec.type}
            category={spec.category}
            variant="card"
            className={size === 'compact' ? '!h-[46px]' : '!h-[58px]'}
          />
        </div>

        {/* Title (up to 2 lines cleanly wrapped, never truncated) & Category Metadata */}
        <div className="w-full min-w-0 flex flex-col gap-1">
          <div
            dir="auto"
            className={`font-bold text-[var(--studio-text-strong)] leading-snug whitespace-normal break-words ${
              size === 'compact' ? 'text-xs' : 'text-[13px]'
            }`}
          >
            {effectTitle}
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: theme.accent }}
              aria-hidden="true"
            />
            <span
              className="text-[10px] font-semibold leading-tight whitespace-normal break-words"
              style={{ color: theme.text }}
            >
              {categoryLabel}
            </span>
          </div>
        </div>
      </button>
    );
  }
);
