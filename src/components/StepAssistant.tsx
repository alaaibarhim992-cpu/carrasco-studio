import React, { useState } from 'react';
import { Music4, Sparkles, Trash2, X } from 'lucide-react';
import { NOTE_NAMES, SCALES, ScaleId, isMidiInScale } from '../core/musicTheory';
import { Language, StepCell } from '../core/types';

export type AssistTool = 'note' | 'chord' | 'repeat' | 'flam';
export interface AssistSettings {
  tool: AssistTool;
  chord: 'maj' | 'min';
  repeat: 2 | 3 | 4;
  root: number;
  scale: ScaleId;
  degree: number; // semitones above the root
}
export const DEFAULT_ASSIST: AssistSettings = { tool: 'note', chord: 'maj', repeat: 2, root: 0, scale: 'chromatic', degree: 0 };

/** What a tap writes into a step. */
export const assistPatch = (s: AssistSettings, degree = s.degree): Partial<StepCell> => ({
  pitchOffset: degree,
  chord: s.tool === 'chord' ? (s.chord === 'maj' ? [4, 7] : [3, 7]) : undefined,
  rollCount: s.tool === 'repeat' ? s.repeat : 1,
  flam: s.tool === 'flam',
});

interface Props {
  lang: Language;
  value: AssistSettings;
  onChange: (next: AssistSettings) => void;
  onProgression: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

export const StepAssistant: React.FC<Props> = ({ lang, value, onChange, onProgression, onClearAll, onClose }) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const ar = lang === 'ar';
  const tr = (a: string, e: string) => (ar ? a : e);
  const set = (patch: Partial<AssistSettings>) => onChange({ ...value, ...patch });
  const chip = (on: boolean) =>
    `assist-chip min-h-[40px] text-xs font-semibold px-2 ${on ? 'is-on' : ''}`;
  const tools: [AssistTool, string][] = [
    ['note', tr('نوتة', 'Note')],
    ['chord', tr('كورد', 'Chord')],
    ['repeat', tr('تكرار', 'Repeat')],
    ['flam', tr('فلام', 'Flam')],
  ];

  return (
    <aside
      dir={ar ? 'rtl' : 'ltr'}
      data-testid="step-assistant"
      className="assist-panel shrink-0 w-full md:w-[300px] max-h-[55%] md:max-h-none overflow-y-auto studio-scroll border-t md:border-t-0 md:border-s border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 space-y-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="assist-title text-sm font-bold">
          <Sparkles className="w-4 h-4" />
          {tr('المساعد', 'Assistant')}</h3>
        <button type="button" onClick={onClose} aria-label={tr('إغلاق', 'Close')} className={`${chip(false)} w-10`}>
          <X className="w-4 h-4 mx-auto" />
        </button>
      </div>

      <div className="assist-seg grid grid-cols-4">
        {tools.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={value.tool === id} onClick={() => set({ tool: id })} className={chip(value.tool === id)}>
            {label}
          </button>
        ))}
      </div>

      {value.tool === 'chord' && (
        <div className="grid grid-cols-2 gap-1">
          {(['maj', 'min'] as const).map((c) => (
            <button key={c} type="button" onClick={() => set({ chord: c })} className={chip(value.chord === c)}>
              {c === 'maj' ? 'Major' : 'Minor'}
            </button>
          ))}
        </div>
      )}
      {value.tool === 'repeat' && (
        <div className="grid grid-cols-3 gap-1">
          {([2, 3, 4] as const).map((n) => (
            <button key={n} type="button" onClick={() => set({ repeat: n })} className={chip(value.repeat === n)}>
              x{n}
            </button>
          ))}
        </div>
      )}

      <div className="flex gap-1">
        <select aria-label={tr('نغمة الأساس', 'Root')} value={value.root} onChange={(e) => set({ root: Number(e.target.value) })} className={`${chip(false)} w-16`}>
          {NOTE_NAMES.map((n, i) => (
            <option key={n} value={i}>{n}</option>
          ))}
        </select>
        <select aria-label={tr('السلّم', 'Scale')} value={value.scale} onChange={(e) => set({ scale: e.target.value as ScaleId, degree: 0 })} className={`${chip(false)} flex-1 min-w-0`}>
          {SCALES.map((s) => (
            <option key={s.id} value={s.id}>{s.id === 'chromatic' ? tr('بدون سلّم', 'No scale') : s.id}</option>
          ))}
        </select>
      </div>

      <div dir="ltr" className="grid grid-cols-6 gap-1">
        {Array.from({ length: 12 }, (_, degree) => {
          const pc = (value.root + degree) % 12;
          const inScale = isMidiInScale(60 + pc, value.root, value.scale);
          return (
            <button key={degree} type="button" disabled={!inScale} aria-pressed={value.degree === degree} onClick={() => set({ degree })} className={`${chip(value.degree === degree)} assist-key is-scale ${NOTE_NAMES[pc].includes('#') ? 'is-sharp' : ''}`}>
              {NOTE_NAMES[pc]}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-[var(--studio-text-muted)]">
        {tr('النغمة المختارة بتتكتب في الخانة اللي تضغط عليها.', 'Taps write the selected note.')}
      </p>

      <button type="button" onClick={onProgression} className={`${chip(true)} assist-cta w-full`}>
        <Music4 className="w-4 h-4" />
        {tr('تسلسل كوردات على المسار المحدد', 'Chord progression on selected lane')}
      </button>
      <button
        type="button"
        onClick={() => {
          if (confirmClear) onClearAll();
          setConfirmClear(!confirmClear);
        }}
        className={`${chip(false)} assist-danger w-full`}
      >
        <Trash2 className="w-3.5 h-3.5" />
        {confirmClear ? tr('اضغط تاني للتأكيد', 'Tap again to confirm') : tr('مسح الكل', 'Clear all')}
      </button>
    </aside>
  );
};
