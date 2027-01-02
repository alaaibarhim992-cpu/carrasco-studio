// The person's own drum sounds. They stay in this device's storage and replace the built-in drum voices.
export const KIT_PIECES = ['kick', 'snare', 'hihat', 'openhat', 'clap', 'tom', 'rim', 'crash', '808', 'perc'] as const;
export type KitPiece = (typeof KIT_PIECES)[number];

const DB = 'carrasco-user-kit';
const STORE = 'sounds';
const OFF_KEY = 'carrasco-user-kit-off';
export const MAX_SOUND_BYTES = 6 * 1024 * 1024;

const buffers = new Map<string, AudioBuffer>();
const names = new Map<string, string>();
let enabled = true;

export const isUserKitEnabled = () => enabled;
export const userKitName = (piece: string) => names.get(piece);
export const userKitBuffer = (piece: string): AudioBuffer | undefined => (enabled ? buffers.get(piece) : undefined);
export const userKitSample = (piece: string) => buffers.get(piece);

export function setUserKitEnabled(value: boolean): void {
  enabled = value;
  try {
    localStorage.setItem(OFF_KEY, value ? '' : '1');
  } catch {
    // the choice then lasts until the app closes
  }
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = work(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

const decode = (data: ArrayBuffer) => new OfflineAudioContext(2, 1, 44100).decodeAudioData(data.slice(0));

export async function setUserSound(piece: KitPiece, name: string, data: ArrayBuffer): Promise<void> {
  if (data.byteLength > MAX_SOUND_BYTES) throw new Error('too-big');
  const buffer = await decode(data);
  await run('readwrite', (s) => s.put({ name, data }, piece));
  buffers.set(piece, buffer);
  names.set(piece, name);
}

export async function removeUserSound(piece: KitPiece): Promise<void> {
  await run('readwrite', (s) => s.delete(piece));
  buffers.delete(piece);
  names.delete(piece);
}

let loading: Promise<void> | null = null;

export function loadUserKit(): Promise<void> {
  loading ??= (async () => {
    if (typeof indexedDB === 'undefined') return;
    try {
      enabled = localStorage.getItem(OFF_KEY) !== '1';
    } catch {
      enabled = true;
    }
    for (const piece of KIT_PIECES) {
      try {
        const saved = await run<any>('readonly', (s) => s.get(piece));
        if (!saved) continue;
        buffers.set(piece, await decode(saved.data));
        names.set(piece, saved.name);
      } catch {
        // one unreadable sound must not block the others
      }
    }
  })();
  return loading;
}

// Load at startup so playback and export use the sounds before the sequencer is opened.
void loadUserKit();
