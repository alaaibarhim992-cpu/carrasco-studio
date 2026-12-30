import React, { useState } from 'react';
import { Music4, Sparkles, Trash2, X } from 'lucide-react';
import { ChordType, NOTE_NAMES, SCALES, ScaleId, isMidiInScale } from '../core/musicTheory';
import { Language } from '../core/types';

interface Props {
  lang: Language;
  chordType: ChordType;
  onChordType: (c: ChordType) => void;
  repeat: number; // 1 = off
  onRepeat: (n: number) => void;
  root: number;
  onRoot: (r: number) => void;
  scale: ScaleId;
  onScale: (s: ScaleId) => void;
  onPreview: (pitch: number) => void;
  onProgression: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

export const PianoAssistant: React.FC<Props> = (p) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const ar = p.lang === 'ar';
  const tr = (a: string, e: string) => (ar ? a : e);
  const tool = p.repeat > 1 ? 'repeat' : p.chordType === 'single' ? 'note' : 'chord';
  const chip = (on: boolean) =>
    `assist-chip min-h-[36px] text-xs font-semibold px-2 ${on ? 'is-on' : ''}`;
  const pick = (chord: ChordType, repeat: number) => {
    p.onChordType(chord);
    p.onRepeat(repeat);
  };

  return (
    <aside
      dir={ar ? 'rtl' : 'ltr'}
      data-testid="piano-assistant"
      className="assist-panel order-last shrink-0 w-[240px] md:w-[280px] min-h-0 overflow-y-auto studio-scroll border-l border-[var(--studio-border)] bg-[var(--studio-surface)] p-2 space-y-2"
    >
      <div className="flex items-center justify-between">
        <h3 className="assist-title text-sm font-bold">
          <Sparkles className="w-4 h-4" />
          {tr('المساعد', 'Assistant')}</h3>
        <button type="button" onClick={p.onClose} aria-label={tr('إغلاق', 'Close')} className={`${chip(false)} w-9`}>
          <X className="w-4 h-4 mx-auto" />
        </button>
      </div>

      <div className="assist-seg grid grid-cols-3">
        <button type="button" onClick={() => pick('single', 1)} className={chip(tool === 'note')}>{tr('نوتة', 'Note')}</button>
        <button type="button" onClick={() => pick('maj', 1)} className={chip(tool === 'chord')}>{tr('كورد', 'Chord')}</button>
        <button type="button" onClick={() => pick('single', 2)} className={chip(tool === 'repeat')}>{tr('تكرار', 'Repeat')}</button>
      </div>
      {tool === 'chord' && (
        <div className="grid grid-cols-3 gap-1">
          {(['maj', 'min', 'maj7', 'min7', 'dom7', 'sus4'] as ChordType[]).map((c) => (
            <button key={c} type="button" onClick={() => p.onChordType(c)} className={chip(p.chordType === c)}>{c}</button>
          ))}
        </div>
      )}
      {tool === 'repeat' && (
        <div className="grid grid-cols-3 gap-1">
          {[2, 3, 4].map((n) => (
            <button key={n} type="button" onClick={() => p.onRepeat(n)} className={chip(p.repeat === n)}>x{n}</button>
          ))}
        </div>
      )}

      <div className="flex gap-1">
        <select aria-label={tr('نغمة الأساس', 'Root')} value={p.root} onChange={(e) => p.onRoot(Number(e.target.value))} className={`${chip(false)} w-16`}>
          {NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
        </select>
        <select aria-label={tr('السلّم', 'Scale')} value={p.scale} onChange={(e) => p.onScale(e.target.value as ScaleId)} className={`${chip(false)} flex-1 min-w-0`}>
          {SCALES.map((s) => <option key={s.id} value={s.id}>{ar ? s.nameAr : s.name}</option>)}
        </select>
      </div>

      <div dir="ltr" className="grid grid-cols-6 gap-1">
        {NOTE_NAMES.map((n, pc) => (
          <button
            key={n}
            type="button"
            onClick={() => p.onPreview(60 + pc)}
            className={`${chip(false)} assist-key ${n.includes('#') ? 'is-sharp' : ''} ${isMidiInScale(60 + pc, p.root, p.scale) ? 'is-scale' : ''}`}
          >
            {n}
          </button>
        ))}
      </div>

      <button type="button" onClick={p.onProgression} className={`${chip(true)} assist-cta w-full`}>
        <Music4 className="w-4 h-4" />
        {tr('تسلسل الكوردات', 'Chord progression')}
      </button>
      <button
        type="button"
        onClick={() => {
          if (confirmClear) p.onClearAll();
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
