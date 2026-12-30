import React, { useEffect, useState } from 'react';
import { Music, Sparkles } from 'lucide-react';
import { resolveApiUrl } from '../desktop/apiBase';
import type { Language } from '../core/types';

type Song = { url: string; file: File; lyrics: string };
type Status = { busy: boolean; song: Song | null; error: string; remaining: number | null };

// Kept outside the component so leaving the screen never throws away a paid song.
let status: Status = { busy: false, song: null, error: '', remaining: null };
let listener: ((s: Status) => void) | null = null;
const update = (patch: Partial<Status>) => {
  status = { ...status, ...patch };
  listener?.(status);
};

function readSong(data: any): Song {
  let audio: { data: string; mime_type?: string } | undefined = data?.output_audio;
  const text: string[] = [];
  for (const step of data?.steps ?? []) {
    if (step.type !== 'model_output') continue;
    for (const block of step.content ?? []) {
      if (block.type === 'audio') audio = block;
      else if (block.type === 'text') text.push(block.text);
    }
  }
  if (!audio?.data) throw new Error('empty');
  const binary = atob(audio.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const type = audio.mime_type || 'audio/mpeg';
  const file = new File([bytes], `AI Song ${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.mp3`, { type });
  return { url: URL.createObjectURL(file), file, lyrics: text.join('\n') };
}

function errorText(body: any, ar: boolean): string {
  if (body?.code === 'daily_limit') return ar ? 'خلصت أغاني النهارده. جرّب بكرة.' : 'Daily song limit reached. Try again tomorrow.';
  if (body?.code === 'invalid_key') return ar ? 'مفتاح Gemini مش متسجل على السيرفر.' : 'The Gemini key is not set on the server.';
  if (body?.status === 429 || body?.status === 403)
    return ar ? 'جوجل رفضت الطلب: توليد الأغاني محتاج تفعيل الدفع (Billing) على المفتاح.' : 'Google refused: song generation needs billing enabled on the key.';
  if (body?.code === 'google' && /safety|block|copyright|recitation/i.test(body.error ?? ''))
    return ar ? 'جوجل رفضت الكلمات أو الوصف. ماينفعش كلمات أغاني لناس تانية أو صوت مغني معين.' : 'Google blocked these lyrics or style (no copyrighted lyrics or named singers).';
  return ar ? 'ماقدرتش أولّد الأغنية. جرّب تاني بعد شوية.' : 'Could not generate the song. Try again later.';
}

async function generate(prompt: string, length: 'full' | 'clip', ar: boolean) {
  update({ busy: true, error: '' });
  try {
    const res = await fetch(resolveApiUrl('/api/ai/song'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, length }),
      signal: AbortSignal.timeout(300_000),
    });
    const data = await res.json();
    if (!res.ok) {
      update({ error: errorText(data, ar), remaining: data?.remaining ?? status.remaining });
      return;
    }
    const left = res.headers.get('X-Songs-Remaining');
    if (status.song) URL.revokeObjectURL(status.song.url);
    update({ song: readSong(data), remaining: left === null ? status.remaining : Number(left) });
  } catch {
    update({ error: errorText(null, ar) });
  } finally {
    update({ busy: false });
  }
}

