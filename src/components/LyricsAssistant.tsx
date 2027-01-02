import React, { useState } from 'react';
import { Language } from '../core/types';
import { resolveApiUrl } from '../desktop/apiBase';

const DRAFT_KEY = 'carrasco-lyrics-draft';

function readDraft(): string {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? '';
  } catch {
    return '';
  }
}

export const LyricsAssistant: React.FC<{ lang: Language }> = ({ lang }) => {
  const ar = lang === 'ar';
  const [text, setText] = useState('');
  const [dialect, setDialect] = useState('egyptian');
  const [style, setStyle] = useState('');
  const [draft, setDraft] = useState(readDraft);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const saveDraft = (value: string) => {
    setDraft(value);
    try {
      localStorage.setItem(DRAFT_KEY, value);
    } catch {
      // storage can be full or blocked; the text stays on screen
    }
  };

  const ask = async (mode: 'write' | 'rhyme' | 'continue') => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(resolveApiUrl('/api/ai/lyrics'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, text: text.trim(), dialect, style }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.text) throw new Error(String(res.status));
      setResult(data.text);
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setError(
        code === '404'
          ? ar ? 'السيرفر لسه ماتحدّثش.' : 'The server has not been updated yet.'
          : code === '429'
          ? ar ? 'طلبات كتير، استنى شوية.' : 'Too many requests, wait a moment.'
          : ar ? 'ماقدرتش أوصل للمساعد. اتأكد من النت وجرب تاني.' : 'Could not reach the assistant. Check your connection.'
      );
    } finally {
      setBusy(false);
    }
  };

  const field = 'w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2.5 text-sm text-[var(--studio-text-strong)]';
  const button = 'min-h-11 px-4 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-sm font-semibold text-[var(--studio-text-strong)] disabled:opacity-40';

  return (
    <div className="mx-auto max-w-2xl flex flex-col gap-2.5" dir={ar ? 'rtl' : 'ltr'}>
      <h2 className="text-base font-bold text-[var(--studio-text-strong)]">{ar ? 'مساعد الكلمات والقوافي' : 'Lyrics & Rhyme Assistant'}</h2>
      <textarea className={field} rows={3} maxLength={3000} dir="auto" value={text} onChange={(e) => setText(e.target.value)}
        placeholder={ar ? 'اكتب فكرة الأغنية، أو كلمة عايز قافيتها، أو سطر نكمله' : 'A song idea, a word to rhyme, or a line to continue'} />
      <div className="flex gap-2">
        <select className={field} value={dialect} onChange={(e) => setDialect(e.target.value)}>
          <option value="egyptian">{ar ? 'مصري' : 'Egyptian Arabic'}</option>
          <option value="fusha">{ar ? 'فصحى' : 'Standard Arabic'}</option>
          <option value="english">English</option>
        </select>
        <input className={field} value={style} onChange={(e) => setStyle(e.target.value)}
          placeholder={ar ? 'النوع: راب، مهرجانات، رومانسي' : 'Style: rap, pop, romantic'} />
      </div>
      <div className="flex flex-wrap gap-2">
        {([['write', 'اكتب مقطع', 'Write'], ['rhyme', 'هات قوافي', 'Rhymes'], ['continue', 'كمّل', 'Continue']] as const).map(([mode, a, en]) => (
          <button key={mode} type="button" className={button} disabled={busy || !text.trim()} onClick={() => ask(mode)}>
            {ar ? a : en}
          </button>
        ))}
        {busy && <span className="self-center text-sm text-[var(--studio-text-muted)]">{ar ? 'بيكتب...' : 'Writing...'}</span>}
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {result && (
        <div className={field}>
          <p className="whitespace-pre-wrap leading-7" dir="auto">{result}</p>
          <button type="button" className={`${button} mt-2`} onClick={() => saveDraft(draft ? `${draft}\n\n${result}` : result)}>
            {ar ? 'ضيف لكلماتي' : 'Add to my lyrics'}
          </button>
        </div>
      )}
      <label className="text-sm font-semibold text-[var(--studio-text-secondary)]">{ar ? 'كلماتي (بتتحفظ على الجهاز)' : 'My lyrics (saved on this device)'}</label>
      <textarea className={field} rows={8} dir="auto" value={draft} onChange={(e) => saveDraft(e.target.value)} />
    </div>
  );
};
