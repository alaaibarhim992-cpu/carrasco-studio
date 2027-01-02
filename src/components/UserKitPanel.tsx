import React, { useEffect, useState } from 'react';
import { Language } from '../core/types';
import { KIT_PIECES, KitPiece, isUserKitEnabled, loadUserKit, removeUserSound, setUserKitEnabled, setUserSound, userKitName, userKitSample } from '../core/userKit';

const LABELS: Record<KitPiece, [string, string]> = {
  kick: ['Kick', 'كيك / دوم'], snare: ['Snare', 'سنير / تك'], hihat: ['Hi-hat', 'هاي هات'], openhat: ['Open hat', 'هاي هات مفتوح'],
  clap: ['Clap', 'تصفيق'], tom: ['Tom', 'توم'], rim: ['Rim', 'ريم / كا'], crash: ['Crash', 'كراش'], '808': ['808', '808'], perc: ['Perc', 'إيقاع إضافي'],
};

let previewContext: AudioContext | null = null;

function preview(piece: KitPiece) {
  const buffer = userKitSample(piece);
  if (!buffer) return;
  previewContext ??= new AudioContext();
  void previewContext.resume();
  const source = previewContext.createBufferSource();
  source.buffer = buffer;
  source.connect(previewContext.destination);
  source.start();
}

export const UserKitPanel: React.FC<{ lang: Language }> = ({ lang }) => {
  const ar = lang === 'ar';
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);

  useEffect(() => {
    void loadUserKit().then(refresh);
  }, []);

  const choose = async (piece: KitPiece, file?: File) => {
    if (!file) return;
    setMessage('');
    try {
      await setUserSound(piece, file.name, await file.arrayBuffer());
      refresh();
    } catch (error) {
      setMessage(
        error instanceof Error && error.message === 'too-big'
          ? ar ? 'الملف أكبر من 6 ميجا.' : 'The file is over 6 MB.'
          : ar ? 'ماقدرتش أقرأ أو أحفظ الملف ده.' : 'Could not read or save that file.'
      );
    }
  };

  const button = 'min-h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-xs font-semibold text-[var(--studio-text-strong)]';

  return (
    <div dir={ar ? 'rtl' : 'ltr'} className="shrink-0 border-b border-[var(--studio-border)] px-2 py-1">
      <button type="button" className={button} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {ar ? 'الدرام كيت بتاعي' : 'My drum kit'} {open ? '▲' : '▼'}
      </button>
      {open && (
        <div className="max-h-[45vh] overflow-y-auto flex flex-col gap-1.5 py-1.5">
          <label className="flex items-center gap-2 text-xs text-[var(--studio-text-strong)]">
            <input type="checkbox" checked={isUserKitEnabled()} onChange={(e) => { setUserKitEnabled(e.target.checked); refresh(); }} />
            {ar ? 'استخدم أصواتي بدل أصوات التطبيق' : 'Use my sounds instead of the built-in ones'}
          </label>
          {message && <span role="alert" className="text-xs text-red-400">{message}</span>}
          {KIT_PIECES.map((piece) => (
            <div key={piece} className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-xs text-[var(--studio-text-strong)]">{LABELS[piece][ar ? 1 : 0]}</span>
              <span className="flex-1 min-w-0 truncate text-[11px] text-[var(--studio-text-muted)]" dir="ltr">{userKitName(piece) ?? '—'}</span>
              <label className={`${button} flex items-center cursor-pointer`}>
                {ar ? 'اختار' : 'Choose'}
                <input type="file" accept="audio/*,.wav,.ogg,.mp3" className="sr-only" onChange={(e) => { void choose(piece, e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {userKitSample(piece) && (
                <>
                  <button type="button" className={button} aria-label={ar ? 'سماع' : 'Play'} onClick={() => preview(piece)}>▶</button>
                  <button type="button" className={button} aria-label={ar ? 'مسح' : 'Remove'} onClick={() => void removeUserSound(piece).then(refresh)}>✕</button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