export const SongStudio: React.FC<{ lang: Language; onAddToProject?: (file: File) => Promise<void> | void }> = ({
  lang,
  onAddToProject,
}) => {
  const ar = lang === 'ar';
  const [state, setState] = useState(status);
  const [vocals, setVocals] = useState(true);
  const [length, setLength] = useState<'full' | 'clip'>('full');
  const [style, setStyle] = useState('');
  const [lyrics, setLyrics] = useState('');
  const [added, setAdded] = useState('');

  useEffect(() => {
    listener = setState;
    setState(status);
    return () => {
      listener = null;
    };
  }, []);

  useEffect(() => {
    fetch(resolveApiUrl('/api/ai/song'))
      .then((r) => r.json())
      .then((d) => typeof d?.remaining === 'number' && update({ remaining: d.remaining }))
      .catch(() => {});
  }, []);

  const submit = () => {
    const base = style.trim() || (ar ? 'راب مصري عصري' : 'modern hip hop');
    const words = lyrics.trim();
    const prompt = !vocals
      ? `${base}. Instrumental only, no vocals.`
      : words
        ? `Create a song with vocals. Style: ${base}. Sing exactly these lyrics in their original language and dialect:\n\n${words}`
        : `Create a song with vocals. Style: ${base}. Write the lyrics in ${ar ? 'Egyptian Arabic' : 'English'}.`;
    void generate(prompt, length, ar);
  };

  const field =
    'w-full rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 py-2 text-xs text-[var(--studio-text-strong)]';
  const choice = (active: boolean) =>
    `h-9 rounded-lg border text-xs font-semibold ${
      active ? 'studio-btn-primary border-transparent' : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)] text-[var(--studio-text)]'
    }`;

  return (
    <div className="rounded-xl border border-[var(--studio-accent-border)] bg-[var(--studio-surface)] studio-hw-card p-2.5 space-y-2">
      <div className="min-h-[36px] flex items-center justify-between gap-2 text-sm font-bold text-[var(--studio-text-strong)]">
        <span className="flex items-center gap-2">
          <Music className="w-4 h-4" />
          {ar ? 'أغنية كاملة بالذكاء الاصطناعي' : 'AI full song'}
        </span>
        {state.busy && (
          <span className="text-[11px] font-medium text-[var(--studio-text-muted)]">{ar ? 'بيولّد...' : 'Working...'}</span>
        )}
      </div>

      <>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" aria-pressed={vocals} onClick={() => setVocals(true)} className={choice(vocals)}>
              {ar ? 'غنا بالمزيكا' : 'With vocals'}
            </button>
            <button type="button" aria-pressed={!vocals} onClick={() => setVocals(false)} className={choice(!vocals)}>
              {ar ? 'مزيكا بس' : 'Music only'}
            </button>
            <button type="button" aria-pressed={length === 'full'} onClick={() => setLength('full')} className={choice(length === 'full')}>
              {ar ? 'أغنية كاملة' : 'Full song'}
            </button>
            <button type="button" aria-pressed={length === 'clip'} onClick={() => setLength('clip')} className={choice(length === 'clip')}>
              {ar ? '30 ثانية' : '30 seconds'}
            </button>
          </div>
          <input
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            maxLength={500}
            placeholder={ar ? 'الستايل: تراب مصري حزين، صوت راجل...' : 'Style: dark trap, male voice...'}
            className={field}
          />
          {vocals && (
            <textarea
              value={lyrics}
              onChange={(e) => setLyrics(e.target.value)}
              maxLength={5000}
              rows={6}
              dir="auto"
              placeholder={ar ? 'اكتب كلماتك هنا، أو سيبها فاضية وهو يألف' : 'Your lyrics, or leave empty to have them written'}
              className={field}
            />
          )}
          <button
            type="button"
            disabled={state.busy || state.remaining === 0}
            onClick={submit}
            className="w-full min-h-[44px] rounded-lg studio-btn-primary text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            {state.busy ? (ar ? 'استنى دقيقة أو أكتر...' : 'This takes a minute or more...') : ar ? 'اعمل الأغنية' : 'Generate'}
          </button>
          {state.remaining !== null && (
            <p className="text-[11px] text-center text-[var(--studio-text-muted)]">
              {ar ? `فاضل النهارده: ${state.remaining}` : `Left today: ${state.remaining}`}
            </p>
          )}
          {state.error && <p role="alert" className="text-xs text-red-400">{state.error}</p>}
          {state.song && (
            <div className="space-y-1.5">
              <audio controls src={state.song.url} className="w-full" />
              {onAddToProject && (
                <button
                  type="button"
                  disabled={added === state.song.url}
                  onClick={async () => {
                    const song = state.song!;
                    try {
                      await onAddToProject(song.file);
                      setAdded(song.url);
                    } catch {
                      // the app already shows why the import failed
                    }
                  }}
                  className={`w-full ${choice(false)}`}
                >
                  {added === state.song.url ? (ar ? 'اتضافت ✓' : 'Added ✓') : ar ? 'ضيفها في Workspace' : 'Add to Workspace'}
                </button>
              )}
              {state.song.lyrics && (
                <pre dir="auto" className="max-h-40 overflow-y-auto whitespace-pre-wrap text-[11px] text-[var(--studio-text-muted)]">
                  {state.song.lyrics}
                </pre>
              )}
            </div>
          )}
      </>
    </div>
  );
};
