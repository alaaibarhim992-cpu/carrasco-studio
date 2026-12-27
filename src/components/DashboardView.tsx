import React from 'react';
import {
  Activity,
  AudioLines,
  Bot,
  Drum,
  FolderOpen,
  Layers,
  Mic,
  Music2,
  Piano,
  Play,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { EFFECT_CATALOG, PROJECT_TEMPLATES } from '../core/presets';
import { Language, ProjectState, WorkspaceView } from '../core/types';

// One glow colour per home card.
const CARD_GLOW: Record<string, string> = {
  'create-project': '#a855f7',
  'recent-projects': '#3b82f6',
  'ai-assistant': '#14b8a6',
  'ai-beatmaker': '#f97316',
  'ai-vocals': '#f43f5e',
  'ai-mixing': '#eab308',
  'ai-mastering': '#22c55e',
  'instruments': '#ec4899',
  'effects': '#6366f1',
  'sound-library': '#0ea5e9',
};

export type DashboardTargetTab =
  | WorkspaceView
  | 'ai-assistant'
  | 'ai-beatmaker'
  | 'ai-audio-tools';

interface DashboardViewProps {
  project: ProjectState;
  savedProjects: ProjectState[];
  lang: Language;
  onNavigate: (tab: DashboardTargetTab, options?: { openAiMixer?: boolean }) => void;
  onCreateNewProject: (templateId?: string) => void;
  onOpenProjectsModal: () => void;
  onLoadProject: (proj: ProjectState) => void;
  onDeleteProject: (id: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = React.memo(({
  project,
  savedProjects,
  lang,
  onNavigate,
  onCreateNewProject,
  onOpenProjectsModal,
  onLoadProject,
  onDeleteProject,
}) => {
  const isAr = lang === 'ar';

  const studioCards: Array<{
    id: string;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
    iconBg: string;
    onClick: () => void;
  }> = [
    {
      id: 'create-project',
      title: isAr ? 'إنشاء مشروع جديد' : 'Create Project',
      desc: isAr
        ? 'ابدأ مشروعاً فارغاً تماماً بدون أي مقاطع أو مؤثرات مسبقة'
        : 'Start a completely blank studio session with empty tracks & unity 0.0 dB',
      icon: Plus,
      accent: 'text-[var(--studio-violet-light)]',
      iconBg: 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)]',
      onClick: () => onCreateNewProject(),
    },
    {
      id: 'recent-projects',
      title: isAr ? 'المشاريع الأخيرة' : 'Recent Projects',
      desc: isAr
        ? `تصفح وافتح مشاريعك المحفوظة محلياً (${savedProjects.length})`
        : `Browse and resume your offline studio sessions (${savedProjects.length})`,
      icon: FolderOpen,
      accent: 'text-[var(--studio-blue-text)]',
      iconBg: 'bg-[var(--studio-secondary-tint)] border-[var(--studio-secondary-border)]',
      onClick: onOpenProjectsModal,
    },
    {
      id: 'ai-assistant',
      title: isAr ? 'مساعد الموسيقى AI' : 'AI Music Assistant',
      desc: isAr
        ? 'توليد ألحان وكوردات ومقترحات توزيع ومكس بالعربية والإنجليزية'
        : 'Bilingual studio copilot for MIDI layers, progressions, and mix plans',
      icon: Bot,
      accent: 'text-[var(--studio-teal-text)]',
      iconBg: 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)]',
      onClick: () => onNavigate('ai-assistant'),
    },
    {
      id: 'ai-beatmaker',
      title: isAr ? 'صانع البيتات AI' : 'AI Beat Maker',
      desc: isAr
        ? 'سينثسايزر تفاعلي، بيانو رول، وموزع درامز قابل للتعديل'
        : 'Synthesizer rack, embedded Piano Roll, and rotary drum sequencer',
      icon: Wand2,
      accent: 'text-[var(--studio-violet-light)]',
      iconBg: 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)]',
      onClick: () => onNavigate('ai-beatmaker'),
    },
    {
      id: 'ai-vocals',
      title: isAr ? 'استوديو الفوكال AI' : 'AI Vocal Studio',
      desc: isAr
        ? 'تسجيل ومعالجة غير تدميرية مع Auto Tune وعزل الضوضاء والهرموني'
        : 'Multi-take capture with standalone Auto Tune, Noise Removal & Harmony plugins',
      icon: Mic,
      accent: 'text-[var(--studio-rec-text)]',
      iconBg: 'bg-[var(--studio-rec-bg)] border-[var(--studio-rec)]/40',
      onClick: () => onNavigate('vocals'),
    },
    {
      id: 'ai-mixing',
      title: isAr ? 'مهندس المكس AI' : 'AI Mixing Engineer',
      desc: isAr
        ? 'طيف ترددات حي، مقياس LUFS، فحص الستيريو وتوازن القنوات'
        : 'Live spectrum analyzer, LUFS metering, stereo correlation & DSP audit',
      icon: Sliders,
      accent: 'text-[var(--studio-blue-text)]',
      iconBg: 'bg-[var(--studio-secondary-tint)] border-[var(--studio-secondary-border)]',
      onClick: () => onNavigate('mixer', { openAiMixer: true }),
    },
    {
      id: 'ai-mastering',
      title: isAr ? 'استوديو الماسترينج AI' : 'AI Mastering',
      desc: isAr
        ? 'مقارنة Before / After فورية وسلسلة معالجة ماستر احترافية'
        : 'A/B loudness calibration, true-peak limiting & 24-bit WAV/MP3 export',
      icon: Activity,
      accent: 'text-[var(--studio-teal-text)]',
      iconBg: 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)]',
      onClick: () => onNavigate('mastering'),
    },
    {
      id: 'instruments',
      title: isAr ? 'الآلات والتصميم الصوتي' : 'Instruments',
      desc: isAr
        ? '66 آلة مدمجة مع تحكم Cutoff وAttack وRelease وDetune'
        : '66 playable studio instruments with filter & envelope tone sculpting',
      icon: Music2,
      accent: 'text-[var(--studio-violet-light)]',
      iconBg: 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)]',
      onClick: () => onNavigate('instruments'),
    },
    {
      id: 'effects',
      title: isAr ? 'المؤثرات الصوتية' : 'Effects',
      desc: isAr
        ? `${EFFECT_CATALOG.length} معالج صوتي حقيقي بواجهات مستقلة وقنوات إرسال Reverb/Delay`
        : `${EFFECT_CATALOG.length} real-time DSP processors with dedicated plugin windows & A/B compare`,
      icon: Sparkles,
      accent: 'text-[var(--studio-blue-text)]',
      iconBg: 'bg-[var(--studio-secondary-tint)] border-[var(--studio-secondary-border)]',
      onClick: () => onNavigate('effects'),
    },
    {
      id: 'sound-library',
      title: isAr ? 'مكتبة الأصوات' : 'Sound Library',
      desc: isAr
        ? 'أطقم درامز، لوبات MIDI، وإعدادات فوكال واستيراد WAV/MP3'
        : 'Drum kits, melodic MIDI loops, presets & WAV/MP3 sample import',
      icon: AudioLines,
      accent: 'text-[var(--studio-teal-text)]',
      iconBg: 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)]',
      onClick: () => onNavigate('library'),
    },
  ];

  const recentList = savedProjects.length > 0 ? savedProjects.slice(0, 4) : [project];

  return (
    <div
      className="flex-1 h-full min-h-0 overflow-y-auto studio-scroll bg-[var(--studio-bg)] p-3 sm:p-4 lg:p-5 space-y-4"
      data-testid="dashboard-view"
    >
      {/* Hero Banner with App Logo & Home-only Tagline */}
      <section className="rounded-2xl studio-glass-panel p-4 sm:p-5 flex flex-col gap-4 relative">
        <div className="flex items-start sm:items-center gap-3.5 max-w-3xl">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border border-[var(--studio-accent-border)] bg-[var(--studio-elevated)] p-1.5 shadow-[var(--studio-glow-accent)] shrink-0">
            <img
              src="/pwa-192x192.png"
              alt="CARRASCO STUDIO"
              className="w-full h-full object-contain rounded-xl"
            />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-[var(--studio-text-strong)] whitespace-nowrap">
                CARRASCO STUDIO
              </span>
              <span className="text-[11px] font-mono font-semibold text-[var(--studio-teal-text)] tracking-wide whitespace-nowrap">
                Create · Mix · Record · Inspire
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--studio-text-secondary)] leading-relaxed">
              {isAr
                ? 'إنتاج البيتات، تسجيل ومعالجة الفوكال، التوزيع بالـ Piano Roll، المكس والماسترينج محلياً بدقة استوديو.'
                : 'Produce beats, record vocals, arrange in Playlist & Piano Roll, and mix with real-time DSP.'}
            </p>
          </div>
        </div>

        {/* Direct Quick Actions */}
        <div className="flex flex-wrap items-center gap-2 w-full min-w-0">
          <button
            type="button"
            data-testid="dashboard-resume-playlist"
            onClick={() => onNavigate('playlist')}
            className="h-10 px-4 rounded-xl bg-[var(--studio-play)] hover:brightness-110 text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shadow-[0_0_16px_var(--studio-play-glow)]"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{isAr ? `متابعة: ${project.name}` : `Resume: ${project.name}`}</span>
          </button>
          <button
            type="button"
            data-testid="dashboard-quick-new-project"
            onClick={() => onCreateNewProject()}
            className="h-10 px-3.5 rounded-xl studio-btn-primary text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'مشروع جديد' : 'New Project'}</span>
          </button>
          <button
            type="button"
            data-testid="dashboard-quick-record-vocals"
            onClick={() => onNavigate('vocals')}
            className="h-10 px-3 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-strong)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Mic className="w-3.5 h-3.5 text-[var(--studio-rec-text)]" />
            <span>{isAr ? 'تسجيل الفوكال' : 'Record Vocals'}</span>
          </button>
          <button
            type="button"
            data-testid="dashboard-quick-mixer"
            onClick={() => onNavigate('mixer')}
            className="h-10 px-3 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-strong)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Layers className="w-3.5 h-3.5 text-[var(--studio-blue-text)]" />
            <span>{isAr ? 'الميكسر' : 'Open Mixer'}</span>
          </button>
          <button
            type="button"
            data-testid="dashboard-quick-pianoroll"
            onClick={() => onNavigate('pianoroll')}
            className="h-10 px-3 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-strong)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Piano className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
            <span>{isAr ? 'بيانو رول' : 'Piano Roll'}</span>
          </button>
          <button
            type="button"
            data-testid="dashboard-quick-sequencer"
            onClick={() => onNavigate('sequencer')}
            className="h-10 px-3 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-strong)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Drum className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
            <span>{isAr ? 'السيكونسر' : 'Step Sequencer'}</span>
          </button>
          <button
            type="button"
            data-testid="dashboard-quick-instruments"
            onClick={() => onNavigate('instruments')}
            className="h-10 px-3 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[var(--studio-text-strong)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Music2 className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
            <span>{isAr ? 'الآلات' : 'Instruments'}</span>
          </button>
        </div>
      </section>

      {/* Primary Studio & AI Workspaces Grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--studio-text-strong)]">
            {isAr ? 'مساحات العمل وأدوات الاستوديو' : 'Studio Modules & AI Suite'}
          </h2>
          <span className="text-xs font-mono text-[var(--studio-text-muted)] tabular-nums" dir="ltr">
            {project.bpm} BPM · {project.tracks.length} {isAr ? 'مسار' : 'Tracks'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3">
          {studioCards.map((card) => {
            const Icon = card.icon;
            const glow = CARD_GLOW[card.id] ?? '#f97316';
            return (
              <button
                key={card.id}
                type="button"
                data-testid={`dashboard-card-${card.id}`}
                onClick={card.onClick}
                className="group rounded-2xl border p-3.5 text-start flex flex-col justify-between gap-2.5 transition-transform active:scale-[0.97] hover:brightness-110 min-h-[108px]"
                style={{
                  borderColor: `${glow}66`,
                  background: `linear-gradient(160deg, ${glow}30 0%, ${glow}0d 55%, transparent 100%), var(--studio-surface)`,
                  boxShadow: `0 0 14px ${glow}40, inset 0 1px 0 rgba(255,255,255,0.10), inset 0 0 18px ${glow}14`,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white"
                    style={{
                      background: `linear-gradient(145deg, ${glow}, ${glow}99)`,
                      boxShadow: `0 0 14px ${glow}80, inset 0 1px 0 rgba(255,255,255,0.35)`,
                    }}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[var(--studio-text-strong)] group-hover:text-[var(--studio-violet-light)] leading-snug line-clamp-2">
                    {card.title}
                  </div>
                  <p className="text-[11px] text-[var(--studio-text-muted)] leading-snug line-clamp-2">
                    {card.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom Split: Recent Saved Sessions + Quick Genre Templates */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Recent Projects List */}
        <div className="lg:col-span-7 rounded-xl studio-glass-card p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-[var(--studio-text-strong)] uppercase tracking-wider">
              {isAr ? 'المشاريع المحفوظة' : 'Recent Sessions'}
            </h2>
            <button
              type="button"
              onClick={onOpenProjectsModal}
              className="text-xs font-medium text-[var(--studio-teal-text)] hover:underline whitespace-nowrap"
            >
              {isAr ? 'إدارة الكل' : 'Manage All'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {recentList.map((sp) => {
              const isCurrent = sp.id === project.id;
              return (
                <div
                  key={sp.id}
                  className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 ${
                    isCurrent
                      ? 'border-[var(--studio-accent-border)] bg-[var(--studio-elevated)]'
                      : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onLoadProject(sp);
                      onNavigate('playlist');
                    }}
                    className="flex-1 text-start min-w-0"
                  >
                    <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">{sp.name}</div>
                    <div className="text-[11px] font-mono text-[var(--studio-text-muted)] tabular-nums truncate" dir="ltr">
                      {sp.bpm} BPM · {sp.tracks.length} tracks
                      {sp.genre ? ` · ${sp.genre}` : ''}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onLoadProject(sp);
                        onNavigate('playlist');
                      }}
                      className="h-8 px-2.5 rounded-md studio-btn-primary text-[11px] font-semibold whitespace-nowrap"
                    >
                      {isCurrent ? (isAr ? 'فتح' : 'Open') : isAr ? 'تحميل' : 'Load'}
                    </button>
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => onDeleteProject(sp.id)}
                        aria-label={`Delete project ${sp.name}`}
                        className="w-8 h-8 rounded-md bg-[var(--studio-rec-bg)] hover:opacity-90 text-[var(--studio-rec-text)] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Fast Studio Templates */}
        <div className="lg:col-span-5 rounded-xl studio-glass-card p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-[var(--studio-text-strong)] uppercase tracking-wider">
              {isAr ? 'قوالب البدء السريع' : 'Quick Start Templates'}
            </h2>
            <span className="text-[11px] text-[var(--studio-text-muted)]">
              {isAr ? 'متاح محلياً' : 'Offline Ready'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {PROJECT_TEMPLATES.slice(0, 4).map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onCreateNewProject(tpl.id)}
                className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] hover:border-[var(--studio-teal-border)] hover:bg-[var(--studio-elevated)] p-2.5 text-start transition-colors"
              >
                <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">{tpl.name}</div>
                <div className="text-[11px] font-mono text-[var(--studio-teal-text)] tabular-nums mt-0.5" dir="ltr">
                  {tpl.genre} · {tpl.bpm} BPM
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
});
