import React, { useRef } from 'react';
import { Heart, Play, RotateCcw, Sliders } from 'lucide-react';
import {
  CanonicalInstrumentId,
  InstrumentControlSettings,
  Language,
} from '../../core/types';
import {
  getCategoryCssVars,
  ResolvedInstrumentControls,
} from '../../core/instruments/discovery';
import {
  getInstrumentDefinition,
  INSTRUMENT_CATEGORIES,
} from '../../core/instruments/registry';
import { InstrumentSvgIcon } from './InstrumentIcons';
import { getFamilyControls } from '../../core/instruments/familyControls';
import { VirtualKeyboard } from './VirtualKeyboard';
import { getInstrumentPresets } from '../../core/instruments/presets';

interface InstrumentControlPanelProps {
  instrumentId: CanonicalInstrumentId;
  lang: Language;
  controls: ResolvedInstrumentControls;
  isFavorite: boolean;
  isPreviewing: boolean;
  isDrumTrack?: boolean;
  octave: number;
  onChangeOctave: (updater: (prev: number) => number) => void;
  externalPressedPitches: number[];
  compact?: boolean;
  onUpdateControl: (patch: Partial<InstrumentControlSettings>) => void;
  onResetControl: (key: keyof InstrumentControlSettings) => void;
  onResetAllControls: () => void;
  onToggleFavorite: (id: CanonicalInstrumentId) => void;
  onAudition: () => void;
  onLiveNoteOn: (voiceKey: string, midiPitch: number, velocity?: number) => void;
  onLiveNoteOff: (voiceKey: string) => void;
}

interface ParamSliderCardProps {
  testId: string;
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  defaultValue: number;
  isCustomized: boolean;
  resetHint: string;
  compact?: boolean;
  onChange: (val: number) => void;
  onReset: () => void;
}

const ParamSliderCard: React.FC<ParamSliderCardProps> = ({
  testId,
  label,
  valueText,
  min,
  max,
  step,
  value,
  defaultValue,
  isCustomized,
  resetHint,
  compact = false,
  onChange,
  onReset,
}) => {
  const longPressTimerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    startPointRef.current = null;
  };

  return (
    <div
      data-testid={testId}
      className={`rounded-xl border border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] ${
        compact ? 'p-2' : 'p-2.5'
      } transition-colors`}
    >
      <div
        role="button"
        tabIndex={0}
        title={resetHint}
        data-testid={`${testId}-reset-area`}
        onDoubleClick={(e) => {
          e.preventDefault();
          onReset();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Backspace' || e.key === 'Delete') {
            e.preventDefault();
            onReset();
          }
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          startPointRef.current = { x: e.clientX, y: e.clientY };
          clearLongPress();
          startPointRef.current = { x: e.clientX, y: e.clientY };
          longPressTimerRef.current = window.setTimeout(() => {
            longPressTimerRef.current = null;
            onReset();
          }, 500);
        }}
        onPointerMove={(e) => {
          if (!startPointRef.current) return;
          const dx = Math.abs(e.clientX - startPointRef.current.x);
          const dy = Math.abs(e.clientY - startPointRef.current.y);
          if (dx > 8 || dy > 8) {
            clearLongPress();
          }
        }}
        onPointerUp={clearLongPress}
        onPointerCancel={clearLongPress}
        className="flex items-center justify-between gap-2 mb-1 cursor-pointer select-none"
      >
        <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)] flex items-center gap-1.5">
          <span>{label}</span>
          {isCustomized && (
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: 'var(--cat-color, var(--studio-teal))' }}
            />
          )}
        </span>
        <span
          data-testid={`${testId}-value`}
          className="text-[11px] font-mono font-bold tabular-nums text-[var(--cat-text, var(--studio-teal-text))]"
        >
          {valueText}
        </span>
      </div>

      <input
        type="range"
        aria-label={label}
        data-testid={`${testId}-slider`}
        data-default-value={String(defaultValue)}
        min={min}
        max={max}
        step={step}
        value={value}
        onDoubleClick={(e) => {
          e.preventDefault();
          onReset();
        }}
        onChange={(e) => onChange(Number(e.target.value))}
        className="studio-slider w-full"
      />
    </div>
  );
};

