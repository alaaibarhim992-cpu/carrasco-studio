import React, { useMemo, useState } from 'react';
import {
  Activity,
  AudioLines,
  CheckCircle2,
  Circle,
  Copy,
  Mic,
  Play,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Square,
  Wand2,
  Waves,
  X,
} from 'lucide-react';
import { RotaryKnob } from './RotaryKnob';
import { audioEngine } from '../core/audioEngine';
import { AIVocalOptions, AIVocalPitchStats } from '../core/ai/types';
import { analyzeVocalPitch, processVocalAssetAi } from '../core/ai/vocalAiProcessor';
import { NOTE_NAMES, ScaleId, SCALES } from '../core/musicTheory';
import { readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';
import { AudioAssetRecord, EffectInstance, Language, Track } from '../core/types';

export type VocalModuleId =
  | 'autotune'
  | 'noise'
  | 'clean'
  | 'deesser'
  | 'enhance'
  | 'doubler'
  | 'harmony'
  | 'adlibs';

interface AIVocalPanelProps {
  track: Track | undefined;
  bpm: number;
  lang: Language;
  audioAssets: Record<string, AudioAssetRecord>;
  isRecording?: boolean;
  micLevel?: number;
  onTriggerRecord?: () => void;
  onSaveProcessedVocal: (params: {
    trackId: string;
    processedAsset: AudioAssetRecord;
    harmonyAsset?: AudioAssetRecord;
    adlibsAsset?: AudioAssetRecord;
    recommendedEffects: EffectInstance[];
  }) => void;
}

interface VocalDryWetFaderProps {
  label: string;
  value: number;
  accent: string;
  onChange: (v: number) => void;
}

const VocalDryWetFader: React.FC<VocalDryWetFaderProps> = ({
  label,
  value,
  accent,
  onChange,
}) => (
  <div className="flex flex-col items-center gap-1.5 flex-1">
    <span className="text-[10px] font-mono text-[var(--studio-text-secondary)] uppercase">{label}</span>
    <div className="relative flex-1 min-h-[110px] w-7 bg-[var(--studio-canvas-bg)] rounded-lg border border-[var(--studio-border)] flex items-end justify-center p-1 overflow-hidden">
      <div
        className="w-2 rounded-full transition-all duration-75 pointer-events-none"
        style={{ height: `${value}%`, backgroundColor: accent }}
      />
      <input
        type="range"
        aria-label={`${label} Level`}
        min={0}
        max={100}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
        className="absolute inset-0 w-full h-full opacity-0 cursor-ns-resize touch-none"
      />
      <div
        className="absolute left-1 right-1 h-2.5 rounded-full bg-[var(--studio-surface)] border-2 pointer-events-none"
        style={{
          bottom: `calc(${value}% - 5px)`,
          borderColor: accent,
        }}
      />
    </div>
    <span className="text-[10px] font-mono text-[var(--studio-teal-text)] tabular-nums">{value}%</span>
  </div>
);

export const AIVocalPanel: React.FC<AIVocalPanelProps> = ({
  track,
  bpm,
  lang,
  audioAssets,
  isRecording = false,
  micLevel = 0,
  onTriggerRecord,
  onSaveProcessedVocal,
}) => {
  const studioTheme = useStudioThemeSignal();
  const palette = useMemo(() => readStudioCanvasPalette(), [studioTheme]);
  const takes = track?.takes ?? [];
  const [selectedTakeId, setSelectedTakeId] = useState<string>(takes[0]?.id ?? '');
  const activeTake = takes.find((tk) => tk.id === selectedTakeId) ?? takes[0];
  const sourceAsset = activeTake ? audioAssets[activeTake.audioAssetId] : undefined;

  const [options, setOptions] = useState<AIVocalOptions>({
    autoTuneEnabled: true,
    autoTuneAmount: 78,
    scaleRoot: 2,
    scaleId: 'natural-minor',
    noiseRemovalEnabled: true,
    noiseThresholdDb: -45,
    vocalCleanEnabled: true,
    deEsserEnabled: true,
    deEssAmount: 65,
    enhanceEnabled: true,
    enhanceAmount: 55,
    doublerEnabled: false,
    doublerWidth: 60,
    harmonyEnabled: false,
    harmonyInterval: 'third',
    adlibsEnabled: false,
    timingCorrectionEnabled: false,
    timingStrength: 55,
  });

  const [dryPct, setDryPct] = useState(29);
  const [wetPct, setWetPct] = useState(72);
  const [openModulePlugin, setOpenModulePlugin] = useState<VocalModuleId | null>(null);
  const [busy, setBusy] = useState(false);
  const [pitchStats, setPitchStats] = useState<AIVocalPitchStats | null>(null);
  const [previewResult, setPreviewResult] = useState<{
    sourceAsset: AudioAssetRecord;
    processedAsset: AudioAssetRecord;
    harmonyAsset?: AudioAssetRecord;
    adlibsAsset?: AudioAssetRecord;
    recommendedEffects: EffectInstance[];
  } | null>(null);
  const [abMode, setAbMode] = useState<'original' | 'processed'>('processed');
  const [statusMsg, setStatusMsg] = useState('');

  const playAssetBuffer = async (asset: AudioAssetRecord) => {
    await audioEngine.playAssetThroughMaster(asset, Math.max(0.2, wetPct / 100));
  };

  const handleAnalyzePitch = () => {
    if (!sourceAsset) return;
    const stats = analyzeVocalPitch(
      sourceAsset.channels,
      sourceAsset.sampleRate,
      options.scaleRoot,
      options.scaleId
    );
    setPitchStats(stats);
    const detected = stats.detected !== false && stats.averageHz > 0;
    setStatusMsg(
      detected
        ? lang === 'ar'
          ? `متوسط النغمة ${stats.averageHz} Hz · دقة السلم ${stats.inScalePct}%`
          : `Pitch Avg ${stats.averageHz} Hz · In-Scale ${stats.inScalePct}%`
        : lang === 'ar'
        ? 'لم يتم رصد طبقة صوتية واضحة (صمت أو إشارة غير نغمية).'
        : 'No pitch detected (silent or unpitched signal).'
    );
  };

  const handleProcess = async () => {
    if (!sourceAsset || !track) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const res = await processVocalAssetAi(sourceAsset, options, bpm);
      setPitchStats(res.pitchStats);
      setPreviewResult({
        sourceAsset,
        processedAsset: res.processedAsset,
        harmonyAsset: res.harmonyAsset,
        adlibsAsset: res.adlibsAsset,
        recommendedEffects: res.recommendedEffects,
      });
      setAbMode('processed');
      setStatusMsg(
        lang === 'ar'
          ? 'تم إنشاء نسخة معالجة مستقلة! قارن بين الأصل والنسخة المحسنة قبل الحفظ.'
          : 'Non-destructive AI vocal version ready! Compare Original vs Processed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = () => {
    if (!previewResult || !track) return;
    onSaveProcessedVocal({
      trackId: track.id,
      processedAsset: previewResult.processedAsset,
      harmonyAsset: previewResult.harmonyAsset,
      adlibsAsset: previewResult.adlibsAsset,
      recommendedEffects: previewResult.recommendedEffects,
    });
    setStatusMsg(
      lang === 'ar'
        ? 'تم حفظ النسخة المعالجة + الهرموني في المسار مع بقاء التسجيل الأصلي سليماً 100%.'
        : 'Saved processed vocal & stems non-destructively! Raw vocal intact.'
    );
  };

  // Overlay dual waveform points from actual audio assets (no fabricated sinewaves when empty)
  const waveBars = useMemo(() => {
    const rawPeaks = previewResult?.sourceAsset.peaks ?? sourceAsset?.peaks ?? [];
    const procPeaks = previewResult?.processedAsset.peaks ?? [];
    return { rawPeaks, procPeaks };
  }, [previewResult, sourceAsset]);

  const moduleCards: Array<{
    id: VocalModuleId;
    title: string;
    titleAr: string;
    subtitle: string;
    enabledKey: keyof AIVocalOptions;
    icon: React.FC<{ className?: string }>;
    toneClass: string;
  }> = [
    {
      id: 'autotune',
      title: 'Auto Tune',
      titleAr: 'Auto Tune',
      subtitle: `${options.autoTuneAmount}% · ${NOTE_NAMES[options.scaleRoot]}`,
      enabledKey: 'autoTuneEnabled',
      icon: Wand2,
      toneClass: 'border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] text-[var(--studio-text-strong)] shadow-[var(--studio-glow)]',
    },
    {
      id: 'noise',
      title: 'Noise Removal',
      titleAr: 'إزالة الضوضاء',
      subtitle: `${options.noiseThresholdDb} dB Gate`,
      enabledKey: 'noiseRemovalEnabled',
      icon: Waves,
      toneClass: 'border-[var(--studio-secondary-border)] bg-[var(--studio-secondary-tint)] text-[var(--studio-text-strong)]',
    },
    {
      id: 'clean',
      title: 'Vocal Cleaner',
      titleAr: 'تنظيف الفوكال',
      subtitle: 'Mud Cut + Air',
      enabledKey: 'vocalCleanEnabled',
      icon: Sparkles,
      toneClass: 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-text-strong)]',
    },
    {
      id: 'deesser',
      title: 'De-Esser',
      titleAr: 'كبح الصافرة',
      subtitle: `${options.deEssAmount}% Sibilance`,
      enabledKey: 'deEsserEnabled',
      icon: AudioLines,
      toneClass: 'border-[var(--studio-secondary-border)] bg-[var(--studio-secondary-tint)] text-[var(--studio-text-strong)]',
    },
    {
      id: 'enhance',
      title: 'Vocal Enhance',
      titleAr: 'تحسين الفوكال',
      subtitle: `${options.enhanceAmount}% Warmth`,
      enabledKey: 'enhanceEnabled',
      icon: Sliders,
      toneClass: 'border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] text-[var(--studio-text-strong)]',
    },
    {
      id: 'doubler',
      title: 'Doubler',
      titleAr: 'مضاعفة الصوت',
      subtitle: `${options.doublerWidth}% Stereo`,
      enabledKey: 'doublerEnabled',
      icon: Copy,
      toneClass: 'border-[var(--studio-secondary-border)] bg-[var(--studio-secondary-tint)] text-[var(--studio-text-strong)]',
    },
    {
      id: 'harmony',
      title: 'Harmony Gen',
      titleAr: 'توليد الهارموني',
      subtitle: options.harmonyInterval,
      enabledKey: 'harmonyEnabled',
      icon: Activity,
      toneClass: 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-text-strong)]',
    },
    {
      id: 'adlibs',
      title: 'Ad-Libs Gen',
      titleAr: 'توليد الإدليبس',
      subtitle: 'Echo Throw',
      enabledKey: 'adlibsEnabled',
      icon: Mic,
      toneClass: 'border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] text-[var(--studio-text-strong)]',
    },
  ];

  const activePluginMeta = openModulePlugin
    ? moduleCards.find((m) => m.id === openModulePlugin)
    : null;

  return (
    <div
      className="rounded-xl border border-[var(--studio-accent-border)] bg-[var(--studio-surface)] studio-hw-card p-3 sm:p-4 space-y-3 relative"
      data-testid="ai-vocal-panel"
    >
      {/* Top Studio Header + Take Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg studio-btn-primary flex items-center justify-center">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-xs sm:text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
              <span>
                {lang === 'ar'
                  ? 'استوديو الفوكال الذكي — معالجة غير تدميرية'
                  : 'CARRASCO AI Vocal Studio'}
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)] border border-[var(--studio-teal-border)]">
                10 DSP MODULES
              </span>
            </h2>
            <p className="text-[10px] text-[var(--studio-text-muted)] flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-[var(--studio-teal-text)] shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'يحافظ على التسجيل الأصلي بالكامل — اضغط على أي وحدة لفتح نافذة الـ Plugin المستقلة.'
                  : 'Non-destructive vocal rack — tap any module card to open its standalone DSP plugin window.'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {takes.length > 0 && (
            <select
              aria-label="Select Vocal Take for AI"
              value={activeTake?.id ?? ''}
              onChange={(e) => setSelectedTakeId(e.target.value)}
              className="h-8 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2.5 text-xs text-[var(--studio-text-strong)]"
            >
              {takes.map((tk) => (
                <option key={tk.id} value={tk.id}>
                  {tk.name} ({tk.durationSec.toFixed(1)}s)
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={handleAnalyzePitch}
            disabled={!sourceAsset}
            className="h-8 px-2.5 rounded-lg bg-[var(--studio-secondary-tint)] hover:opacity-90 disabled:opacity-45 border border-[var(--studio-secondary-border)] text-[11px] font-semibold text-[var(--studio-blue-text)] flex items-center gap-1"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Pitch Audit</span>
          </button>
        </div>
      </div>

      {/* Interactive Vocal Module Cards (Ref #3 style — click toggle or open standalone plugin!) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {moduleCards.map((mod) => {
          const Icon = mod.icon;
          const active = Boolean(options[mod.enabledKey]);
          return (
            <div
              key={mod.id}
              data-testid={`vocal-module-card-${mod.id}`}
              className={`rounded-xl border p-2 flex flex-col justify-between gap-2 transition-all cursor-pointer ${
                active
                  ? mod.toneClass
                  : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)] hover:border-[var(--studio-violet)] text-[var(--studio-text-strong)]'
              }`}
              onClick={() => setOpenModulePlugin(mod.id)}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold truncate text-[var(--studio-text-strong)]">
                  {lang === 'ar' ? mod.titleAr : mod.title}
                </span>
                <button
                  type="button"
                  aria-label={`Toggle ${mod.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOptions((o) => ({ ...o, [mod.enabledKey]: !active }));
                  }}
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 touch-hit-44 ${
                    active
                      ? 'bg-[var(--studio-teal)] border-[var(--studio-text-strong)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-current" />
                </button>
              </div>
              <div className="flex items-center justify-between">
                <Icon className={`w-4 h-4 ${active ? 'text-[var(--studio-violet-light)]' : 'text-[var(--studio-text-muted)]'}`} />
                <span className={`text-[9px] font-mono truncate ${active ? 'text-[var(--studio-text-secondary)]' : 'text-[var(--studio-text-muted)]'}`}>
                  {mod.subtitle}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Ref #3 Dual-Waveform Canvas + Bottom Controls + Right Dry/Wet Tall Faders */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_110px] gap-3">
        <div className="space-y-3">
          {/* Dual Overlaid Waveform & Pitch Contour Display */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-mono text-[var(--studio-text-muted)]">
              <span>
                {activeTake ? activeTake.name : 'No Take Selected — Record or Import WAV/MP3'}
              </span>
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1 text-[var(--studio-text-muted)]">
                  <span className="w-2 h-2 rounded-full bg-[var(--studio-text-muted)] inline-block" /> Raw
                </span>
                <span className="flex items-center gap-1 text-[var(--studio-violet-light)]">
                  <span className="w-2 h-2 rounded-full bg-[var(--studio-violet)] inline-block" /> AI Processed
                </span>
                <span className="text-[var(--studio-teal-text)]">
                  {NOTE_NAMES[options.scaleRoot]} {SCALES.find((s) => s.id === options.scaleId)?.name}
                </span>
              </div>
            </div>

            <div className="h-28 sm:h-32 w-full rounded-lg bg-[var(--studio-canvas-bg)] border border-[var(--studio-border)] px-2 py-1 overflow-hidden relative flex items-center justify-center">
              {waveBars.rawPeaks.length === 0 ? (
                <div className="text-[11px] font-mono text-[var(--studio-text-muted)] text-center">
                  {lang === 'ar'
                    ? 'لا توجد إشارة — اختر أو سجّل تيك فوكال لعرض الموجة الحقيقية.'
                    : 'No signal — Record or select a vocal take to display its real waveform.'}
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${Math.max(1, waveBars.rawPeaks.length)} 60`}
                  preserveAspectRatio="none"
                  className="w-full h-full"
                >
                  <line
                    x1="0"
                    y1="30"
                    x2={waveBars.rawPeaks.length}
                    y2="30"
                    stroke="var(--studio-canvas-grid)"
                    strokeWidth="0.4"
                  />
                  {waveBars.rawPeaks.map((pk, idx) => {
                    const rawH = Math.max(2, pk * 50);
                    const procVal = waveBars.procPeaks[idx];
                    const procH = procVal !== undefined ? Math.max(2, procVal * 52) : 0;
                    return (
                      <g key={idx}>
                        <rect
                          x={idx}
                          y={(60 - rawH) / 2}
                          width={0.55}
                          height={rawH}
                          fill="rgba(100,116,139,0.55)"
                        />
                        {procH > 0 && (
                          <rect
                            x={idx + 0.15}
                            y={(60 - procH) / 2}
                            width={0.45}
                            height={procH}
                            fill={previewResult ? palette.violetLight : palette.violet}
                            opacity={0.9}
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          </div>

          {/* Center Controls Row: Left Voice/Key/AutoTune Sliders + Right Circular Capture & AI Process Buttons */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-center">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <label className="text-[var(--studio-text-secondary)]">
                Key Root
                <select
                  value={options.scaleRoot}
                  onChange={(e) => setOptions((o) => ({ ...o, scaleRoot: Number(e.target.value) }))}
                  className="mt-1 w-full h-8 rounded-lg bg-[var(--studio-violet-tint)] border border-[var(--studio-accent-border)] px-2 text-xs text-[var(--studio-text-strong)] font-semibold"
                >
                  {NOTE_NAMES.map((n, i) => (
                    <option key={n} value={i}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[var(--studio-text-secondary)]">
                Scale / Maqam
                <select
                  value={options.scaleId}
                  onChange={(e) => setOptions((o) => ({ ...o, scaleId: e.target.value as ScaleId }))}
                  className="mt-1 w-full h-8 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
                >
                  {SCALES.filter((s) => s.id !== 'chromatic').map((s) => (
                    <option key={s.id} value={s.id}>
                      {lang === 'ar' ? s.nameAr : s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[var(--studio-text-secondary)]">
                <div className="flex justify-between font-mono">
                  <span>AutoTune</span>
                  <span className="text-[var(--studio-teal-text)]">{options.autoTuneAmount}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={options.autoTuneAmount}
                  onChange={(e) => setOptions((o) => ({ ...o, autoTuneAmount: Number(e.target.value) }))}
                  className="studio-slider mt-1"
                />
              </label>

              <label className="text-[var(--studio-text-secondary)]">
                Harmony
                <select
                  value={options.harmonyInterval}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      harmonyInterval: e.target.value as AIVocalOptions['harmonyInterval'],
                    }))
                  }
                  className="mt-1 w-full h-8 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
                >
                  <option value="third">+3rd (Harmony)</option>
                  <option value="fifth">+5th (Power)</option>
                  <option value="third-and-fifth">+3rd & +5th Choir</option>
                </select>
              </label>
            </div>

            {/* Circular Hero Action Buttons (Capture + Run AI Vocal Chain) */}
            <div className="flex items-center justify-center gap-4">
              {onTriggerRecord && (
                <div className="flex flex-col items-center gap-1">
                  <button
                    type="button"
                    onClick={onTriggerRecord}
                    aria-label={isRecording ? 'Stop Capture' : 'Capture Vocal'}
                    className={`w-14 h-14 rounded-full border-2 flex items-center justify-center transition-all ${
                      isRecording
                        ? 'bg-[var(--studio-rec)] border-[var(--studio-rec-text)] text-[var(--studio-accent-contrast)] shadow-lg animate-pulse'
                        : 'bg-[var(--studio-surface)] hover:bg-[var(--studio-hover)] border-[var(--studio-accent-border)] text-[var(--studio-rec-text)]'
                    }`}
                  >
                    {isRecording ? <Square className="w-5 h-5 fill-current" /> : <Circle className="w-5 h-5 fill-current" />}
                  </button>
                  <span className="text-[9px] font-mono font-bold text-[var(--studio-text-secondary)] uppercase">
                    {isRecording ? 'STOP' : 'CAPTURE'}
                  </span>
                </div>
              )}

              <div className="flex flex-col items-center gap-1">
                <button
                  type="button"
                  onClick={handleProcess}
                  disabled={!sourceAsset || busy}
                  data-testid="ai-vocal-process-btn"
                  className="w-16 h-14 px-3 rounded-2xl studio-btn-primary hover:brightness-110 disabled:opacity-40 font-bold text-[11px] flex flex-col items-center justify-center shadow-lg"
                >
                  <Sparkles className="w-4 h-4 mb-0.5" />
                  <span>{busy ? '...' : 'PROCESS'}</span>
                </button>
                <span className="text-[9px] font-mono font-bold text-[var(--studio-teal-text)] uppercase">
                  {lang === 'ar' ? 'معالجة AI' : 'AI VOCAL'}
                </span>
              </div>
            </div>
          </div>

          {/* Pitch Audit Readout */}
          {pitchStats && (
            <div className="rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] p-2 text-xs font-mono text-[var(--studio-text-secondary)]">
              {pitchStats.detected === false || pitchStats.averageHz <= 0 ? (
                <div className="text-[var(--studio-amber-text)]">
                  {lang === 'ar'
                    ? 'لم يتم رصد طبقة صوتية (No pitch detected)'
                    : 'No pitch detected'}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    Avg Pitch: <strong className="text-[var(--studio-teal-text)]">{pitchStats.averageHz} Hz</strong>
                  </div>
                  <div>
                    Range:{' '}
                    <strong className="text-[var(--studio-text-strong)]">
                      {pitchStats.minHz}–{pitchStats.maxHz} Hz
                    </strong>
                  </div>
                  <div>
                    Stability: <strong className="text-[var(--studio-blue-text)]">{pitchStats.stabilityPct}%</strong>
                  </div>
                  <div>
                    In-Scale: <strong className="text-[var(--studio-violet-light)]">{pitchStats.inScalePct}%</strong>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Before / After A/B Audition + Commit */}
          {previewResult && (
            <div className="rounded-lg border border-[var(--studio-teal-border)] bg-[var(--studio-elevated)] p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setAbMode('original');
                    playAssetBuffer(previewResult.sourceAsset);
                  }}
                  className={`h-8 px-3 rounded-md text-xs font-semibold flex items-center gap-1 ${
                    abMode === 'original'
                      ? 'bg-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  <Play className="w-3 h-3" />
                  <span>Original (Before)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAbMode('processed');
                    playAssetBuffer(previewResult.processedAsset);
                  }}
                  className={`h-8 px-3 rounded-md text-xs font-semibold flex items-center gap-1 ${
                    abMode === 'processed'
                      ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  <Play className="w-3 h-3" />
                  <span>AI Processed (After)</span>
                </button>
                {previewResult.harmonyAsset && (
                  <button
                    type="button"
                    onClick={() => playAssetBuffer(previewResult.harmonyAsset!)}
                    className="h-8 px-2.5 rounded-md bg-[var(--studio-violet-tint)] text-[var(--studio-violet-light)] text-xs font-semibold"
                  >
                    Hear Harmony
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewResult(null)}
                  className="h-8 px-2.5 rounded-md bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] text-xs flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Revert</span>
                </button>
                <button
                  type="button"
                  onClick={handleCommit}
                  className="h-8 px-3.5 rounded-md bg-[var(--studio-teal)] hover:bg-[var(--studio-teal-hover)] text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'اعتماد وإضافة للمسار' : 'Save & Insert Stems'}</span>
                </button>
              </div>
            </div>
          )}

          {statusMsg && (
            <div className="rounded-lg border border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] px-3 py-1.5 text-xs text-[var(--studio-teal-text)]">
              {statusMsg}
            </div>
          )}
        </div>

        {/* RIGHT PANEL: Vertical Dry / Wet Studio Faders (Ref #3 style) */}
        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] studio-copper-rim p-2.5 flex flex-col justify-between">
          <div className="text-[10px] font-mono font-bold text-center text-[var(--studio-text-secondary)] uppercase tracking-wider mb-2">
            MASTER MIX
          </div>
          <div className="flex items-stretch justify-center gap-2.5 flex-1">
            <VocalDryWetFader label="Dry" value={dryPct} accent={palette.blue} onChange={setDryPct} />
            <VocalDryWetFader label="Wet" value={wetPct} accent={palette.teal} onChange={setWetPct} />
          </div>
          <div className="mt-2 pt-2 border-t border-[var(--studio-border)] text-[9px] font-mono text-center text-[var(--studio-text-muted)]">
            IN: {Math.round(micLevel * 100)}%
          </div>
        </div>
      </div>

      {/* Standalone Interactive Plugin Window Modal for Any Selected Vocal Module */}
      {openModulePlugin && activePluginMeta && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3"
          data-testid={`vocal-plugin-modal-${openModulePlugin}`}
          onClick={() => setOpenModulePlugin(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[var(--studio-accent-border)] bg-[var(--studio-surface)] studio-hw-card studio-copper-rim shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-[var(--studio-border)] bg-[var(--studio-well-bg)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    options[activePluginMeta.enabledKey] ? 'bg-[var(--studio-teal)]' : 'bg-[var(--studio-text-muted)]'
                  }`}
                />
                <span className="text-xs sm:text-sm font-bold text-[var(--studio-text-strong)]">
                  {activePluginMeta.title} · Standalone DSP Plugin
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setOptions((o) => ({
                      ...o,
                      [activePluginMeta.enabledKey]: !o[activePluginMeta.enabledKey],
                    }))
                  }
                  className={`h-7 px-2.5 rounded text-[11px] font-bold ${
                    options[activePluginMeta.enabledKey]
                      ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                  }`}
                >
                  {options[activePluginMeta.enabledKey] ? 'ACTIVE' : 'BYPASS'}
                </button>
                <button
                  type="button"
                  onClick={() => setOpenModulePlugin(null)}
                  aria-label="Close vocal plugin"
                  className="w-7 h-7 rounded bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] text-[var(--studio-text-secondary)] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-4">
              {openModulePlugin === 'autotune' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-around">
                    <RotaryKnob
                      label="Retune Speed"
                      value={options.autoTuneAmount}
                      min={0}
                      max={100}
                      unit="%"
                      size="lg"
                      color={palette.violet}
                      onChange={(v) => setOptions((o) => ({ ...o, autoTuneAmount: v }))}
                    />
                    <RotaryKnob
                      label="Timing Snap"
                      value={options.timingStrength}
                      min={0}
                      max={100}
                      unit="%"
                      size="md"
                      color={palette.teal}
                      onChange={(v) =>
                        setOptions((o) => ({ ...o, timingStrength: v, timingCorrectionEnabled: v > 10 }))
                      }
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className="text-[var(--studio-text-secondary)]">
                      Key Root
                      <select
                        value={options.scaleRoot}
                        onChange={(e) => setOptions((o) => ({ ...o, scaleRoot: Number(e.target.value) }))}
                        className="mt-1 w-full h-8 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
                      >
                        {NOTE_NAMES.map((n, i) => (
                          <option key={n} value={i}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-[var(--studio-text-secondary)]">
                      Scale / Maqam
                      <select
                        value={options.scaleId}
                        onChange={(e) => setOptions((o) => ({ ...o, scaleId: e.target.value as ScaleId }))}
                        className="mt-1 w-full h-8 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
                      >
                        {SCALES.filter((s) => s.id !== 'chromatic').map((s) => (
                          <option key={s.id} value={s.id}>
                            {lang === 'ar' ? s.nameAr : s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              )}

              {openModulePlugin === 'noise' && (
                <div className="flex items-center justify-around">
                  <RotaryKnob
                    label="Gate Thresh"
                    value={options.noiseThresholdDb}
                    min={-70}
                    max={-20}
                    unit="dB"
                    size="lg"
                    color={palette.blue}
                    onChange={(v) => setOptions((o) => ({ ...o, noiseThresholdDb: v }))}
                  />
                </div>
              )}

              {openModulePlugin === 'deesser' && (
                <div className="flex items-center justify-around">
                  <RotaryKnob
                    label="Sibilance Cut"
                    value={options.deEssAmount}
                    min={0}
                    max={100}
                    unit="%"
                    size="lg"
                    color={palette.blue}
                    onChange={(v) => setOptions((o) => ({ ...o, deEssAmount: v }))}
                  />
                </div>
              )}

              {(openModulePlugin === 'enhance' || openModulePlugin === 'clean') && (
                <div className="flex items-center justify-around">
                  <RotaryKnob
                    label="Air & Presence"
                    value={options.enhanceAmount}
                    min={0}
                    max={100}
                    unit="%"
                    size="lg"
                    color={palette.teal}
                    onChange={(v) => setOptions((o) => ({ ...o, enhanceAmount: v }))}
                  />
                </div>
              )}

              {(openModulePlugin === 'doubler' ||
                openModulePlugin === 'harmony' ||
                openModulePlugin === 'adlibs') && (
                <div className="flex items-center justify-around">
                  <RotaryKnob
                    label="Stereo Width"
                    value={options.doublerWidth}
                    min={0}
                    max={100}
                    unit="%"
                    size="lg"
                    color={palette.violetLight}
                    onChange={(v) => setOptions((o) => ({ ...o, doublerWidth: v }))}
                  />
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-[var(--studio-border)]">
                <button
                  type="button"
                  disabled={!sourceAsset || busy}
                  onClick={() => {
                    setOpenModulePlugin(null);
                    handleProcess();
                  }}
                  className="h-9 px-4 rounded-lg studio-btn-primary disabled:opacity-45 text-xs font-bold"
                >
                  Apply & Process Vocal
                </button>
                <button
                  type="button"
                  onClick={() => setOpenModulePlugin(null)}
                  className="h-9 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-secondary)]"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
