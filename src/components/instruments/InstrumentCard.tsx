import React from 'react';
import { Heart, SlidersHorizontal } from 'lucide-react';
import { CanonicalInstrumentId, InstrumentCategory, Language } from '../../core/types';
import { getCategoryCssVars } from '../../core/instruments/discovery';
import { INSTRUMENT_CATEGORIES } from '../../core/instruments/registry';
import { InstrumentSvgIcon } from './InstrumentIcons';

export interface InstrumentCardData {
  id: CanonicalInstrumentId;
  nameEn: string;
  nameAr: string;
  category: InstrumentCategory;
  defaultOctave: number;
  minMidi: number;
  maxMidi: number;
}

interface InstrumentCardProps {
  instrument: InstrumentCardData;
  lang: Language;
  selected: boolean;
  previewing: boolean;
  isFavorite: boolean;
  isModified?: boolean;
  compact?: boolean;
  onSelect: (id: CanonicalInstrumentId) => void;
  onToggleFavorite: (id: CanonicalInstrumentId) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  cardRef?: (el: HTMLDivElement | null) => void;
}

export const InstrumentCard: React.FC<InstrumentCardProps> = ({
  instrument,
  lang,
  selected,
  previewing,
  isFavorite,
  isModified = false,
  compact = false,
  onSelect,
  onToggleFavorite,
  onKeyDown,
  cardRef,
}) => {
  const catMeta = INSTRUMENT_CATEGORIES.find((c) => c.id === instrument.category);
  const catVars = getCategoryCssVars(instrument.category) as React.CSSProperties;
  const primaryName = lang === 'ar' ? instrument.nameAr : instrument.nameEn;
  const secondaryName = lang === 'ar' ? instrument.nameEn : instrument.nameAr;
  const catLabel = lang === 'ar' ? catMeta?.labelAr ?? instrument.category : catMeta?.label ?? instrument.category;

  return (
    <div
      ref={cardRef}
      role="option"
      aria-selected={selected}
      tabIndex={0}
      data-instrument-card={instrument.id}
      data-selected={selected ? 'true' : 'false'}
      data-previewing={previewing ? 'true' : 'false'}
      style={catVars}
      onClick={() => onSelect(instrument.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSelect(instrument.id);
          return;
        }
        onKeyDown?.(e);
      }}
      className={`group relative rounded-xl border cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-accent-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--studio-bg)] ${
        compact ? 'p-2.5' : 'p-3'
      } ${
        selected
          ? 'inst-card-surface inst-card-selected'
          : 'inst-card-surface'
      }`}
    >
      {/* Top category accent stripe */}
      <span
        aria-hidden="true"
        className="absolute inset-x-3 top-0 h-[2px] rounded-b-full opacity-80 transition-opacity group-hover:opacity-100"
        style={{ backgroundColor: 'var(--cat-color)' }}
      />

      <div className="flex items-start justify-between gap-2 mb-2">
        {/* Unique geometric SVG Icon */}
        <div
          className={`${compact ? 'w-9 h-9' : 'w-10 h-10'} rounded-lg flex items-center justify-center shrink-0 border transition-colors`}
          style={{
            backgroundColor: 'var(--cat-tint)',
            borderColor: 'var(--cat-border)',
            color: 'var(--cat-text)',
          }}
        >
          <InstrumentSvgIcon
            instrumentId={instrument.id}
            className={compact ? 'w-5 h-5' : 'w-5 h-5'}
          />
        </div>

        <div className="flex items-center gap-1">
          {/* Audition / Previewing animated wave bars */}
          {previewing && (
            <span
              className="inline-flex items-end gap-[2px] h-4 px-1.5 rounded bg-[var(--inst-surface-subtle)] border border-[var(--cat-border)]"
              aria-label={lang === 'ar' ? 'جاري المعاينة' : 'Previewing'}
            >
              <span
                className="w-[2px] h-2 rounded-full inst-preview-bar"
                style={{ backgroundColor: 'var(--cat-color)' }}
              />
              <span
                className="w-[2px] h-3 rounded-full inst-preview-bar"
                style={{ backgroundColor: 'var(--cat-color)', animationDelay: '120ms' }}
              />
              <span
                className="w-[2px] h-2 rounded-full inst-preview-bar"
                style={{ backgroundColor: 'var(--cat-color)', animationDelay: '240ms' }}
              />
            </span>
          )}

          {isModified && (
            <span
              title={lang === 'ar' ? 'تعديلات مخصصة' : 'Custom settings'}
              className="w-5 h-5 rounded flex items-center justify-center border border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] text-[var(--cat-text)]"
            >
              <SlidersHorizontal className="w-3 h-3" />
            </span>
          )}

          {/* Favorite Heart Button (>= 44px touch hit via touch-hit-44) */}
          <button
            type="button"
            data-favorite-btn={instrument.id}
            aria-label={
              isFavorite
                ? lang === 'ar'
                  ? `إزالة ${primaryName} من المفضلة`
                  : `Remove ${primaryName} from favorites`
                : lang === 'ar'
                ? `إضافة ${primaryName} إلى المفضلة`
                : `Add ${primaryName} to favorites`
            }
            aria-pressed={isFavorite}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(instrument.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
              }
            }}
            className="touch-hit-44 w-7 h-7 rounded-lg flex items-center justify-center transition-colors hover:bg-[var(--inst-surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-accent-ring)]"
            style={{
              color: isFavorite ? 'var(--inst-heart-active)' : 'var(--studio-text-muted)',
            }}
          >
            <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>

      {/* Primary + Secondary Labels */}
      <div className="min-w-0">
        <div className="text-[13px] font-bold leading-snug text-[var(--studio-text-strong)] truncate">
          {primaryName}
        </div>
        <div className="text-[11px] leading-tight text-[var(--studio-text-muted)] truncate mt-0.5">
          {secondaryName}
        </div>
      </div>

      {/* Category Tag + Octave/Mode Badge */}
      <div className="mt-2.5 flex items-center justify-between gap-1.5">
        <span
          className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold truncate border"
          style={{
            backgroundColor: 'var(--cat-tint)',
            borderColor: 'var(--cat-border)',
            color: 'var(--cat-text)',
          }}
        >
          {catLabel}
        </span>
        <span className="text-[10px] font-mono tabular-nums text-[var(--studio-text-muted)] shrink-0">
          {instrument.id === 'drum-kit' ? '8 PADS' : `C${instrument.defaultOctave}`}
        </span>
      </div>
    </div>
  );
};
