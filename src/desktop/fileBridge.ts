import { useEffect, useRef } from 'react';
import { isDesktopApp } from './apiBase';

export type DroppedFileKind = 'audio' | 'midi' | 'project-bundle' | 'unsupported';

const AUDIO_EXTS = new Set(['wav', 'mp3', 'm4a', 'ogg', 'flac']);
const MIDI_EXTS = new Set(['mid', 'midi']);

export function classifyDroppedFilename(filename: string): DroppedFileKind {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.carrasco.json') || lower.endsWith('.carrasco')) {
    return 'project-bundle';
  }
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return 'unsupported';
  const ext = lower.slice(dot + 1);
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (MIDI_EXTS.has(ext)) return 'midi';
  return 'unsupported';
}

interface TauriDialogModule {
  open?: (opts: Record<string, unknown>) => Promise<string | string[] | null>;
  save?: (opts: Record<string, unknown>) => Promise<string | null>;
}

interface TauriCoreModule {
  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

interface TauriFsModule {
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
}

function getTauriBridge(): {
  core?: TauriCoreModule;
  dialog?: TauriDialogModule;
  fs?: TauriFsModule;
} | null {
  if (!isDesktopApp() || typeof window === 'undefined') return null;
  const w = window as unknown as {
    __TAURI__?: {
      core?: TauriCoreModule;
      dialog?: TauriDialogModule;
      fs?: TauriFsModule;
    };
  };
  return w.__TAURI__ ?? null;
}

function guessMimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.mid') || lower.endsWith('.midi')) return 'audio/midi';
  if (lower.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

function fileFromBytes(bytes: number[] | Uint8Array, pathOrName: string): File {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const copy = new Uint8Array(u8.length);
  copy.set(u8);
  const name = pathOrName.split(/[/\\]/).pop() || 'studio-file';
  return new File([copy.buffer], name, { type: guessMimeFromName(name) });
}

// Must call input.click() synchronously so the tap still counts as a user gesture.
function pickWithFileInput(extensions: string[], multiple?: boolean): Promise<File[]> {
  if (typeof document === 'undefined') return Promise.resolve([]);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = Boolean(multiple);
    if (extensions.includes('wav')) input.accept = 'audio/*';
    else if (extensions.includes('mid')) input.accept = '.mid,.midi';
    input.style.display = 'none';
    const done = (files: File[]) => {
      input.remove();
      resolve(files);
    };
    input.onchange = () => done(Array.from(input.files ?? []));
    input.oncancel = () => done([]);
    document.body.appendChild(input);
    input.click();
  });
}

export async function openDesktopFiles(options: {
  title: string;
  filterName: string;
  extensions: string[];
  multiple?: boolean;
}): Promise<File[]> {
  const bridge = getTauriBridge();
  if (!bridge?.dialog?.open || !bridge?.core?.invoke) {
    // No native dialog (Android APK, or Tauri without withGlobalTauri):
    // use the standard file picker. Callers that pass no `extensions`
    // keep their own <input> fallback.
    return options.extensions ? pickWithFileInput(options.extensions, options.multiple) : [];
  }

  try {
    const selected = await bridge.dialog.open({
      title: options.title,
      multiple: Boolean(options.multiple),
      filters: [{ name: options.filterName, extensions: options.extensions }],
    });
    if (!selected) return [];
    const paths = Array.isArray(selected) ? selected : [selected];
    const files: File[] = [];
    for (const p of paths) {
      const data = await bridge.core.invoke<number[]>('read_studio_file', { path: p });
      files.push(fileFromBytes(data, p));
    }
    return files;
  } catch {
    return [];
  }
}

type Progress = (fraction: number) => void;

/**
 * Writes a big file a piece at a time through one open handle. Sending a whole
 * WAV across to Android in one go can fail and leave an empty file.
 */
