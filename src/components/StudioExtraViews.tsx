import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  Download,
  Drum,
  Flame,
  Funnel,
  Gauge,
  Gem,
  Mic,
  Orbit,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Timer,
  Waves,
  Wrench,
  ExternalLink,
  GripVertical,
  Plus,
  Power,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { EffectCard } from './EffectCard';
import { invoke } from '@tauri-apps/api/core';
import { AIMasteringPanel } from './AIMixMasterPanels';
import { AIMasterReport } from '../core/types';
import { MeterSnapshot } from '../core/audioEngine';
import { useLiveMeters } from '../core/useAudioTelemetry';
import { normalizeProjectState } from '../core/dsp';
import {
  filterCatalogEffects,
  getEnabledInsertCount,
  isChainAllBypassed,
  moveInsertStep,
  reorderEffectChain,
  shouldShowInsertCpuHint,
  toggleBypassAllEffects,
} from '../core/effectChainLogic';
import { readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';
import {
  createEffectInstance,
  EFFECT_CATALOG,
  MASTER_PRESETS,
} from '../core/presets';
import {
  EffectCatalogEntry,
  EffectInstance,
  Language,
  ProjectState,
  Track,
  TrackType,
} from '../core/types';

export { InstrumentsView } from './instruments/InstrumentsWorkspace';

/* -------------------------------------------------------------------------- */
/* 2. Effects Browser & Chain Hub                                             */
/* -------------------------------------------------------------------------- */

interface EffectsHubViewProps {
  project: ProjectState;
  lang: Language;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateMasterEffects: (effects: EffectInstance[]) => void;
  onCreateTrackWithEffect?: (
    type: TrackType,
    fx: EffectInstance
  ) => { id: string; name: string } | void;
  onNotifyWithUndo?: (message: string) => void;
  onOpenPlugin: (target: 'track' | 'master', trackId: string | null, fxId: string) => void;
}

const IS_WINDOWS_APP =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && navigator.userAgent.includes('Windows');

/** Stage 1 of VST3 support: show what is installed on this PC. */
const InstalledVst3List: React.FC<{ isArabic: boolean; query: string }> = ({ isArabic, query }) => {
  const [paths, setPaths] = useState<string[] | null>(null);
  const [error, setError] = useState('');

  const scan = () => {
    setPaths(null);
    setError('');
    invoke<string[]>('list_vst3_plugins')
      .then(setPaths)
      .catch((e) => {
        setPaths([]);
        setError(String(e));
      });
  };
  useEffect(scan, []);

  const plugins = (paths ?? [])
    .map((path) => ({ path, name: (path.split(/[\\/]/).pop() ?? path).replace(/\.vst3$/i, '') }))
    .filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  let message = isArabic
    ? 'المرحلة الأولى: عرض فقط. تشغيلها على التراكات في المرحلة الجاية.'
    : 'Stage 1: listing only. Running them on tracks comes next.';
  if (paths === null) message = isArabic ? 'جاري البحث...' : 'Scanning...';
  else if (error) message = error;
  else if (paths.length === 0) {
    message = isArabic
      ? 'مفيش فلاتر VST3 متثبتة. ثبّت فلتر ودوس تحديث.'
      : 'No VST3 plugins found. Install one, then press Rescan.';
  }

  return (
    <section data-testid="vst3-installed" className="flex flex-col gap-2 p-3 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-[var(--studio-text-strong)]">
          {isArabic ? 'فلاتر VST3 على الجهاز' : 'VST3 plugins on this computer'}
          {paths && ` (${paths.length})`}
        </h3>
        <button
          type="button"
          onClick={scan}
          className="min-h-[32px] px-3 rounded-lg border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] focus:outline-none focus:border-[var(--studio-teal)]"
        >
          {isArabic ? 'تحديث' : 'Rescan'}
        </button>
      </div>
      <p className="text-[11px] text-[var(--studio-text-muted)]">{message}</p>
      {plugins.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2 max-h-52 overflow-y-auto">
          {plugins.map((p) => (
            <li key={p.path} title={p.path} className="truncate px-2 py-1.5 rounded border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)]">
              {p.name}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

const FILTER_FX = ['auto-filter', 'resonant-filter', 'wahwah', 'biquad-filter', 'multi-filter', 'formant-filter', 'lp-hp'];

const LOFI_FX = ['bitcrusher', 'decimator', 'degrade', 'dither', 'hx-bitcrusher', 'vinyl'];

const MOD_FX = ['auto-pan', 'freq-mod', 'freq-shifter', 'hx-dimension', 'leslie', 'ring-mod', 'tz-flanger', 'tremolo'];

const SPACE_FX = ['ambience', 'dub-delay'];

const UTIL_FX = ['dc-offset', 'simple-amp', 'splitter', 'utility'];

const PITCH_FX = ['detune', 'harmonizer', 'repsycho', 'shepard', 'sub-bass', 'pitch-tracker'];

const AURA_FX = ['aura-dc', 'aura-amp', 'aura-splitter', 'aura-utility'];

const RHYTHM_FX = ['beat-repeat', 'trance-gate', 'volume-shaper'];

const FX_FOLDERS = [
  { id: 'rhythm', label: 'Rhythm', labelAr: 'الإيقاع', icon: Drum, color: '#f97316' },
  { id: 'aura', label: 'Utility Aura', labelAr: 'أدوات أورا', icon: Gem, color: '#22d3ee' },
  { id: 'pitchlab', label: 'Pitch Lab', labelAr: 'معمل الطبقة', icon: AudioWaveform, color: '#a855f7' },
  { id: 'utility', label: 'Utility', labelAr: 'أدوات مساعدة', icon: Wrench, color: '#94a3b8' },
  { id: 'spacepro', label: 'Space Pro', labelAr: 'المساحة برو', icon: Orbit, color: '#6366f1' },
  { id: 'modpro', label: 'Modulation Pro', labelAr: 'التعديل برو', icon: Waves, color: '#14b8a6' },
  { id: 'lofi', label: 'Lo-Fi', labelAr: 'لو-فاي', icon: Radio, color: '#d97706' },
  { id: 'filters', label: 'Filters', labelAr: 'الفلاتر', icon: Funnel, color: '#3b82f6' },
  { id: 'eq', label: 'EQ', labelAr: 'معادل الترددات', icon: SlidersHorizontal, color: '#22c55e' },
  { id: 'dynamics', label: 'Dynamics', labelAr: 'الديناميكس', icon: Gauge, color: '#eab308' },
  { id: 'time', label: 'Time/Space', labelAr: 'الزمن والمساحة', icon: Timer, color: '#0ea5e9' },
  { id: 'modulation', label: 'Modulation', labelAr: 'التعديل', icon: RefreshCw, color: '#ec4899' },
  { id: 'vocal', label: 'Vocal', labelAr: 'الفوكال', icon: Mic, color: '#f43f5e' },
  { id: 'distortion', label: 'Distortion', labelAr: 'التشبع والتشويه', icon: Flame, color: '#ef4444' },
];

const folderOf = (spec: EffectCatalogEntry) => (RHYTHM_FX.includes(spec.type) ? 'rhythm' : AURA_FX.includes(spec.type) ? 'aura' : PITCH_FX.includes(spec.type) ? 'pitchlab' : UTIL_FX.includes(spec.type) ? 'utility' : SPACE_FX.includes(spec.type) ? 'spacepro' : MOD_FX.includes(spec.type) ? 'modpro' : LOFI_FX.includes(spec.type) ? 'lofi' : FILTER_FX.includes(spec.type) ? 'filters' : spec.category);

export const EffectsHubView: React.FC<EffectsHubViewProps> = React.memo(({
  project: rawProject,
  lang,
  onSelectTrack,
  onUpdateTrack,
  onUpdateMasterEffects,
  onCreateTrackWithEffect,
  onNotifyWithUndo,
  onOpenPlugin,
}) => {
  const project = normalizeProjectState(rawProject);
  const [target, setTarget] = useState<'track' | 'master' | 'unset'>(() =>
    project.tracks.length === 0 ? 'unset' : 'track'
  );
  const [pendingSpec, setPendingSpec] = useState<EffectCatalogEntry | null>(null);
  const [fxSearch, setFxSearch] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [rememberedBypassByTarget, setRememberedBypassByTarget] = useState<
    Record<string, string[]>
  >({});
  const lastScrollAtRef = useRef<number>(0);

  const selectedTrack =
    project.tracks.find((t) => t.id === project.selectedTrackId) ?? project.tracks[0];
  const effectiveTarget: 'track' | 'master' | 'unset' =
    target === 'master'
      ? 'master'
      : selectedTrack
      ? 'track'
      : 'unset';
  const activeChain =
    effectiveTarget === 'master'
      ? project.masterEffects
      : effectiveTarget === 'track' && selectedTrack
      ? selectedTrack.effects
      : [];
  const targetStorageKey =
    effectiveTarget === 'master' ? 'master' : `track:${selectedTrack?.id ?? 'none'}`;
  const allBypassed = isChainAllBypassed(activeChain);
  const enabledCount = getEnabledInsertCount(activeChain);
  const showCpuHint = shouldShowInsertCpuHint(activeChain);

  const getLocalizedFxName = (fx: EffectInstance) => {
    const spec = EFFECT_CATALOG.find((c) => c.type === fx.type);
    return lang === 'ar' ? spec?.nameAr ?? fx.name : spec?.name ?? fx.name;
  };

  const targetChannelLabel =
    effectiveTarget === 'master'
      ? lang === 'ar'
        ? 'الماستر'
        : 'Master Bus'
      : effectiveTarget === 'track' && selectedTrack
      ? selectedTrack.name
      : lang === 'ar'
      ? 'اختر القناة'
      : 'Choose channel';

  const commitChain = (next: EffectInstance[]) => {
    if (effectiveTarget === 'master') {
      onUpdateMasterEffects(next);
    } else if (effectiveTarget === 'track' && selectedTrack) {
      onUpdateTrack(selectedTrack.id, { effects: next });
    }
  };

  const insertAndOpenEffect = (spec: EffectCatalogEntry, chosenTarget: 'track' | 'master') => {
    const inst = createEffectInstance(spec.type);
    const label = lang === 'ar' ? spec.nameAr : spec.name;
    if (chosenTarget === 'master') {
      onUpdateMasterEffects([...project.masterEffects, inst]);
      setTarget('master');
      onNotifyWithUndo?.(
        lang === 'ar'
          ? `تمت إضافة "${label}" إلى الماستر`
          : `Inserted "${label}" on Master Bus`
      );
      onOpenPlugin('master', null, inst.id);
      return;
    }
    if (selectedTrack) {
      onUpdateTrack(selectedTrack.id, { effects: [...selectedTrack.effects, inst] });
      setTarget('track');
      onNotifyWithUndo?.(
        lang === 'ar'
          ? `تمت إضافة "${label}" إلى ${selectedTrack.name}`
          : `Inserted "${label}" on ${selectedTrack.name}`
      );
      onOpenPlugin('track', selectedTrack.id, inst.id);
    }
  };

  const handleCardSelect = (spec: EffectCatalogEntry) => {
    if (effectiveTarget === 'unset') {
      setPendingSpec(spec);
      return;
    }
    insertAndOpenEffect(spec, effectiveTarget);
  };

  const handleToggleBypassAll = () => {
    const remembered = new Set<string>(rememberedBypassByTarget[targetStorageKey] ?? []);
    const { nextEffects, nextRememberedIds } = toggleBypassAllEffects(activeChain, remembered);
    setRememberedBypassByTarget((prev) => ({
      ...prev,
      [targetStorageKey]: Array.from(nextRememberedIds),
    }));
    commitChain(nextEffects);
  };

  const searching = fxSearch.trim() !== '';
  const catalogItems = filterCatalogEffects(EFFECT_CATALOG, fxSearch, 'all').filter(
    (spec) => searching || folderOf(spec) === folder
  );

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      onScroll={() => {
        lastScrollAtRef.current = Date.now();
      }}
      className="flex-1 h-full min-h-0 overflow-y-auto studio-scroll bg-[var(--studio-bg)] p-3 md:p-4 space-y-4"
      data-testid="effects-hub-view"
    >
      {/* Header + Target Selector */}
      <div className="rounded-xl studio-glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--studio-teal-text)] shrink-0" />
            <span>{lang === 'ar' ? 'مكتبة ومعالجات المؤثرات الصوتية' : `Studio Effects Rack (${EFFECT_CATALOG.length} DSP Plugins)`}</span>
          </h2>
          <p className="text-xs text-[var(--studio-text-muted)] mt-0.5">
            {lang === 'ar'
              ? 'أضف أي معالج صوتي حقيقي إلى أي مسار أو الماستر، وأعد ترتيبه أو افتح نافذته الكاملة.'
              : 'Insert any real-time DSP processor onto a track or Master bus, reorder live, and open its full plugin interface.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span
            data-testid="effects-hub-target-label"
            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-[var(--studio-teal-text)]"
          >
            {lang === 'ar' ? `الإضافة إلى: ${targetChannelLabel}` : `Adding to: ${targetChannelLabel}`}
          </span>
          <button
            type="button"
            disabled={project.tracks.length === 0}
            onClick={() => setTarget('track')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold disabled:opacity-40 ${
              effectiveTarget === 'track'
                ? 'studio-btn-primary'
                : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
            }`}
          >
            {lang === 'ar' ? 'مسار' : 'Track Insert'}
          </button>
          {effectiveTarget === 'track' && selectedTrack && (
            <select
              aria-label={lang === 'ar' ? 'المسار المستهدف للمؤثرات' : 'Target Track for Effects'}
              value={selectedTrack.id}
              onChange={(e) => onSelectTrack(e.target.value)}
              className="min-h-[36px] rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
            >
              {project.tracks.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            data-testid="effects-hub-target-master"
            onClick={() => setTarget('master')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold ${
              effectiveTarget === 'master'
                ? 'bg-[var(--studio-secondary)] text-[var(--studio-accent-contrast)]'
                : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
            }`}
          >
            {lang === 'ar' ? 'الماستر' : 'Master Bus'}
          </button>
        </div>
      </div>

      {/* Active Chain Strip */}
      <div className="rounded-xl studio-glass-card p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-[var(--studio-text-secondary)] uppercase tracking-wider">
            {lang === 'ar' ? 'السلسلة النشطة' : 'Active Chain'} ({targetChannelLabel}) — {enabledCount}/{activeChain.length}{' '}
            {lang === 'ar' ? 'مفعل' : 'Active'}
          </div>
          {activeChain.length > 0 && (
            <button
              type="button"
              data-testid="effects-hub-bypass-all"
              onClick={handleToggleBypassAll}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                allBypassed
                  ? 'bg-[var(--studio-rec-bg)] border-[var(--studio-rec)] text-[var(--studio-rec-text)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              {allBypassed
                ? lang === 'ar'
                  ? 'إلغاء تعطيل الكل'
                  : 'Restore All'
                : lang === 'ar'
                ? 'تعطيل الكل'
                : 'Bypass All'}
            </button>
          )}
        </div>

        {showCpuHint && (
          <div
            role="status"
            data-testid="effects-hub-cpu-hint"
            className="rounded-lg border border-[var(--studio-secondary-border)] bg-[var(--studio-secondary-bg)] px-3 py-2 text-[11px] text-[var(--studio-text-secondary)] flex items-center gap-2"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-[var(--studio-meter-warn)] shrink-0" />
            <span>
              {lang === 'ar'
                ? `تنبيه خفيف للأداء: السلسلة تحتوي على ${activeChain.length} مؤثرات؛ قد يزداد استهلاك المعالج.`
                : `Performance hint: ${activeChain.length} inserts in chain. Real-time CPU load may increase on mobile devices.`}
            </span>
          </div>
        )}

        {activeChain.length === 0 ? (
          <div className="text-xs text-[var(--studio-text-muted)] py-3">
            {effectiveTarget === 'unset'
              ? lang === 'ar'
                ? 'اختر الماستر أو أنشئ مساراً عند الضغط على أي بطاقة مؤثر أدناه.'
                : 'Tap any effect card below to choose Master Bus or create a track and insert immediately.'
              : lang === 'ar'
              ? 'لا توجد مؤثرات مضافة بعد. اضغط على أي مؤثر بالأسفل لإضافته وفتحه.'
              : 'No effects inserted yet. Tap any plugin card below to insert & open.'}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {activeChain.map((fx, idx) => {
              const localizedName = getLocalizedFxName(fx);
              return (
                <div
                  key={fx.id}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                  }}
                  onDrop={() => {
                    if (dragIdx !== null && dragIdx !== idx) {
                      commitChain(reorderEffectChain(activeChain, dragIdx, idx));
                    }
                    setDragIdx(null);
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  className={`rounded-lg border px-2 py-1.5 flex items-center gap-1.5 transition-colors ${
                    fx.enabled
                      ? 'border-[var(--studio-teal-border)] bg-[var(--studio-elevated)]'
                      : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)] opacity-60'
                  } ${dragIdx === idx ? 'ring-1 ring-[var(--studio-teal)]' : ''}`}
                >
                  <span className="cursor-grab text-[var(--studio-text-muted)]" aria-hidden="true">
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      commitChain(
                        activeChain.map((it) => (it.id === fx.id ? { ...it, enabled: !it.enabled } : it))
                      )
                    }
                    aria-label={lang === 'ar' ? `تشغيل/تعطيل ${localizedName}` : `Power ${localizedName}`}
                    className={`w-7 h-7 rounded flex items-center justify-center ${
                      fx.enabled
                        ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                        : 'bg-[var(--studio-hover)] text-[var(--studio-text-muted)]'
                    }`}
                  >
                    <Power className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPlugin(
                        effectiveTarget === 'master' ? 'master' : 'track',
                        effectiveTarget === 'master' ? null : selectedTrack?.id ?? null,
                        fx.id
                      )
                    }
                    className="text-xs font-semibold text-[var(--studio-text-strong)] hover:text-[var(--studio-teal-text)] flex items-center gap-1 whitespace-normal break-words text-start"
                  >
                    <span>{localizedName}</span>
                    <ExternalLink className="w-3 h-3 text-[var(--studio-teal-text)] shrink-0" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => commitChain(moveInsertStep(activeChain, idx, -1))}
                    aria-label={lang === 'ar' ? `تحريك ${localizedName} للأعلى` : `Move ${localizedName} up`}
                    className="w-7 h-7 rounded bg-[var(--studio-well-bg)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] disabled:opacity-30 flex items-center justify-center"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === activeChain.length - 1}
                    onClick={() => commitChain(moveInsertStep(activeChain, idx, 1))}
                    aria-label={lang === 'ar' ? `تحريك ${localizedName} للأسفل` : `Move ${localizedName} down`}
                    className="w-7 h-7 rounded bg-[var(--studio-well-bg)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] disabled:opacity-30 flex items-center justify-center"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitChain(activeChain.filter((it) => it.id !== fx.id));
                      onNotifyWithUndo?.(
                        lang === 'ar'
                          ? `تمت إزالة "${localizedName}" من ${targetChannelLabel}`
                          : `Removed "${localizedName}" from ${targetChannelLabel}`
                      );
                    }}
                    aria-label={lang === 'ar' ? `حذف ${localizedName}` : `Remove ${localizedName}`}
                    className="w-7 h-7 rounded bg-[var(--studio-well-bg)] text-[var(--studio-text-muted)] hover:text-[var(--studio-rec-text)] flex items-center justify-center"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Folder path & search */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          {folder && !searching && (
            <button
              type="button"
              data-testid="effects-folder-back"
              onClick={() => setFolder(null)}
              className="min-h-[36px] px-3 rounded-lg text-xs font-semibold bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-strong)]"
            >
              {lang === 'ar' ? '→ رجوع' : '← Back'}
            </button>
          )}
          <span className="text-sm font-bold text-[var(--studio-text-strong)]">
            {searching
              ? lang === 'ar' ? 'نتائج البحث' : 'Search results'
              : FX_FOLDERS.find((f) => f.id === folder)?.[lang === 'ar' ? 'labelAr' : 'label'] ??
                (lang === 'ar' ? 'مجلدات المؤثرات' : 'Effect folders')}
          </span>
        </div>

        <input
          type="search"
          aria-label={lang === 'ar' ? 'ابحث عن تأثير' : 'Search effects'}
          data-testid="effects-hub-search"
          value={fxSearch}
          onChange={(e) => setFxSearch(e.target.value)}
          placeholder={lang === 'ar' ? 'ابحث عن تأثير...' : 'Search plugins...'}
          className="min-h-[36px] w-full sm:w-56 px-3 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] placeholder:text-[var(--studio-text-muted)] focus:outline-none focus:border-[var(--studio-teal)]"
        />
      </div>

      {IS_WINDOWS_APP && <InstalledVst3List isArabic={lang === 'ar'} query={fxSearch} />}

      {!folder && !searching && (
        <div data-testid="effects-folders" className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
          {FX_FOLDERS.map((f) => {
            const Icon = f.icon;
            const count = EFFECT_CATALOG.filter((spec) => folderOf(spec) === f.id).length;
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`effects-folder-${f.id}`}
                onClick={() => setFolder(f.id)}
                className="min-h-[112px] p-3 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-transform active:scale-95"
                style={{
                  borderColor: `${f.color}66`,
                  background: `linear-gradient(160deg, ${f.color}33 0%, ${f.color}0d 55%, transparent 100%), var(--studio-surface)`,
                  boxShadow: `0 0 12px ${f.color}33, inset 0 1px 0 rgba(255,255,255,0.10)`,
                }}
              >
                <span
                  aria-hidden="true"
                  className="w-11 h-11 rounded-xl flex items-center justify-center text-white"
                  style={{
                    background: `linear-gradient(145deg, ${f.color}, ${f.color}99)`,
                    boxShadow: `0 0 14px ${f.color}80, inset 0 1px 0 rgba(255,255,255,0.35)`,
                  }}
                >
                  <Icon className="w-6 h-6" />
                </span>
                <span className="text-sm font-bold leading-tight text-center text-[var(--studio-text-strong)]">
                  {lang === 'ar' ? f.labelAr : f.label}
                </span>
                <span
                  className="px-2 rounded-full text-[11px] font-semibold text-[var(--studio-text-strong)]"
                  style={{ backgroundColor: `${f.color}33` }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Plugin Cards Grid (responsive 150px+ DSP visual cards) */}
      <div
        data-testid="effects-hub-grid"
        className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5"
      >
        {catalogItems.map((item) => (
          <EffectCard
            key={item.type}
            spec={item}
            lang={lang}
            size="full"
            isScrollingRef={lastScrollAtRef}
            onSelect={handleCardSelect}
          />
        ))}
        {searching && catalogItems.length === 0 && (
          <div className="col-span-full text-center text-xs text-[var(--studio-text-muted)] py-8">
            {lang === 'ar'
              ? `لم يتم العثور على مؤثرات مطابقة لـ "${fxSearch}".`
              : `No plugins matched "${fxSearch}".`}
          </div>
        )}
      </div>

      {/* Target Channel Chooser Prompt (only shown if project has 0 tracks and Master was not explicitly selected) */}
      {pendingSpec && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="effects-target-chooser"
          onClick={() => setPendingSpec(null)}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl studio-glass-panel border border-[var(--studio-border)] p-4 space-y-3 shadow-2xl"
          >
            <div className="text-sm font-bold text-[var(--studio-text-strong)]">
              {lang === 'ar'
                ? `إضافة "${pendingSpec.nameAr}" إلى أي قناة؟`
                : `Insert "${pendingSpec.name}" onto which channel?`}
            </div>
            <p className="text-xs text-[var(--studio-text-muted)]">
              {lang === 'ar'
                ? 'لا توجد مسارات في المشروع حالياً. اختر الماستر أو أنشئ مساراً جديداً:'
                : 'No tracks exist yet. Choose Master Bus or create a new track to insert this effect:'}
            </p>
            <div className="flex flex-col gap-2">
              {onCreateTrackWithEffect && (
                <>
                  <button
                    type="button"
                    data-testid="effects-chooser-audio"
                    onClick={() => {
                      const spec = pendingSpec;
                      setPendingSpec(null);
                      const inst = createEffectInstance(spec.type);
                      const created = onCreateTrackWithEffect('audio', inst);
                      setTarget('track');
                      const label = lang === 'ar' ? spec.nameAr : spec.name;
                      const trackName = created ? created.name : 'Audio';
                      onNotifyWithUndo?.(
                        lang === 'ar'
                          ? `تم إنشاء ${trackName} وإضافة "${label}"`
                          : `Created ${trackName} with "${label}"`
                      );
                      if (created) {
                        onOpenPlugin('track', created.id, inst.id);
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-xl studio-btn-primary text-xs font-bold"
                  >
                    {lang === 'ar' ? 'إنشاء مسار صوتي (Audio) وإضافة المؤثر' : 'Create Audio Track & Insert'}
                  </button>
                  <button
                    type="button"
                    data-testid="effects-chooser-midi"
                    onClick={() => {
                      const spec = pendingSpec;
                      setPendingSpec(null);
                      const inst = createEffectInstance(spec.type);
                      const created = onCreateTrackWithEffect('midi', inst);
                      setTarget('track');
                      const label = lang === 'ar' ? spec.nameAr : spec.name;
                      const trackName = created ? created.name : 'MIDI';
                      onNotifyWithUndo?.(
                        lang === 'ar'
                          ? `تم إنشاء ${trackName} وإضافة "${label}"`
                          : `Created ${trackName} with "${label}"`
                      );
                      if (created) {
                        onOpenPlugin('track', created.id, inst.id);
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-xl bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-xs font-bold text-[var(--studio-text-strong)]"
                  >
                    {lang === 'ar' ? 'إنشاء مسار MIDI وإضافة المؤثر' : 'Create MIDI Track & Insert'}
                  </button>
                </>
              )}
              <button
                type="button"
                data-testid="effects-chooser-master"
                onClick={() => {
                  const spec = pendingSpec;
                  setPendingSpec(null);
                  insertAndOpenEffect(spec, 'master');
                }}
                className="min-h-[44px] px-3 rounded-xl bg-[var(--studio-secondary)] text-[var(--studio-accent-contrast)] text-xs font-bold"
              >
                {lang === 'ar' ? 'إضافة إلى الماستر (Master Bus)' : 'Insert on Master Bus'}
              </button>
              <button
                type="button"
                onClick={() => setPendingSpec(null)}
                className="min-h-[40px] px-3 rounded-xl border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-secondary)]"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/* 3. Dedicated Mastering Suite View                                          */
/* -------------------------------------------------------------------------- */

interface MasteringViewProps {
  project: ProjectState;
  meters?: MeterSnapshot;
  isPlaying?: boolean;
  lang: Language;
  onUpdateMasterVolume: (vol: number) => void;
  onUpdateMasterEffects: (effects: EffectInstance[]) => void;
  onOpenPlugin: (target: 'track' | 'master', trackId: string | null, fxId: string) => void;
  onOpenExport: () => void;
  onApplyAiMasterReport?: (report: AIMasterReport) => void;
}

export const MasteringView: React.FC<MasteringViewProps> = React.memo(({
  project,
  meters: metersProp,
  isPlaying = false,
  lang,
  onUpdateMasterVolume,
  onUpdateMasterEffects,
  onOpenPlugin,
  onOpenExport,
  onApplyAiMasterReport,
}) => {
  const liveMeters = useLiveMeters('master', isPlaying, false, 240, metersProp === undefined);
  const meters = metersProp ?? liveMeters;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gradCacheRef = useRef<{ h: number; theme: string; grad: CanvasGradient } | null>(null);
  const theme = useStudioThemeSignal();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = readStudioCanvasPalette();
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = palette.canvasBg;
    ctx.fillRect(0, 0, w, h);

    if (!gradCacheRef.current || gradCacheRef.current.h !== h || gradCacheRef.current.theme !== theme) {
      const g = ctx.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, palette.violet);
      g.addColorStop(0.58, palette.blue);
      g.addColorStop(1, palette.teal);
      gradCacheRef.current = { h, theme, grad: g };
    }
    ctx.fillStyle = gradCacheRef.current.grad;

    const bins = meters.spectrum;
    const count = Math.min(64, bins.length);
    const barW = w / count;
    for (let i = 0; i < count; i++) {
      const val = bins[i] / 255;
      const barH = Math.max(2, val * (h - 10));
      ctx.fillRect(i * barW + 1, h - barH, Math.max(1, barW - 2), barH);
    }
  }, [meters, theme]);

  const headroomDb = Math.max(0, -(20 * Math.log10(Math.max(0.001, Math.max(meters.peakL, meters.peakR)))));

  return (
    <div
      className="flex-1 h-full min-h-0 overflow-y-auto studio-scroll bg-[var(--studio-bg)] p-3 md:p-4 space-y-4"
      data-testid="mastering-view"
    >
      {/* Header + Export Launch */}
      <div className="rounded-xl studio-glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--studio-blue-text)]" />
            <span>{lang === 'ar' ? 'استوديو الماسترينغ الاحترافي' : 'Mastering Suite & Loudness Control'}</span>
          </h2>
          <p className="text-xs text-[var(--studio-text-muted)] mt-0.5">
            Real-time master FFT spectrum, LUFS/True-Peak monitoring, multi-stage mastering chain & export.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenExport}
          className="h-9 px-4 rounded-lg bg-[var(--studio-secondary)] hover:bg-[var(--studio-secondary-hover)] text-xs font-bold text-[var(--studio-accent-contrast)] flex items-center gap-1.5"
        >
          <Download className="w-4 h-4" />
          <span>Export Master WAV / MP3</span>
        </button>
      </div>

      {/* Master Spectrum & Loudness Meters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-2 rounded-xl studio-glass-card p-3 sm:p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-mono text-[var(--studio-text-muted)]">
            <span>REAL-TIME MASTER SPECTRUM</span>
            <span className={meters.clipping ? 'text-[var(--studio-rec-text)] font-bold' : 'text-[var(--studio-teal-text)]'}>
              {meters.clipping ? 'CLIP WARNING' : `HEADROOM +${headroomDb.toFixed(1)} dB`}
            </span>
          </div>
          <canvas
            ref={canvasRef}
            width={640}
            height={140}
            className="w-full h-24 sm:h-28 lg:h-36 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)]"
          />
        </div>

        <div className="rounded-xl studio-glass-card p-4 flex flex-col justify-between space-y-3">
          <div className="grid grid-cols-2 gap-2 font-mono">
            <div className="rounded-lg bg-[var(--studio-well-bg)] p-2.5 border border-[var(--studio-border)]">
              <div className="text-[10px] text-[var(--studio-text-muted)]">INTEGRATED</div>
              <div className="text-base font-bold text-[var(--studio-teal-text)] tabular-nums">
                {meters.lufs <= -59.5 ? 'No signal' : `${meters.lufs.toFixed(1)} LUFS`}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-well-bg)] p-2.5 border border-[var(--studio-border)]">
              <div className="text-[10px] text-[var(--studio-text-muted)]">RMS LEVEL</div>
              <div className="text-base font-bold text-[var(--studio-blue-text)] tabular-nums">
                {meters.rmsDb <= -59.5 ? 'No signal' : `${meters.rmsDb.toFixed(1)} dB`}
              </div>
            </div>
          </div>

          <label className="block text-xs text-[var(--studio-text-secondary)]">
            <div className="flex justify-between font-mono mb-1 tabular-nums">
              <span>Master Output Gain</span>
              <span className="text-[var(--studio-teal-text)]">{Math.round(project.masterVolume * 100)}%</span>
            </div>
            <input
              type="range"
              aria-label="Master Output Gain"
              min={0}
              max={1.2}
              step={0.01}
              value={project.masterVolume}
              onChange={(e) => onUpdateMasterVolume(Number(e.target.value))}
              className="studio-slider w-full"
            />
          </label>
        </div>
      </div>

      {/* AI Mastering Engineer & A/B Comparison */}
      {onApplyAiMasterReport && (
        <AIMasteringPanel
          project={project}
          lang={lang}
          onApplyMasterReport={onApplyAiMasterReport}
        />
      )}

      {/* 1-Click Mastering Presets */}
      <div className="rounded-xl studio-glass-card p-4 space-y-2.5">
        <div className="text-xs font-bold text-[var(--studio-text-secondary)] uppercase tracking-wider">
          Mastering Chain Presets
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {MASTER_PRESETS.map((mp) => (
            <button
              key={mp.id}
              type="button"
              onClick={() =>
                onUpdateMasterEffects(
                  mp.effects.map((fx) => ({
                    ...fx,
                    id: `mfx-${fx.type}-${Math.random().toString(36).slice(2, 6)}`,
                    params: { ...fx.params },
                  }))
                )
              }
              className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[var(--studio-secondary)] p-3 text-left transition-colors"
            >
              <div className="text-xs font-bold text-[var(--studio-text-strong)]">{mp.name}</div>
              <div className="text-[11px] text-[var(--studio-text-muted)] mt-0.5">{mp.genre} · {mp.effects.length} Processors</div>
            </button>
          ))}
        </div>
      </div>

      {/* Master Insert Chain with Plugin Window Launch */}
      <div className="rounded-xl studio-glass-card p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="text-xs font-bold text-[var(--studio-text-secondary)] uppercase tracking-wider">
            Active Master Processing Chain ({project.masterEffects.length})
          </div>
          <button
            type="button"
            onClick={() => {
              const lim = createEffectInstance('limiter');
              onUpdateMasterEffects([...project.masterEffects, lim]);
              onOpenPlugin('master', null, lim.id);
            }}
            className="h-8 px-3 rounded-lg studio-btn-primary text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Master Limiter</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {project.masterEffects.map((fx) => {
            const gr = meters.fxGainReduction[fx.id] ?? 0;
            return (
              <div
                key={fx.id}
                className={`rounded-xl border p-3 flex flex-col justify-between gap-2 ${
                  fx.enabled
                    ? 'border-[var(--studio-secondary-border)] bg-[var(--studio-elevated)]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)] opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMasterEffects(
                        project.masterEffects.map((item) =>
                          item.id === fx.id ? { ...item, enabled: !item.enabled } : item
                        )
                      )
                    }
                    className={`w-7 h-7 rounded-md flex items-center justify-center ${
                      fx.enabled
                        ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                        : 'bg-[var(--studio-hover)] text-[var(--studio-text-muted)]'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-xs font-bold text-[var(--studio-text-strong)] truncate flex-1">{fx.name}</span>
                </div>
                {gr > 0 && (
                  <div className="text-[11px] font-mono text-[var(--studio-rec-text)]">GR -{gr.toFixed(1)} dB</div>
                )}
                <button
                  type="button"
                  onClick={() => onOpenPlugin('master', null, fx.id)}
                  className="h-8 w-full rounded-lg bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-teal-text)] flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Plugin UI</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
