import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Folder, Play, Plus, Trash2, Upload } from 'lucide-react';
import { readZip, soundFolder, SOUND_FOLDERS } from '../core/soundZip';
import type { DrumSampleType, Language } from '../core/types';

/** The person's own samples. They stay in this device's storage and are never part of the app. */
type Sound = { id: string; folder: string; name: string };

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('carrasco-my-sounds', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('list', { keyPath: 'id' });
      request.result.createObjectStore('data');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function run<T>(mode: IDBTransactionMode, work: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(['list', 'data'], mode);
    const request = work(t);
    t.oncomplete = () => {
      db.close();
      resolve((request ? request.result : undefined) as T);
    };
    t.onabort = t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

const put = (sound: Sound, blob: Blob) =>
  run('readwrite', (t) => {
    t.objectStore('list').put(sound);
    t.objectStore('data').put(blob, sound.id);
  });

const DRUM_FOLDER: Partial<Record<DrumSampleType, string>> = {
  kick: 'kick', snare: 'snare', clap: 'clap', hihat: 'hat', openhat: 'hat',
  tom: 'tom', rim: 'rim', crash: 'cymbal', perc: 'perc',
};

async function soundFile(sound: Sound) {
  const blob = await run<Blob>('readonly', (t) => t.objectStore('data').get(sound.id));
  const type = /\.ogg$/i.test(sound.name) ? 'audio/ogg' : /\.mp3$/i.test(sound.name) ? 'audio/mpeg' : 'audio/wav';
  // lower-case the extension: some packs use ".Ogg"
  return new File([blob], sound.name.replace(/\.[^.]+$/, (e) => e.toLowerCase()), { type });
}

export const USE_MY_SOUNDS_KEY = 'carrasco-beat-my-sounds';

/** One random sound from "My sounds" for each drum type a beat needs. */
export async function pickMySounds(types: DrumSampleType[]): Promise<Map<DrumSampleType, File>> {
  const picked = new Map<DrumSampleType, File>();
  const all = await run<Sound[]>('readonly', (t) => t.objectStore('list').getAll());
  for (const type of new Set(types)) {
    let pool = all.filter((s) => s.folder === DRUM_FOLDER[type]);
    const open = (s: Sound) => /open|ohat|ohh/i.test(s.name);
    const prefer =
      type === 'openhat' ? pool.filter(open)
      : type === 'hihat' ? pool.filter((s) => !open(s))
      : type === 'crash' ? pool.filter((s) => /crash/i.test(s.name))
      : [];
    if (prefer.length > 0) pool = prefer;
    // a few tries: skip long recordings, which are not one-shot hits
    for (let attempt = 0; attempt < 6 && pool.length > 0; attempt++) {
      const sound = pool[Math.floor(Math.random() * pool.length)];
      const file = await soundFile(sound);
      if (file.size < 250_000) {
        picked.set(type, file);
        break;
      }
    }
  }
  return picked;
}

export const MySounds: React.FC<{ lang: Language; onAdd: (file: File) => Promise<void> }> = ({ lang, onAdd }) => {
  const ar = lang === 'ar';
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [openFolder, setOpenFolder] = useState('');
  const [limit, setLimit] = useState(30);
  const [status, setStatus] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const busy = useRef(false);
  const player = useRef<HTMLAudioElement | null>(null);

  const refresh = () =>
    run<Sound[]>('readonly', (t) => t.objectStore('list').getAll())
      .then((all) => setSounds(all.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))))
      .catch(() => {});

  useEffect(() => {
    void refresh();
    return () => player.current?.pause();
  }, []);

  const add = async (files: File[]) => {
    if (busy.current || files.length === 0) return;
    busy.current = true;
    let saved = 0;
    let failed = 0;
    try {
      for (const file of files) {
        const items = /\.zip$/i.test(file.name)
          ? (await readZip(file)).map((e) => ({ path: e.path, read: e.read }))
          : [{ path: file.name, read: async () => file as Blob }];
        for (let i = 0; i < items.length; i++) {
          const folder = soundFolder(items[i].path);
          if (!folder) continue;
          const name = items[i].path.split('/').pop()!;
          try {
            await put({ id: items[i].path, folder, name }, await items[i].read());
            saved++;
          } catch (error) {
            if ((error as DOMException)?.name === 'QuotaExceededError') throw error;
            failed++;
          }
          if (i % 50 === 0) setStatus(`${ar ? 'بيستورد' : 'Importing'} ${i + 1} / ${items.length}`);
        }
      }
      setStatus(
        (ar ? `اتضاف ${saved} صوت` : `${saved} sounds added`) +
          (failed ? (ar ? `، و${failed} ما اتقراش` : `, ${failed} unreadable`) : '')
      );
    } catch {
      setStatus(ar ? 'الاستيراد وقف: الملف مش سليم أو المساحة خلصت.' : 'Import stopped: bad file or storage full.');
    } finally {
      busy.current = false;
      void refresh();
    }
  };

  const play = async (sound: Sound) => {
    player.current?.pause();
    const url = URL.createObjectURL(await soundFile(sound));
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    player.current = audio;
    void audio.play().catch(() => {});
  };

  const small = 'h-9 w-9 shrink-0 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] flex items-center justify-center text-[var(--studio-text)]';

  return (
    <section data-testid="library-section-my-sounds" className="shrink-0 rounded-xl studio-glass-card p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[var(--studio-text-strong)]">{ar ? 'أصواتي' : 'My sounds'}</h3>
        <label className="h-9 px-3 rounded-lg studio-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
          <Upload className="w-3.5 h-3.5" />
          {ar ? 'استيراد (ZIP أو أصوات)' : 'Import (ZIP or audio)'}
          <input
            type="file"
            multiple
            accept=".zip,application/zip,audio/*,.ogg,.wav,.mp3,.flac"
            className="hidden"
            onChange={(e) => {
              void add(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {status && <p role="status" className="text-[11px] text-[var(--studio-text-muted)]">{status}</p>}

      {SOUND_FOLDERS.map(([id, nameAr, nameEn]) => {
        const items = sounds.filter((s) => s.folder === id);
        if (items.length === 0) return null;
        const isOpen = openFolder === id;
        return (
          <div key={id} className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] overflow-hidden">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => {
                setOpenFolder(isOpen ? '' : id);
                setLimit(30);
              }}
              className="w-full min-h-[44px] px-3 flex items-center gap-2 text-sm font-semibold text-[var(--studio-text-strong)]"
            >
              <Folder className="w-4 h-4 text-[var(--studio-accent)]" />
              <span className="flex-1 text-start">{ar ? nameAr : nameEn}</span>
              <span className="text-[11px] text-[var(--studio-text-muted)]">{items.length}</span>
              <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {isOpen && (
              <div className="px-2 pb-2 space-y-1">
                {items.slice(0, limit).map((sound) => (
                  <div key={sound.id} className="flex items-center gap-1.5">
                    <button type="button" aria-label={ar ? 'استماع' : 'Play'} onClick={() => void play(sound)} className={small}>
                      <Play className="w-3.5 h-3.5" />
                    </button>
                    <span dir="ltr" className="flex-1 min-w-0 truncate text-xs text-[var(--studio-text)]">
                      {sound.name.replace(/\.[^.]+$/, '')}
                    </span>
                    <button
                      type="button"
                      aria-label={ar ? 'ضيفه في Workspace' : 'Add to Workspace'}
                      onClick={async () => {
                        try {
                          await onAdd(await soundFile(sound));
                          setStatus(ar ? `اتضاف في Workspace: ${sound.name}` : `Added: ${sound.name}`);
                        } catch {
                          setStatus(ar ? 'الصوت ده ماقدرتش أضيفه.' : 'Could not add this sound.');
                        }
                      }}
                      className={small}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                {items.length > limit && (
                  <button type="button" onClick={() => setLimit(limit + 60)} className="w-full h-9 text-xs font-semibold text-[var(--studio-accent)]">
                    {ar ? 'اعرض أكتر' : 'Show more'}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {sounds.length > 0 && (
        <button
          type="button"
          onClick={async () => {
            if (confirmClear) {
              await run('readwrite', (t) => {
                t.objectStore('list').clear();
                t.objectStore('data').clear();
              });
              setStatus('');
              void refresh();
            }
            setConfirmClear(!confirmClear);
          }}
          className="h-8 px-2 text-[11px] flex items-center gap-1 text-[var(--studio-rec-text)]"
        >
          <Trash2 className="w-3 h-3" />
          {confirmClear ? (ar ? 'اضغط تاني للتأكيد' : 'Tap again to confirm') : ar ? 'امسح أصواتي' : 'Remove my sounds'}
        </button>
      )}
    </section>
  );
};