export const InstrumentControlPanel: React.FC<InstrumentControlPanelProps> = ({
  instrumentId,
  lang,
  controls,
  isFavorite,
  isPreviewing,
  isDrumTrack = false,
  octave,
  onChangeOctave,
  externalPressedPitches,
  compact = false,
  onUpdateControl,
  onResetControl,
  onResetAllControls,
  onToggleFavorite,
  onAudition,
  onLiveNoteOn,
  onLiveNoteOff,
}) => {
  const def = getInstrumentDefinition(instrumentId);
  const catMeta = INSTRUMENT_CATEGORIES.find((c) => c.id === def.category);
  const catVars = getCategoryCssVars(def.category) as React.CSSProperties;

  const primaryName = lang === 'ar' ? def.nameAr : def.nameEn;
  const secondaryName = lang === 'ar' ? def.nameEn : def.nameAr;
  const catLabel = lang === 'ar' ? catMeta?.labelAr ?? def.category : catMeta?.label ?? def.category;
  const resetHint =
    lang === 'ar'
      ? 'نقر مزدوج أو ضغط مطوّل (0.5 ثانية) لإرجاع الافتراضي'
      : 'Double-click or hold (500ms) to reset to patch default';

  const formatCutoff = (hz: number) =>
    hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${Math.round(hz)} Hz`;
  const formatMsOrSec = (sec: number) =>
    sec < 1 ? `${Math.round(sec * 1000)} ms` : `${sec.toFixed(2)} s`;

  return (
    <div
      style={catVars}
      data-testid="instrument-control-panel"
      className={`flex flex-col ${compact ? 'gap-2.5 p-2.5' : 'gap-3 p-3.5'}`}
    >
      {/* Instrument Header Card */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--inst-border)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: 'var(--cat-tint)',
              borderColor: 'var(--cat-border)',
              color: 'var(--cat-text)',
            }}
          >
            <InstrumentSvgIcon instrumentId={def.id} className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-bold text-[var(--studio-text-strong)] truncate">
                {primaryName}
              </h3>
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0"
                style={{
                  backgroundColor: 'var(--cat-tint)',
                  borderColor: 'var(--cat-border)',
                  color: 'var(--cat-text)',
                }}
              >
                {catLabel}
              </span>
            </div>
            <p className="text-[11px] text-[var(--studio-text-muted)] truncate">
              {secondaryName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="panel-audition-btn"
            onClick={onAudition}
            aria-label={lang === 'ar' ? 'استماع للآلة' : 'Audition instrument'}
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
              isPreviewing
                ? 'border-[var(--cat-color)] bg-[var(--cat-tint)] text-[var(--studio-text-strong)]'
                : 'border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] hover:border-[var(--cat-border)] text-[var(--studio-text-strong)]'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
          </button>

          <button
            type="button"
            data-testid="panel-favorite-btn"
            aria-label={lang === 'ar' ? 'تبديل المفضلة' : 'Toggle favorite'}
            aria-pressed={isFavorite}
            onClick={() => onToggleFavorite(def.id)}
            className="touch-hit-44 w-8 h-8 rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] flex items-center justify-center transition-colors"
            style={{
              color: isFavorite ? 'var(--inst-heart-active)' : 'var(--studio-text-muted)',
            }}
          >
            <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>

          {controls.isModified && (
            <button
              type="button"
              data-testid="panel-reset-all-btn"
              onClick={onResetAllControls}
              title={lang === 'ar' ? 'إرجاع كل الإعدادات للافتراضي' : 'Reset all to defaults'}
              aria-label={lang === 'ar' ? 'إعادة ضبط الكل' : 'Reset all controls'}
              className="h-8 px-2 rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] hover:border-[var(--studio-accent-border)] text-[11px] font-semibold text-[var(--studio-text-secondary)] inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'إرجاع' : 'Reset'}</span>
            </button>
          )}
        </div>
      </div>

      {!isDrumTrack && (
        <div data-testid="instrument-presets" className="flex flex-wrap gap-1.5">
          {getInstrumentPresets(instrumentId).map(({ nameEn, nameAr, settings }) => {
            const active =
              Math.abs(controls.cutoff - settings.cutoff) <= 5 &&
              Math.abs(controls.attack - settings.attack) <= 0.001 &&
              Math.abs(controls.release - settings.release) <= 0.003 &&
              Math.abs(controls.reverbSend - settings.reverbSend) <= 0.005;
            return (
              <button
                key={nameEn}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateControl(settings)}
                className={`min-h-8 px-3 rounded-lg border text-xs font-semibold text-[var(--studio-text-strong)] ${
                  active
                    ? 'border-[var(--cat-color)] bg-[var(--cat-tint)]'
                    : 'border-[var(--inst-border)] bg-[var(--inst-surface-subtle)]'
                }`}
              >
                {lang === 'ar' ? nameAr : nameEn}
              </button>
            );
          })}
        </div>
      )}

      {/* Precision Studio Controls */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-[var(--studio-text-muted)]">
          <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider">
            <Sliders className="w-3 h-3 text-[var(--cat-text)]" />
            <span>{lang === 'ar' ? 'معلمات الآلة الصوتية' : 'Instrument Controls'}</span>
          </span>
          <span>{lang === 'ar' ? 'دبل كليك أو لمس مطول للضبط' : 'Dbl-click / hold to reset'}</span>
        </div>

        <div className={`grid ${compact ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'} gap-2`}>
          <ParamSliderCard
            testId="ctrl-volume"
            label={lang === 'ar' ? 'مستوى الصوت (Volume)' : 'Volume'}
            valueText={`${Math.round(controls.volume * 100)}%`}
            min={0}
            max={1.5}
            step={0.01}
            value={controls.volume}
            defaultValue={controls.defaults.volume}
            isCustomized={Math.abs(controls.volume - controls.defaults.volume) > 0.005}
            resetHint={resetHint}
            compact={compact}
            onChange={(v) => onUpdateControl({ volume: v })}
            onReset={() => onResetControl('volume')}
          />

          <ParamSliderCard
            testId="ctrl-cutoff"
            label={lang === 'ar' ? 'تردد الفلتر (Cutoff)' : 'Filter Cutoff'}
            valueText={formatCutoff(controls.cutoff)}
            min={150}
            max={16000}
            step={25}
            value={controls.cutoff}
            defaultValue={controls.defaults.cutoff}
            isCustomized={Math.abs(controls.cutoff - controls.defaults.cutoff) > 5}
            resetHint={resetHint}
            compact={compact}
            onChange={(v) => onUpdateControl({ cutoff: v })}
            onReset={() => onResetControl('cutoff')}
          />

          <ParamSliderCard
            testId="ctrl-attack"
            label={lang === 'ar' ? 'الهجوم (Attack)' : 'Attack'}
            valueText={formatMsOrSec(controls.attack)}
            min={0.002}
            max={0.8}
            step={0.002}
            value={controls.attack}
            defaultValue={controls.defaults.attack}
            isCustomized={Math.abs(controls.attack - controls.defaults.attack) > 0.0008}
            resetHint={resetHint}
            compact={compact}
            onChange={(v) => onUpdateControl({ attack: v })}
            onReset={() => onResetControl('attack')}
          />

          <ParamSliderCard
            testId="ctrl-release"
            label={lang === 'ar' ? 'الارتداد (Release)' : 'Release'}
            valueText={formatMsOrSec(controls.release)}
            min={0.02}
            max={2.0}
            step={0.01}
            value={controls.release}
            defaultValue={controls.defaults.release}
            isCustomized={Math.abs(controls.release - controls.defaults.release) > 0.002}
            resetHint={resetHint}
            compact={compact}
            onChange={(v) => onUpdateControl({ release: v })}
            onReset={() => onResetControl('release')}
          />

          {!isDrumTrack &&
            getFamilyControls(instrumentId).map(({ key, labelEn, labelAr, min }) => (
              <ParamSliderCard
                key={`${instrumentId}-${key}`}
                testId={`ctrl-${key}`}
                label={lang === 'ar' ? labelAr : labelEn}
                valueText={`${controls[key] > 0 ? '+' : ''}${Math.round(controls[key] * 100)}%`}
                min={min}
                max={1}
                step={0.05}
                value={controls[key]}
                defaultValue={0}
                isCustomized={controls[key] !== 0}
                resetHint={resetHint}
                compact={compact}
                onChange={(v) => onUpdateControl({ [key]: v })}
                onReset={() => onResetControl(key)}
              />
            ))}

          <div className={compact ? 'col-span-2' : 'sm:col-span-2'}>
            <ParamSliderCard
              testId="ctrl-reverb"
              label={lang === 'ar' ? 'إرسال الريفيرب (Reverb)' : 'Reverb Send'}
              valueText={`${Math.round(controls.reverbSend * 100)}%`}
              min={0}
              max={1}
              step={0.01}
              value={controls.reverbSend}
              defaultValue={controls.defaults.reverbSend}
              isCustomized={Math.abs(controls.reverbSend - controls.defaults.reverbSend) > 0.005}
              resetHint={resetHint}
              compact={compact}
              onChange={(v) => onUpdateControl({ reverbSend: v })}
              onReset={() => onResetControl('reverbSend')}
            />
          </div>
        </div>
      </div>

      {/* Playable Virtual Keyboard / Drum Pads */}
      <div className="pt-1 border-t border-[var(--inst-border)]">
        <VirtualKeyboard
          instrumentId={instrumentId}
          lang={lang}
          octave={octave}
          onChangeOctave={onChangeOctave}
          externalPressedPitches={externalPressedPitches}
          isDrumTrack={isDrumTrack}
          compact={compact}
          onLiveNoteOn={onLiveNoteOn}
          onLiveNoteOff={onLiveNoteOff}
        />
      </div>
    </div>
  );
};
