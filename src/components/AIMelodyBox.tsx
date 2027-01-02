import React, { useState } from 'react';
import { Language, MidiNote } from '../core/types';
import { toMidiNotes } from '../core/ai/melodyNotes';
import { resolveApiUrl } from '../desktop/apiBase';

const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

interface Props {
  lang: Language;
  notes: MidiNote[];
  totalBeats: number;
  bpm: number;
  scaleRoot: number;
  scaleId: string;
  instrument: string;
  onChange: (notes: MidiNote[]) => void;
}

export const AIMelodyBox: React.FC<Props> = ({ lang, notes, totalBeats, bpm, scaleRoot, scaleId, instrument, onChange }) => {
  const ar = lang === 'ar';
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const end = notes.reduce((max, n) => Math.max(max, n.startBeat + n.durationBeats), 0);

  const generate = async (extend: boolean) => {
    const from = extend ? end : 0;
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch(resolveApiUrl('/api/ai/melody'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          key: `${ROOTS[scaleRoot]} ${scaleId}`,
          instrument,
          bpm,
          totalBeats,
          startAtBeat: from,
          notes: extend ? notes.map((n) => ({ pitch: n.pitch, start: n.startBeat, duration: n.durationBeats })) : [],
        }),
      });
      const data = await res.json();
      const added = res.ok && data.ok ? toMidiNotes(data.notes, from, totalBeats) : [];
      if (!added.length) throw new Error('empty');
      onChange(extend ? [...notes, ...added] : added);
      setMessage(ar ? `اتضافت ${added.length} نوتة` : `Added ${added.length} notes`);
    } catch {
      setMessage(ar ? 'ماعرفتش أعمل اللحن، جرب تاني.' : 'Could not make a melody, try again.');
    } finally {
      setBusy(false);
    }
  };

  const button = 'flex-1 min-h-10 px-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-xs font-semibold text-[var(--studio-text-strong)] disabled:opacity-40';

  return (
    <div className="flex flex-col gap-1.5 p-2 rounded-xl border border-[var(--studio-border)]" dir={ar ? 'rtl' : 'ltr'}>
      <span className="text-xs font-bold text-[var(--studio-text-strong)]">{ar ? 'اللحن بالذكاء الاصطناعي' : 'AI Melody'}</span>
      <input
        value={prompt}
        maxLength={500}
        dir="auto"
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={ar ? 'مثلاً: لحن حزين وهادي' : 'e.g. a calm, sad melody'}
        className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2 text-xs text-[var(--studio-text-strong)]"
      />
      <div className="flex gap-1.5">
        <button type="button" className={button} disabled={busy || !prompt.trim()} onClick={() => generate(false)}>
          {ar ? (notes.length ? 'لحن جديد (يبدّل)' : 'لحن جديد') : notes.length ? 'New (replaces)' : 'New melody'}
        </button>
        <button type="button" className={button} disabled={busy || !prompt.trim() || !notes.length || end >= totalBeats} onClick={() => generate(true)}>
          {ar ? 'كمّل' : 'Continue'}
        </button>
      </div>
      {(busy || message) && (
        <span role="status" className="text-[11px] text-[var(--studio-text-muted)]">
          {busy ? (ar ? 'بيألف...' : 'Composing...') : message}
        </span>
      )}
    </div>
  );
};