async function writeInChunks(path: string, bytes: Uint8Array, onProgress?: Progress): Promise<void> {
  const { open } = await import('@tauri-apps/plugin-fs');
  const file = await open(path, { write: true, create: true, truncate: true });
  try {
    const chunk = 512 * 1024;
    let pos = 0;
    while (pos < bytes.length) {
      const written = await file.write(bytes.subarray(pos, pos + chunk));
      if (written <= 0) throw new Error('Could not write the file (is the storage full?)');
      pos += written;
      onProgress?.(Math.min(1, pos / bytes.length));
    }
  } finally {
    await file.close();
  }
}

export async function saveDesktopFile(options: {
  onProgress?: Progress;
  bytes: Uint8Array;
  defaultFilename: string;
  filterName: string;
  extensions: string[];
  mime: string;
  dialogTitle: string;
}): Promise<'saved' | 'cancelled'> {
  let save = getTauriBridge()?.dialog?.save;
  // The packaged apps don't expose window.__TAURI__, so load the plugins directly.
  // (A plain <a download> saves nothing inside the Android WebView.)
  if (!save && isDesktopApp()) {
    const dialog = await import('@tauri-apps/plugin-dialog');
    save = dialog.save as NonNullable<typeof save>;
  }
  if (save) {
    // The system "save as" screen: this is where the person picks the folder.
    const targetPath = await save({
      title: options.dialogTitle,
      defaultPath: options.defaultFilename,
      filters: [{ name: options.filterName, extensions: options.extensions }],
    });
    if (!targetPath) return 'cancelled';
    await writeInChunks(targetPath, options.bytes, options.onProgress);
    return 'saved';
  }

  if (typeof document === 'undefined') return 'cancelled';
  const copy = new Uint8Array(options.bytes.length);
  copy.set(options.bytes);
  const blob = new Blob([copy.buffer], { type: options.mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = options.defaultFilename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'saved';
}

export async function saveDesktopStemsFolder(
  stems: Array<{ filename: string; bytes: Uint8Array }>,
  onProgress?: Progress
): Promise<'saved' | 'cancelled'> {
  if (stems.length === 0) return 'cancelled';
  const bridge = getTauriBridge();
  if (bridge?.dialog?.open) {
    try {
      const dir = await bridge.dialog.open({
        title: 'Choose Folder for Track Stems',
        directory: true,
        multiple: false,
      });
      if (!dir || Array.isArray(dir)) return 'cancelled';
      const sep = dir.includes('\\') ? '\\' : '/';
      for (const [i, stem] of stems.entries()) {
        await writeInChunks(`${dir.replace(/[/\\]+$/, '')}${sep}${stem.filename}`, stem.bytes, (f) =>
          onProgress?.((i + f) / stems.length)
        );
      }
      return 'saved';
    } catch (error) {
      throw error;
    }
  }

  // Android has no folder picker: each track gets its own "save as" screen.
  for (const [i, stem] of stems.entries()) {
    const result = await saveDesktopFile({
      onProgress: (f) => onProgress?.((i + f) / stems.length),
      bytes: stem.bytes,
      defaultFilename: stem.filename,
      filterName: 'WAV Audio',
      extensions: ['wav'],
      mime: 'audio/wav',
      dialogTitle: `Save ${stem.filename}`,
    });
    if (result === 'cancelled') return 'cancelled';
  }
  return 'saved';
}

export function useDesktopFileDrop(handlers: {
  onAudioFile: (file: File) => Promise<void> | void;
  onMidiFile: (file: File) => Promise<void> | void;
  onProjectBundleFile: (file: File) => Promise<void> | void;
  onError?: (msg: string) => void;
}): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const dispatchFile = async (file: File) => {
      const kind = classifyDroppedFilename(file.name);
      try {
        if (kind === 'audio') await ref.current.onAudioFile(file);
        else if (kind === 'midi') await ref.current.onMidiFile(file);
        else if (kind === 'project-bundle') await ref.current.onProjectBundleFile(file);
        else ref.current.onError?.(`Unsupported file type: ${file.name}`);
      } catch (err) {
        ref.current.onError?.(err instanceof Error ? err.message : 'Failed to import dropped file');
      }
    };

    const handleDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };

    const handleDrop = (e: DragEvent) => {
      if (e.defaultPrevented) return;
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      e.preventDefault();
      for (const f of files) {
        void dispatchFile(f);
      }
    };

    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, []);
}
