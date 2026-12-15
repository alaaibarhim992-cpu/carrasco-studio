import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  Copy,
  Flame,
  FolderOpen,
  Info,
  Keyboard,
  Languages,
  Loader2,
  Maximize,
  Moon,
  Palette,
  RefreshCw,
  Sliders,
  Smartphone,
  Sun,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  clearAiQuotaError,
  fetchServerAiHealth,
  getAiClientSnapshot,
  subscribeAiClientState,
  testAiConnection,
  updateAiSettings,
} from '../core/ai/aiClient';
import { AILanguagePreference, AIMode } from '../core/ai/types';
import { audioEngine } from '../core/audioEngine';
import type { AudioDiagnosticsSnapshot } from '../core/audioDiagnostics';
import { formatAudioHealthReport } from '../core/audioInputLogic';
import { refreshStorageDiagnostics } from '../core/storage';
import { DetectTempoOnImportMode } from '../core/tempoSettings';
import { STUDIO_THEME_OPTIONS, StudioTheme } from '../core/theme';
import { Language, ProjectState, QuantizeGrid } from '../core/types';

interface SettingsViewProps {
  project: ProjectState;
  lang: Language;
  theme: StudioTheme;
  allowPortrait: boolean;
  landscapeLockError?: string;
  qwertyOctave: number;
  onSelectTheme: (theme: StudioTheme) => void;
  onToggleLang: () => void;
  onToggleAllowPortrait: () => void;
  onRequestLandscapeLock: () => void;
  onUpdateProject: (patch: Partial<ProjectState>, recordHistory?: boolean) => void;
  onOpenShortcutsHelp?: () => void;
  onOpenProjectsModal: () => void;
  detectTempoMode: DetectTempoOnImportMode;
  onChangeDetectTempoMode: (mode: DetectTempoOnImportMode) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = React.memo(({
  project,
  lang,
  theme,
  allowPortrait,
  landscapeLockError,
  qwertyOctave,
  onSelectTheme,
  onToggleLang,
  onToggleAllowPortrait,
  onRequestLandscapeLock,
  onUpdateProject,
  onOpenShortcutsHelp,
  onOpenProjectsModal,
  detectTempoMode,
  onChangeDetectTempoMode,
}) => {
  const isAr = lang === 'ar';
  const [health, setHealth] = useState<AudioDiagnosticsSnapshot>(() =>
    audioEngine.getDiagnosticsSnapshot()
  );
  const [aiSnapshot, setAiSnapshot] = useState(() => getAiClientSnapshot());
  const [aiPinging, setAiPinging] = useState(false);
  const [aiPingResult, setAiPingResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  useEffect(() => {
    setHealth(audioEngine.getDiagnosticsSnapshot());
    setAiSnapshot(getAiClientSnapshot());
    void fetchServerAiHealth();
    void refreshStorageDiagnostics().then(() => {
      setHealth(audioEngine.getDiagnosticsSnapshot());
    });
    const unsubscribeAi = subscribeAiClientState(() => {
      setAiSnapshot(getAiClientSnapshot());
    });
    const id = window.setInterval(() => {
      setHealth(audioEngine.getDiagnosticsSnapshot());
    }, 500);
    return () => {
      unsubscribeAi();
      window.clearInterval(id);
    };
  }, []);

  const handleTestAiConnection = async () => {
    if (aiPinging) return;
    setAiPinging(true);
    setAiPingResult(null);
    try {
      const res = await testAiConnection(lang);
      setAiPingResult({ ok: res.ok, message: res.message });
    } finally {
      setAiPinging(false);
    }
  };

  const handleCopyReport = async () => {
    await refreshStorageDiagnostics();
    const snap = audioEngine.getDiagnosticsSnapshot();
    setHealth(snap);
    const report = formatAudioHealthReport(snap, {
      manualOffsetMs: audioEngine.getManualLatencyOffsetMs(),
      voiceProcessing: audioEngine.getVoiceProcessing(),
    });
    try {
      await navigator.clipboard.writeText(report);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = report;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedReport(true);
        window.setTimeout(() => setCopiedReport(false), 2000);
      } catch {
        // ignore clipboard failure
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const micSettings = health.recording.appliedSettings;
  const manualOffsetMs = audioEngine.getManualLatencyOffsetMs();
  const voiceProcessing = audioEngine.getVoiceProcessing();

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid="settings-view"
      className="flex-1 min-h-0 overflow-y-auto studio-scroll bg-[var(--studio-bg)] p-3 sm:p-5 lg:p-6"
    >
      <div className="max-w-5xl mx-auto space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--studio-border)] pb-4">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[var(--studio-text-strong)]">
              {isAr ? 'إعدادات الاستوديو' : 'Studio Settings'}
            </h1>
            <p className="text-xs text-[var(--studio-text-muted)] mt-0.5">
              {isAr
                ? 'تخصيص المظهر، اللغة، الصوت، الاختصارات وإعدادات المشروع'
                : 'Configure visual theme, language, audio engine precision, keyboard & project defaults'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenProjectsModal}
            className="h-9 px-3.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text)] flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[var(--studio-blue-text)]" />
            <span>{isAr ? 'إدارة المشاريع والتصدير' : 'Projects & Export'}</span>
          </button>
        </header>

        {/* Display & Studio Themes */}
        <section className="studio-glass-card rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--studio-violet-light)]" />
            <h2 className="text-sm font-bold text-[var(--studio-text-strong)]">
              {isAr ? 'المظهر واللغة' : 'Display & Theme'}
            </h2>
          </div>

          <div
            className="grid grid-cols-1 md:grid-cols-3 gap-3"
            role="radiogroup"
            aria-label={isAr ? 'ثيم الاستوديو' : 'Studio Theme Selector'}
          >
            {STUDIO_THEME_OPTIONS.map((opt) => {
              const selected = theme === opt.id;
              const Icon = opt.id === 'light' ? Sun : opt.id === 'obsidian-orange' ? Flame : Moon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={`settings-theme-${opt.id}`}
                  onClick={() => onSelectTheme(opt.id)}
                  className={`rounded-xl border p-3.5 text-start transition-all flex flex-col gap-3 ${
                    selected
                      ? 'border-[var(--studio-accent-ring)] bg-[var(--studio-violet-tint)] shadow-[var(--studio-glow)]'
                      : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)]'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className="w-full h-14 rounded-lg p-2 flex flex-col justify-between overflow-hidden"
                    style={{
                      backgroundColor: opt.preview.bg,
                      border: `1px solid ${opt.preview.border}`,
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className="h-2 w-10 rounded-sm"
                        style={{ backgroundColor: opt.preview.primary }}
                      />
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: opt.preview.accent }}
                      />
                    </div>
                    <div className="flex items-end gap-1 h-5">
                      <span
                        className="flex-1 h-3 rounded-[2px]"
                        style={{
                          backgroundColor: opt.preview.surface,
                          borderTop: `2px solid ${opt.preview.primary}`,
                        }}
                      />
                      <span
                        className="flex-1 h-5 rounded-[2px]"
                        style={{
                          backgroundColor: opt.preview.surface,
                          borderTop: `2px solid ${opt.preview.secondary}`,
                        }}
                      />
                      <span
                        className="flex-1 h-3.5 rounded-[2px]"
                        style={{
                          backgroundColor: opt.preview.surface,
                          borderTop: `2px solid ${opt.preview.accent}`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Icon
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: opt.preview.primary }}
                        />
                        <span className="text-xs font-bold text-[var(--studio-text-strong)] truncate">
                          {isAr ? opt.labelAr : opt.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--studio-text-muted)] mt-0.5 leading-snug">
                        {isAr ? opt.subtitleAr : opt.subtitle}
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                          : 'border border-[var(--studio-border)] bg-[var(--studio-surface)]'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5">
                  <Languages className="w-3.5 h-3.5 text-[var(--studio-teal-text)] shrink-0" />
                  <span>{isAr ? 'اللغة' : 'Interface Language'}</span>
                </div>
                <p className="text-[11px] text-[var(--studio-text-muted)] mt-0.5">
                  {isAr ? 'العربية (RTL)' : 'English (LTR)'}
                </p>
              </div>
              <button
                type="button"
                data-testid="settings-toggle-lang"
                onClick={onToggleLang}
                className="h-9 px-3 rounded-lg studio-btn-primary text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {isAr ? 'English' : 'العربية'}
              </button>
            </div>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[var(--studio-teal-text)] shrink-0" />
                  <span>{isAr ? 'الوضع العمودي' : 'Allow Portrait'}</span>
                </div>
                <p className="text-[11px] text-[var(--studio-text-muted)] mt-0.5">
                  {allowPortrait
                    ? isAr
                      ? 'مفعّل'
                      : 'Enabled'
                    : isAr
                    ? 'الأفقي افتراضي'
                    : 'Landscape default'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allowPortrait}
                onClick={onToggleAllowPortrait}
                className={`h-9 px-3 rounded-lg text-xs font-bold shrink-0 transition-colors ${
                  allowPortrait
                    ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                    : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                }`}
              >
                {allowPortrait ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5">
                  <Maximize className="w-3.5 h-3.5 text-[var(--studio-violet-light)] shrink-0" />
                  <span>{isAr ? 'تثبيت أفقي' : 'Screen Orientation'}</span>
                </div>
                <p className="text-[11px] text-[var(--studio-text-muted)] mt-0.5">
                  {isAr ? 'قفل ملء الشاشة الأفقي' : 'Lock full-width studio'}
                </p>
              </div>
              <button
                type="button"
                onClick={onRequestLandscapeLock}
                className="h-9 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text)] whitespace-nowrap shrink-0"
              >
                {isAr ? 'تثبيت' : 'Lock'}
              </button>
            </div>
          </div>

          {landscapeLockError && (
            <p
              role="alert"
              className="rounded-lg border border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] px-3 py-2 text-xs text-[var(--studio-text)]"
            >
              {landscapeLockError}
            </p>
          )}
        </section>

        {/* Audio & Export Engine + Project Defaults */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="studio-glass-card rounded-xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[var(--studio-teal-text)]" />
              <h2 className="text-sm font-bold text-[var(--studio-text-strong)]">
                {isAr ? 'محرك الصوت والتصدير' : 'Audio Engine & Render Quality'}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[var(--studio-text-secondary)] space-y-1">
                <span>{isAr ? 'معدل العينة (Sample Rate)' : 'Sample Rate'}</span>
                <select
                  value={project.sampleRate}
                  onChange={(e) =>
                    onUpdateProject(
                      { sampleRate: Number(e.target.value) as 44100 | 48000 | 96000 },
                      false
                    )
                  }
                  className="w-full h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 font-mono text-xs text-[var(--studio-text-strong)] tabular-nums"
                >
                  <option value={44100}>44.1 kHz</option>
                  <option value={48000}>48 kHz (Studio)</option>
                  <option value={96000}>96 kHz (Hi-Res)</option>
                </select>
              </label>

              <label className="text-xs text-[var(--studio-text-secondary)] space-y-1">
                <span>{isAr ? 'عمق البت (Bit Depth)' : 'PCM Bit Depth'}</span>
                <select
                  value={project.bitDepth}
                  onChange={(e) =>
                    onUpdateProject({ bitDepth: Number(e.target.value) as 16 | 24 }, false)
                  }
                  className="w-full h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 font-mono text-xs text-[var(--studio-text-strong)] tabular-nums"
                >
                  <option value={16}>16-bit PCM</option>
                  <option value={24}>24-bit Studio PCM</option>
                </select>
              </label>
            </div>

            <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 flex items-center justify-between text-xs">
              <span className="text-[var(--studio-text-secondary)]">
                {isAr ? 'مستوى الخرج الرئيسي' : 'Master Output Gain'}
              </span>
              <span dir="ltr" className="font-mono font-semibold text-[var(--studio-teal-text)] tabular-nums">
                {Math.round(project.masterVolume * 100)}%
              </span>
            </div>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--studio-text-strong)]">
                  {isAr ? 'كشف التيمبو عند الاستيراد' : 'Detect tempo on import'}
                </span>
                <span className="text-[11px] text-[var(--studio-text-muted)]">
                  {detectTempoMode === 'auto'
                    ? isAr
                      ? 'تلقائي في المشاريع الفارغة'
                      : 'Auto on empty sessions'
                    : detectTempoMode === 'ask'
                    ? isAr
                      ? 'سؤال قبل التطبيق'
                      : 'Ask before applying'
                    : isAr
                    ? 'معطل تلقائياً'
                    : 'Manual only'}
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label={isAr ? 'كشف التيمبو عند الاستيراد' : 'Detect tempo on import'}
                data-testid="settings-detect-tempo-mode"
                className="grid grid-cols-3 gap-1.5"
              >
                {(
                  [
                    { id: 'off' as DetectTempoOnImportMode, label: isAr ? 'إيقاف' : 'Off' },
                    { id: 'ask' as DetectTempoOnImportMode, label: isAr ? 'سؤال' : 'Ask' },
                    { id: 'auto' as DetectTempoOnImportMode, label: isAr ? 'تلقائي' : 'Auto' },
                  ]
                ).map((opt) => {
                  const selected = detectTempoMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`settings-detect-tempo-${opt.id}`}
                      onClick={() => onChangeDetectTempoMode(opt.id)}
                      className={`min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg border text-xs font-bold transition-colors touch-hit-44 ${
                        selected
                          ? 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="studio-glass-card rounded-xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[var(--studio-blue-text)]" />
              <h2 className="text-sm font-bold text-[var(--studio-text-strong)]">
                {isAr ? 'إعدادات المشروع والشبكة' : 'Session & Grid Defaults'}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[var(--studio-text-secondary)] space-y-1">
                <span>{isAr ? 'اسم المشروع' : 'Session Name'}</span>
                <input
                  type="text"
                  value={project.name}
                  onChange={(e) => onUpdateProject({ name: e.target.value }, false)}
                  className="w-full h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 text-xs font-semibold text-[var(--studio-text-strong)]"
                />
              </label>

              <label className="text-xs text-[var(--studio-text-secondary)] space-y-1">
                <span>{isAr ? 'تكميم الشبكة (Quantize)' : 'Grid Quantize'}</span>
                <select
                  value={project.quantize}
                  onChange={(e) =>
                    onUpdateProject({ quantize: e.target.value as QuantizeGrid }, false)
                  }
                  className="w-full h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 font-mono text-xs text-[var(--studio-text-strong)]"
                >
                  <option value="1/4">1/4 Beat</option>
                  <option value="1/8">1/8 Beat</option>
                  <option value="1/16">1/16 Beat</option>
                  <option value="1/32">1/32 Beat</option>
                  <option value="off">Off</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3">
              <div className="flex items-center gap-2 text-xs text-[var(--studio-text-secondary)]">
                <Keyboard className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                <span>
                  {isAr
                    ? `كيبورد البيانو · أوكتاف C${qwertyOctave}`
                    : `QWERTY MIDI Piano · Octave C${qwertyOctave}`}
                </span>
              </div>
              {onOpenShortcutsHelp && (
                <button
                  type="button"
                  onClick={onOpenShortcutsHelp}
                  className="h-8 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text)]"
                >
                  {isAr ? 'عرض الاختصارات' : 'View Shortcuts'}
                </button>
              )}
            </div>
          </section>
        </div>

        {/* AI Engine & Cost Control */}
        <section
          data-testid="settings-ai-section"
          className="studio-glass-card rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[var(--studio-teal-text)]" />
              <div>
                <h2 className="text-sm font-bold text-[var(--studio-text-strong)]">
                  {isAr ? 'محرك الذكاء الاصطناعي والتحكم بالتكلفة' : 'AI Engine & Cost Control'}
                </h2>
                <p className="text-[11px] text-[var(--studio-text-muted)]">
                  {isAr
                    ? 'الوضع الافتراضي Auto يستخدم Gemini عبر الخادم عند توفر الاتصال أو المولد المحلي عند الانقطاع'
                    : 'Auto mode uses server-proxied Gemini when online and falls back locally when offline'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                data-testid="settings-ai-key-status"
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono border ${
                  aiSnapshot.health.hasApiKey === true
                    ? 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                    : aiSnapshot.health.hasApiKey === false
                    ? 'border-[var(--studio-rec)]/50 bg-[var(--studio-rec-bg)] text-[var(--studio-rec-text)]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)] text-[var(--studio-text-muted)]'
                }`}
              >
                {aiSnapshot.health.hasApiKey === true
                  ? isAr
                    ? 'مفتاح الخادم: متوفر'
                    : 'API Key: Present'
                  : aiSnapshot.health.hasApiKey === false
                  ? isAr
                    ? 'مفتاح الخادم: مفقود'
                    : 'API Key: Missing'
                  : isAr
                  ? 'جاري التحقق...'
                  : 'API Key: Checking'}
              </span>

              <button
                type="button"
                data-testid="settings-ai-test-btn"
                disabled={aiPinging}
                onClick={() => {
                  void handleTestAiConnection();
                }}
                className="h-9 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5 disabled:opacity-60"
              >
                {aiPinging ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--studio-teal-text)]" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                )}
                <span>{isAr ? 'اختبار الاتصال' : 'Test connection'}</span>
              </button>
            </div>
          </div>

          {aiSnapshot.settings.lastQuotaError && (
            <div
              role="alert"
              data-testid="settings-ai-quota-banner"
              className="rounded-lg border border-[var(--studio-rec)]/50 bg-[var(--studio-rec-bg)] px-3 py-2.5 text-xs text-[var(--studio-rec-text)] flex flex-wrap items-center justify-between gap-2"
            >
              <span className="flex-1 min-w-0">{aiSnapshot.settings.lastQuotaError}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="settings-ai-switch-offline-btn"
                  onClick={() => updateAiSettings({ mode: 'offline' })}
                  className="h-7 px-2.5 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-text-strong)]"
                >
                  {isAr ? 'تبديل إلى Offline' : 'Switch to Offline only'}
                </button>
                <button
                  type="button"
                  onClick={() => clearAiQuotaError()}
                  className="h-7 px-2 rounded text-[11px] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]"
                >
                  {isAr ? 'إخفاء' : 'Dismiss'}
                </button>
              </div>
            </div>
          )}

          {aiPingResult && (
            <div
              data-testid="settings-ai-ping-result"
              className={`rounded-lg border px-3 py-2 text-xs font-mono flex items-center gap-2 ${
                aiPingResult.ok
                  ? 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                  : 'border-[var(--studio-rec)]/50 bg-[var(--studio-rec-bg)] text-[var(--studio-rec-text)]'
              }`}
            >
              {aiPingResult.ok ? <Wifi className="w-3.5 h-3.5 shrink-0" /> : <WifiOff className="w-3.5 h-3.5 shrink-0" />}
              <span>{aiPingResult.message}</span>
            </div>
          )}

          {/* Mode Selector */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: 'auto' as AIMode,
                  title: isAr ? 'تلقائي (موصى به)' : 'Auto (Recommended)',
                  desc: isAr
                    ? 'يستخدم Gemini عبر الإنترنت ويتحول تلقائياً للمحلي عند الانقطاع.'
                    : 'Uses server Gemini online and falls back to offline generator if unreachable.',
                },
                {
                  id: 'online' as AIMode,
                  title: isAr ? 'أونلاين فقط (Gemini)' : 'Online only (Gemini)',
                  desc: isAr
                    ? 'يطلب Gemini دائماً ويُظهر رسالة واضحة عند انقطاع الاتصال أو انتهاء الحصة.'
                    : 'Always calls Gemini and reports a clear error if offline or quota is reached.',
                },
                {
                  id: 'offline' as AIMode,
                  title: isAr ? 'بدون إنترنت فقط' : 'Offline only',
                  desc: isAr
                    ? 'يستخدم المولد والمحلل المحلي فقط دون أي استدعاء لـ Gemini.'
                    : 'Zero network calls; uses the local procedural generator & DSP tools only.',
                },
              ]
            ).map((opt) => {
              const selected = aiSnapshot.settings.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`settings-ai-mode-${opt.id}`}
                  aria-pressed={selected}
                  onClick={() => updateAiSettings({ mode: opt.id })}
                  className={`rounded-xl border p-3 text-start transition-all ${
                    selected
                      ? 'border-[var(--studio-accent-ring)] bg-[var(--studio-violet-tint)] shadow-[var(--studio-glow)]'
                      : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--studio-text-strong)]">{opt.title}</span>
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                          : 'border border-[var(--studio-border)]'
                      }`}
                    >
                      {selected && <Check className="w-2.5 h-2.5" />}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--studio-text-muted)] mt-1 leading-snug">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Language, Creativity, Model & Today's Counters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 text-xs text-[var(--studio-text-secondary)] space-y-1.5">
              <span>{isAr ? 'لغة استجابات AI' : 'AI Response Language'}</span>
              <select
                data-testid="settings-ai-language"
                value={aiSnapshot.settings.language}
                onChange={(e) =>
                  updateAiSettings({ language: e.target.value as AILanguagePreference })
                }
                className="w-full h-9 rounded-lg bg-[var(--studio-surface)] border border-[var(--studio-border)] px-2.5 text-xs font-semibold text-[var(--studio-text-strong)]"
              >
                <option value="app">{isAr ? 'مطابق للغة التطبيق' : 'Match app language'}</option>
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </select>
            </label>

            <label className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 text-xs text-[var(--studio-text-secondary)] space-y-1.5">
              <div className="flex items-center justify-between">
                <span>{isAr ? 'مستوى الإبداع' : 'Creativity'}</span>
                <span dir="ltr" className="font-mono font-semibold text-[var(--studio-teal-text)] tabular-nums">
                  {Math.round(aiSnapshot.settings.creativity * 100)}%
                </span>
              </div>
              <input
                type="range"
                data-testid="settings-ai-creativity"
                min={0}
                max={100}
                step={5}
                value={Math.round(aiSnapshot.settings.creativity * 100)}
                onChange={(e) =>
                  updateAiSettings({ creativity: Number(e.target.value) / 100 })
                }
                className="studio-slider w-full"
              />
            </label>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 text-xs space-y-1">
              <div className="flex items-center justify-between text-[var(--studio-text-muted)]">
                <span>{isAr ? 'النموذج النشط' : 'Active Model'}</span>
                <span dir="ltr" className="font-mono font-semibold text-[var(--studio-text-strong)]">
                  {aiSnapshot.health.modelId}
                </span>
              </div>
              <div className="text-[11px] font-mono text-[var(--studio-teal-text)] pt-0.5 tabular-nums" dir="ltr">
                Today ({aiSnapshot.settings.dailyDate}): Beat={aiSnapshot.settings.dailyCounts.beat} · Assist={aiSnapshot.settings.dailyCounts.assistant} · Audio={aiSnapshot.settings.dailyCounts.audio}
              </div>
            </div>
          </div>
        </section>

        {/* Read-only Audio Health Diagnostic Panel */}
        <section
          data-testid="settings-audio-health"
          className="studio-glass-card rounded-xl p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[var(--studio-teal-text)]" />
              <div>
                <h2 className="text-sm font-bold text-[var(--studio-text-strong)]">
                  {isAr ? 'صحة الصوت (Audio Health)' : 'Audio Health'}
                </h2>
                <p className="text-[11px] text-[var(--studio-text-muted)]">
                  {isAr
                    ? 'قراءة حية لحالة محرك الصوت والتسجيل (للقراءة فقط)'
                    : 'Read-only live audio engine & microphone capture diagnostics'}
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="settings-copy-audio-report"
              onClick={() => {
                void handleCopyReport();
              }}
              className="min-h-[44px] px-3.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5"
            >
              {copiedReport ? (
                <Check className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
              )}
              <span>
                {copiedReport
                  ? isAr
                    ? 'تم النسخ'
                    : 'Copied'
                  : isAr
                  ? 'نسخ التقرير'
                  : 'Copy report'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2.5">
              <div className="text-[11px] text-[var(--studio-text-muted)]">
                {isAr ? 'حالة المحرك' : 'Engine & Context'}
              </div>
              <div dir="ltr" className="font-mono font-semibold text-[var(--studio-text-strong)] mt-0.5 tabular-nums">
                {health.engineId} ({health.enginesCreated}) · {health.contextState} ({health.contextsAlive}/{health.contextsCreated}) · {(health.sampleRate / 1000).toFixed(1)} kHz
              </div>
            </div>

            <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2.5">
              <div className="text-[11px] text-[var(--studio-text-muted)]">
                {isAr ? 'كمون التشغيل والخيط' : 'Latency & Main Thread'}
              </div>
              <div dir="ltr" className="font-mono font-semibold text-[var(--studio-teal-text)] mt-0.5 tabular-nums">
                {health.baseLatencyMs ?? '—'} / {health.outputLatencyMs ?? '—'} ms · LT={health.longTaskCount} ({health.longTaskMaxMs}ms)
              </div>
            </div>

            <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2.5">
              <div className="text-[11px] text-[var(--studio-text-muted)]">
                {isAr ? 'مُجدول النوتات والأصوات' : 'Scheduler & Voices'}
              </div>
              <div dir="ltr" className="font-mono font-semibold text-[var(--studio-text-strong)] mt-0.5 tabular-nums">
                L={health.schedulerLoopsRunning} · T={health.tickCount} · V={health.activeScheduledVoices + health.activeLiveVoices} · src={health.sourcesAlive}/osc={health.oscillatorsAlive} · dup={health.duplicateScheduledCount}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2.5">
              <div className="text-[11px] text-[var(--studio-text-muted)]">
                {isAr ? 'التقاط الميكروفون' : 'Mic Capture'}
              </div>
              <div dir="ltr" className="font-mono font-semibold text-[var(--studio-text-strong)] mt-0.5 tabular-nums">
                {health.recording.captureMethod === 'audioworklet'
                  ? 'AudioWorklet'
                  : health.recording.captureMethod === 'scriptprocessor'
                  ? 'Fallback SP'
                  : 'Idle'}{' '}
                · {health.recording.droppedChunks} drop
              </div>
            </div>
          </div>

          <div
            dir="ltr"
            className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] px-3 py-2 text-[11px] font-mono text-[var(--studio-text-secondary)] flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              Screen: {health.activeScreen} · Mic:{' '}
              {micSettings
                ? `${micSettings.sampleRate ?? 'n/a'} Hz · ${
                    micSettings.channelCount === 1 ? 'Mono' : `${micSettings.channelCount ?? 'n/a'}ch`
                  } · AEC=${String(micSettings.echoCancellation ?? false)} NS=${String(
                    micSettings.noiseSuppression ?? false
                  )} AGC=${String(micSettings.autoGainControl ?? false)}`
                : voiceProcessing
                ? 'Voice Processing ON (standby)'
                : 'Raw Studio Mode (standby)'}
            </span>
            <span className="text-[var(--studio-teal-text)] tabular-nums">
              Rebuilds: {health.graphFullRebuilds}/{health.graphIncrementalSyncs} · Comp: {health.recording.latencyCompMs} ms (manual {manualOffsetMs >= 0 ? `+${manualOffsetMs}` : manualOffsetMs} ms) · suspends: {health.recording.contextSuspends}
            </span>
          </div>

          <div
            dir="ltr"
            data-testid="settings-audio-health-assets"
            className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] px-3 py-2 text-[11px] font-mono text-[var(--studio-text-secondary)] flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              Assets: db={health.audioAssetsStorage.dbName} v{health.audioAssetsStorage.dbVersion ?? '2'} · decoded={health.audioAssetEntries.length} · usage={health.audioAssetsStorage.storageUsageBytes !== null ? `${Math.round(health.audioAssetsStorage.storageUsageBytes / 1024)} KB` : 'n/a'}
            </span>
            <span className="text-[var(--studio-teal-text)] tabular-nums">
              Persisted={health.audioAssetsStorage.persisted === true ? 'yes' : health.audioAssetsStorage.persisted === false ? 'no' : 'n/a'} · Asset events: {health.assetEvents.length}/30
            </span>
          </div>

          <div
            dir="ltr"
            data-testid="settings-audio-health-ai"
            className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] px-3 py-2 text-[11px] font-mono text-[var(--studio-text-secondary)] flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              AI: mode={health.aiStatus?.mode ?? aiSnapshot.settings.mode} · model={health.aiStatus?.modelId ?? aiSnapshot.health.modelId} · key={health.aiStatus?.keyStatus ?? 'unknown'} · today=B{aiSnapshot.settings.dailyCounts.beat}/A{aiSnapshot.settings.dailyCounts.assistant}/D{aiSnapshot.settings.dailyCounts.audio}
            </span>
            <span className="text-[var(--studio-violet-light)] tabular-nums">
              Recent AI requests: {health.aiRequests?.length ?? aiSnapshot.requests.length}/20
            </span>
          </div>
        </section>

        {/* About */}
        <section className="studio-glass-card rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="CARRASCO STUDIO"
              className="w-11 h-11 rounded-xl border border-[var(--studio-border)] object-contain shrink-0"
            />
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--studio-text-strong)]">
                <Info className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                <span>CARRASCO STUDIO</span>
              </div>
              <p className="text-xs text-[var(--studio-text-muted)]">
                {isAr
                  ? 'محطة عمل صوتية كاملة تعمل دون اتصال مع 66 آلة و26 معالج DSP'
                  : 'Offline-ready multi-platform Web Audio DAW · 66 Instruments · 26 DSP Effects'}
              </p>
            </div>
          </div>
          <span className="font-mono text-xs text-[var(--studio-text-muted)] tabular-nums">
            {project.tracks.length} {isAr ? 'مسار' : 'tracks'} · {project.bpm} BPM ·{' '}
            {project.timeSignature[0]}/{project.timeSignature[1]}
          </span>
        </section>
      </div>
    </div>
  );
});
