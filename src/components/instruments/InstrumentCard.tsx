import React from 'react';
import { Heart, SlidersHorizontal } from 'lucide-react';
import { CanonicalInstrumentId, InstrumentCategory, Language } from '../../core/types';
import { getCategoryCssVars } from '../../core/instruments/discovery';
import { INSTRUMENT_CATEGORIES } from '../../core/instruments/registry';
import { InstrumentIllustration } from './InstrumentIllustration';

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
  const accent = (catMeta as { accentHex?: string } | undefined)?.accentHex ?? '#F59E0B';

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
      className={`group relative rounded-2xl border cursor-pointer select-none outline-none overflow-hidden focus-visible:ring-2 focus-visible:ring-[var(--studio-accent-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--studio-bg)] transition-all ${
        compact ? 'p-0' : 'p-0'
      } ${selected ? 'inst-card-surface inst-card-selected' : 'inst-card-surface'}`}
    >
      {/* Hero illustration — realistic instrument silhouette */}
      <div
        className={`relative ${compact ? 'h-[72px]' : 'h-[96px]'} flex items-center justify-center overflow-hidden`}
        style={{
          background: `radial-gradient(ellipse at 50% 70%, ${accent}33 0%, transparent 65%), linear-gradient(165deg, ${accent}18 0%, rgba(0,0,0,0.35) 55%, rgba(0,0,0,0.55) 100%)`,
        }}
      >
        <div
          className={`relative ${compact ? 'w-[88%] h-[78%]' : 'w-[90%] h-[82%]'} transition-transform duration-200 group-hover:scale-105`}
          style={{ color: accent, filter: `drop-shadow(0 6px 14px ${accent}55)` }}
        >
          <InstrumentIllustration instrumentId={instrument.id} color="currentColor" />
        </div>

        {/* Top-right actions */}
        <div className="absolute top-1.5 right-1.5 flex items-center gap-1 z-10">
          {previewing && (
            <span
              className="inline-flex items-end gap-[2px] h-5 px-1.5 rounded-md bg-black/45 border border-white/10"
              aria-label={lang === 'ar' ? 'جاري المعاينة' : 'Previewing'}
            >
              <span className="w-[2px] h-2 rounded-full inst-preview-bar" style={{ backgroundColor: accent }} />
              <span
                className="w-[2px] h-3.5 rounded-full inst-preview-bar"
                style={{ backgroundColor: accent, animationDelay: '120ms' }}
              />
              <span
                className="w-[2px] h-2 rounded-full inst-preview-bar"
                style={{ backgroundColor: accent, animationDelay: '240ms' }}
              />
            </span>
          )}
          {isModified && (
            <span
              title={lang === 'ar' ? 'تعديلات مخصصة' : 'Custom settings'}
              className="w-6 h-6 rounded-md flex items-center justify-center border border-white/15 bg-black/40 text-white/80"
            >
              <SlidersHorizontal className="w-3 h-3" />
            </span>
          )}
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
            className="touch-hit-44 w-7 h-7 rounded-lg flex items-center justify-center bg-black/35 border border-white/10 transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-accent-ring)]"
            style={{ color: isFavorite ? 'var(--inst-heart-active)' : 'rgba(255,255,255,0.55)' }}
          >
            <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Soft bottom fade into content */}
        <div
          className="absolute inset-x-0 bottom-0 h-8 pointer-events-none"
          style={{
            background: 'linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.35) 100%)',
          }}
        />
      </div>

      {/* Labels */}
      <div className={`${compact ? 'px-2.5 pt-2 pb-2' : 'px-3 pt-2.5 pb-2.5'}`}>
        <div className="min-w-0">
          <div className="text-[13px] font-bold leading-snug text-[var(--studio-text-strong)] truncate">
            {primaryName}
          </div>
          <div className="text-[11px] leading-tight text-[var(--studio-text-muted)] truncate mt-0.5">
            {secondaryName}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-1.5">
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
    </div>
  );
};
