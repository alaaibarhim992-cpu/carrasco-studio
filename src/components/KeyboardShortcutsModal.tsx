import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { Language } from '../core/types';
import { DRUM_SAMPLER_PADS, QWERTY_PIANO_KEYS } from '../desktop/shortcuts';

interface KeyboardShortcutsModalProps {
  lang: Language;
  octave: number;
  activePitches: number[];
  fullKeyboardMode: boolean;
  onToggleFullKeyboardMode: () => void;
  onClose: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  lang,
  octave,
  activePitches,
  fullKeyboardMode,
  onToggleFullKeyboardMode,
  onClose,
}) => {
  const isAr = lang === 'ar';

  const sections: Array<{
    title: string;
    items: Array<{ keys: string[]; label: string }>;
  }> = [
    {
      title: isAr ? 'التشغيل والتسجيل (Transport)' : 'Transport & Recording',
      items: [
        { keys: ['Space'], label: isAr ? 'تشغيل / إيقاف مؤقت' : 'Play / Pause' },
        { keys: ['R'], label: isAr ? 'بدء / إيقاف التسجيل' : 'Toggle Record (Audio or MIDI)' },
        {
          keys: ['L', 'Shift+L'],
          label: isAr ? 'تبديل التكرار (Loop)' : 'Toggle Loop',
        },
        { keys: ['M'], label: isAr ? 'تبديل المترونوم' : 'Toggle Metronome' },
      ],
    },
    {
      title: isAr ? 'المشروع والتحرير' : 'Project & Editing',
      items: [
        { keys: ['Ctrl', 'S'], label: isAr ? 'حفظ المشروع محلياً' : 'Save Project Locally' },
        { keys: ['Ctrl', 'Z'], label: isAr ? 'تراجع (Undo)' : 'Undo' },
        { keys: ['Ctrl', 'Y'], label: isAr ? 'إعادة (Redo)' : 'Redo' },
        { keys: ['Ctrl', 'N'], label: isAr ? 'مشروع جديد' : 'New Project' },
        { keys: ['Ctrl', 'E'], label: isAr ? 'تصدير (Export)' : 'Open Export' },
        { keys: ['Ctrl', 'O'], label: isAr ? 'فتح المشاريع' : 'Open Projects' },
      ],
    },
    {
      title: isAr ? 'التنقل بين مساحات العمل' : 'Workspace Navigation',
      items: [
        { keys: ['F5'], label: isAr ? 'قائمة التشغيل (Playlist)' : 'Playlist View' },
        { keys: ['F6'], label: isAr ? 'صانع الإيقاعات (Beat Maker)' : 'Beat Maker / Sequencer' },
        { keys: ['F7'], label: isAr ? 'بيانو رول (Piano Roll)' : 'Piano Roll Editor' },
        { keys: ['F9'], label: isAr ? 'الخلاط والمؤثرات (Mixer)' : 'Mixer & FX Console' },
        { keys: ['?', 'F1'], label: isAr ? 'عرض / إخفاء نافذة الاختصارات' : 'Toggle Shortcuts Guide' },
        { keys: ['Esc'], label: isAr ? 'إغلاق النوافذ المنبثقة' : 'Close Modal / Plugin Window' },
      ],
    },
    {
      title: isAr ? 'تحكم البيانو بالكيبورد' : 'QWERTY Piano Controls',
      items: [
        { keys: ['A–;', 'W–P'], label: isAr ? 'عزف متعدد الأصوات (كوردات)' : 'Polyphonic White & Black Keys' },
        { keys: ['Z'], label: isAr ? 'خفض الأوكتاف (-1)' : 'Octave Down (-1)' },
        { keys: ['X'], label: isAr ? 'رفع الأوكتاف (+1)' : 'Octave Up (+1)' },
        { keys: ['R', 'A–;'], label: isAr ? 'تسجيل النوتات في Piano Roll' : 'Live Record MIDI to Piano Roll' },
      ],
    },
    {
      title: isAr ? 'بادات سامبلر الدرامز (1–8)' : 'Drum Sampler Pads (1–8)',
      items: DRUM_SAMPLER_PADS.map((pad) => ({
        keys: [pad.keyLabel],
        label: isAr ? `${pad.labelAr} (${pad.label})` : pad.label,
      })),
    },
  ];

  const whiteKeys = QWERTY_PIANO_KEYS.filter((k) => !k.isSharp);
  const blackKeys = QWERTY_PIANO_KEYS.filter((k) => k.isSharp);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      data-testid="keyboard-shortcuts-modal"
      onClick={onClose}
    >
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto studio-scroll rounded-2xl border border-[var(--studio-border)] studio-copper-rim bg-[var(--studio-surface)] studio-hw-card p-5 space-y-4 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--studio-border)] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl studio-btn-primary flex items-center justify-center shrink-0">
              <Keyboard className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--studio-text-strong)]">
                {isAr ? 'اختصارات لوحة المفاتيح وبيانو الكمبيوتر' : 'Computer Keyboard Piano & Shortcuts'}
              </h2>
              <p className="text-[11px] text-[var(--studio-text-muted)]">
                {isAr
                  ? 'اضغط ? أو F1 في أي وقت لفتح هذا الدليل — تتعطل الاختصارات تلقائياً عند الكتابة'
                  : 'Press ? or F1 anytime to toggle — shortcuts automatically pause while typing in text fields'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close shortcuts guide'}
            data-testid="close-shortcuts-modal-btn"
            className="w-8 h-8 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-text)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Ableton-style QWERTY Piano Guide */}
        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-bg)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-[var(--studio-text-strong)]">
                {isAr ? 'البيانو بالكيبورد (نمط Ableton)' : 'Ableton-Style Computer MIDI Keyboard'}
              </div>
              <div className="text-[11px] text-[var(--studio-text-muted)]">
                {isAr
                  ? 'يعزف بالأداة المختارة حالياً ويسجل في Piano Roll عند تفعيل التسجيل (يدعم تعدد الأصوات)'
                  : 'Plays the currently selected instrument polyphonically & records into Piano Roll when Record is ON'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono px-2 py-1 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-teal-text)]">
                Octave C{octave} (Z / X)
              </span>
              <button
                type="button"
                onClick={onToggleFullKeyboardMode}
                className={`text-[11px] font-semibold px-2.5 py-1 rounded border transition-colors ${
                  fullKeyboardMode
                    ? 'bg-[var(--studio-teal)] border-[var(--studio-teal-border)] text-[var(--studio-teal-contrast)]'
                    : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                }`}
              >
                {fullKeyboardMode
                  ? isAr
                    ? 'L = نوتة D (كل الشاشات)'
                    : 'L = Note D (Global)'
                  : isAr
                  ? 'L = Loop (ونوتة في البيانو)'
                  : 'L = Loop (Note in Piano)'}
              </button>
            </div>
          </div>

          <div dir="ltr" className="space-y-1.5">
            {/* Upper Row: Black Keys */}
            <div className="flex flex-wrap items-center gap-1.5 justify-center">
              {blackKeys.map((k) => {
                const pitch = octave * 12 + k.semitone;
                const lit = activePitches.includes(pitch);
                return (
                  <span
                    key={k.code}
                    className={`min-w-[34px] h-8 px-2 rounded-md border font-mono text-xs font-bold flex items-center justify-center transition-colors ${
                      lit
                        ? 'bg-[var(--studio-teal)] border-white text-[var(--studio-teal-contrast)]'
                        : 'bg-[var(--studio-pr-key-black)] border-[var(--studio-accent-border)] text-[var(--studio-violet-light)]'
                    }`}
                  >
                    {k.keyLabel}
                  </span>
                );
              })}
            </div>
            {/* Middle Row: White Keys */}
            <div className="flex flex-wrap items-center gap-1.5 justify-center">
              {whiteKeys.map((k) => {
                const pitch = octave * 12 + k.semitone;
                const lit = activePitches.includes(pitch);
                return (
                  <span
                    key={k.code}
                    className={`min-w-[36px] h-9 px-2 rounded-md border font-mono text-xs font-bold flex items-center justify-center transition-colors ${
                      lit
                        ? 'bg-[var(--studio-teal)] border-white text-[var(--studio-teal-contrast)]'
                        : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-strong)]'
                    }`}
                  >
                    {k.keyLabel}
                  </span>
                );
              })}
            </div>
            {/* Octave controls */}
            <div className="flex items-center justify-center gap-3 pt-1 text-[11px] font-mono text-[var(--studio-text-muted)]">
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-strong)]">
                  Z
                </kbd>{' '}
                Octave -1
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-strong)]">
                  X
                </kbd>{' '}
                Octave +1
              </span>
            </div>
          </div>
        </div>

        {/* Shortcut Groups */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {sections.map((sec) => (
            <div
              key={sec.title}
              className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-bg)] p-3 space-y-2"
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--studio-teal-text)]">
                {sec.title}
              </div>
              <div className="space-y-1.5">
                {sec.items.map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[var(--studio-text-secondary)]">{item.label}</span>
                    <div dir="ltr" className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="px-1.5 py-0.5 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] font-mono text-[10px] font-bold text-[var(--studio-text-strong)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
