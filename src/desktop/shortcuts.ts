import { useEffect, useRef } from 'react';
import { isDesktopApp } from './apiBase';
import { DRUM_SAMPLER_PADS, DrumPadSpec } from '../core/instruments/registry';

export { DRUM_SAMPLER_PADS };
export type { DrumPadSpec };

export type DesktopShortcutAction =
  | 'toggle-play'
  | 'toggle-record'
  | 'toggle-loop'
  | 'toggle-metronome'
  | 'undo'
  | 'redo'
  | 'save'
  | 'new-project'
  | 'open-projects'
  | 'open-export'
  | 'nav-playlist'
  | 'nav-sequencer'
  | 'nav-pianoroll'
  | 'nav-mixer'
  | 'toggle-shortcuts-help'
  | 'escape';

export interface ShortcutKeyInput {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  targetTag?: string;
  isContentEditable?: boolean;
  defaultPrevented?: boolean;
}

export interface ShortcutClassifyOptions {
  allowLKeyAsNote?: boolean;
}

export function isTextInputTarget(targetTag?: string, isContentEditable?: boolean): boolean {
  const tag = (targetTag ?? '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(isContentEditable);
}

export function isDesktopKeyboardEnvironment(): boolean {
  if (isDesktopApp()) return true;
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    const isTouchOnly = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    if (isTouchOnly) return false;
  }
  return true;
}

export function classifyDesktopShortcut(
  input: ShortcutKeyInput,
  options?: ShortcutClassifyOptions
): DesktopShortcutAction | null {
  if (input.defaultPrevented || input.altKey) return null;

  const isTextField = isTextInputTarget(input.targetTag, input.isContentEditable);
  const tag = (input.targetTag ?? '').toUpperCase();

  if (input.key === 'Escape') {
    return 'escape';
  }

  if (input.repeat) return null;

  const mod = input.ctrlKey || input.metaKey;
  const lowerKey = input.key.toLowerCase();
  const code = input.code ?? '';

  // Help modal (? or F1) works outside text inputs
  if (!mod && !isTextField) {
    if (code === 'F1' || input.key === 'F1' || input.key === '?' || (code === 'Slash' && input.shiftKey)) {
      return 'toggle-shortcuts-help';
    }
  }

  // Workspace navigation function keys (F5/F6/F7/F9)
  if (!mod && !input.shiftKey && !isTextField) {
    if (code === 'F5' || input.key === 'F5') return 'nav-playlist';
    if (code === 'F6' || input.key === 'F6') return 'nav-sequencer';
    if (code === 'F7' || input.key === 'F7') return 'nav-pianoroll';
    if (code === 'F9' || input.key === 'F9') return 'nav-mixer';
  }

  // Ctrl / Cmd shortcuts
  if (mod && !isTextField) {
    if (lowerKey === 'z' || code === 'KeyZ') {
      return input.shiftKey ? 'redo' : 'undo';
    }
    if ((lowerKey === 'y' || code === 'KeyY') && !input.shiftKey) {
      return 'redo';
    }
    if ((lowerKey === 's' || code === 'KeyS') && !input.shiftKey) {
      return 'save';
    }
    if ((lowerKey === 'n' || code === 'KeyN') && !input.shiftKey) {
      return 'new-project';
    }
    if ((lowerKey === 'o' || code === 'KeyO') && !input.shiftKey) {
      return 'open-projects';
    }
    if ((lowerKey === 'e' || code === 'KeyE') && !input.shiftKey) {
      return 'open-export';
    }
  }

  // Transport shortcuts (Space, R, L, M)
  if (!mod && !isTextField) {
    if (
      !input.shiftKey &&
      (code === 'Space' || input.key === ' ') &&
      tag !== 'BUTTON'
    ) {
      return 'toggle-play';
    }
    if (!input.shiftKey && (code === 'KeyR' || lowerKey === 'r')) {
      return 'toggle-record';
    }
    if (!input.shiftKey && (code === 'KeyM' || lowerKey === 'm')) {
      return 'toggle-metronome';
    }
    if (code === 'KeyL' || lowerKey === 'l') {
      if (input.shiftKey || !options?.allowLKeyAsNote) {
        return 'toggle-loop';
      }
    }
  }

  return null;
}

export interface QwertyPianoKeySpec {
  code: string;
  keyLabel: string;
  semitone: number;
  isSharp: boolean;
}

export const QWERTY_PIANO_KEYS: QwertyPianoKeySpec[] = [
  { code: 'KeyA', keyLabel: 'A', semitone: 0, isSharp: false },
  { code: 'KeyW', keyLabel: 'W', semitone: 1, isSharp: true },
  { code: 'KeyS', keyLabel: 'S', semitone: 2, isSharp: false },
  { code: 'KeyE', keyLabel: 'E', semitone: 3, isSharp: true },
  { code: 'KeyD', keyLabel: 'D', semitone: 4, isSharp: false },
  { code: 'KeyF', keyLabel: 'F', semitone: 5, isSharp: false },
  { code: 'KeyT', keyLabel: 'T', semitone: 6, isSharp: true },
  { code: 'KeyG', keyLabel: 'G', semitone: 7, isSharp: false },
  { code: 'KeyY', keyLabel: 'Y', semitone: 8, isSharp: true },
  { code: 'KeyH', keyLabel: 'H', semitone: 9, isSharp: false },
  { code: 'KeyU', keyLabel: 'U', semitone: 10, isSharp: true },
  { code: 'KeyJ', keyLabel: 'J', semitone: 11, isSharp: false },
  { code: 'KeyK', keyLabel: 'K', semitone: 12, isSharp: false },
  { code: 'KeyO', keyLabel: 'O', semitone: 13, isSharp: true },
  { code: 'KeyL', keyLabel: 'L', semitone: 14, isSharp: false },
  { code: 'KeyP', keyLabel: 'P', semitone: 15, isSharp: true },
  { code: 'Semicolon', keyLabel: ';', semitone: 16, isSharp: false },
];

const CODE_TO_PIANO = new Map<string, QwertyPianoKeySpec>(
  QWERTY_PIANO_KEYS.map((spec) => [spec.code, spec])
);
const KEY_TO_PIANO = new Map<string, QwertyPianoKeySpec>(
  QWERTY_PIANO_KEYS.map((spec) => [spec.keyLabel.toLowerCase(), spec])
);

export type QwertyPianoEvent =
  | { type: 'note'; id: string; semitone: number; isSharp: boolean; keyLabel: string }
  | { type: 'octave-down' }
  | { type: 'octave-up' };

export function classifyQwertyPianoKey(
  input: ShortcutKeyInput,
  options?: { allowLKeyAsNote?: boolean }
): QwertyPianoEvent | null {
  if (input.defaultPrevented || input.ctrlKey || input.metaKey || input.altKey || input.shiftKey) {
    return null;
  }
  if (isTextInputTarget(input.targetTag, input.isContentEditable)) {
    return null;
  }

  const code = input.code ?? '';
  const lower = input.key.toLowerCase();

  if (code === 'KeyZ' || lower === 'z') {
    return { type: 'octave-down' };
  }
  if (code === 'KeyX' || lower === 'x') {
    return { type: 'octave-up' };
  }

  const spec = (code && CODE_TO_PIANO.get(code)) || KEY_TO_PIANO.get(lower);
  if (!spec) return null;

  if (spec.code === 'KeyL' && options?.allowLKeyAsNote === false) {
    return null;
  }

  return {
    type: 'note',
    id: spec.code,
    semitone: spec.semitone,
    isSharp: spec.isSharp,
    keyLabel: spec.keyLabel,
  };
}

const CODE_TO_DRUM_PAD = new Map<string, DrumPadSpec>(
  DRUM_SAMPLER_PADS.map((pad) => [pad.code, pad])
);
const KEY_TO_DRUM_PAD = new Map<string, DrumPadSpec>(
  DRUM_SAMPLER_PADS.map((pad) => [pad.keyLabel, pad])
);

export type DrumPadShortcutEvent = {
  type: 'drum-pad';
  id: string;
  pad: DrumPadSpec;
};

export function classifyDrumPadKey(input: ShortcutKeyInput): DrumPadShortcutEvent | null {
  if (input.defaultPrevented || input.ctrlKey || input.metaKey || input.altKey || input.shiftKey) {
    return null;
  }
  if (isTextInputTarget(input.targetTag, input.isContentEditable)) {
    return null;
  }
  const code = input.code ?? '';
  const pad = (code && CODE_TO_DRUM_PAD.get(code)) || KEY_TO_DRUM_PAD.get(input.key);
  if (!pad) return null;
  return { type: 'drum-pad', id: pad.code, pad };
}

export function useDesktopShortcuts(handlers: {
  enabled?: boolean;
  allowLKeyAsNote?: boolean;
  onTogglePlay: () => void;
  onToggleRecord: () => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onNewProject: () => void;
  onOpenProjects: () => void;
  onOpenExport: () => void;
  onNavPlaylist: () => void;
  onNavSequencer: () => void;
  onNavPianoRoll: () => void;
  onNavMixer: () => void;
  onToggleShortcutsHelp: () => void;
  onEscape: () => void;
}): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const active = handlersRef.current.enabled ?? isDesktopKeyboardEnvironment();
    if (!active) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const action = classifyDesktopShortcut(
        {
          key: e.key,
          code: e.code,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          repeat: e.repeat,
          targetTag: target?.tagName,
          isContentEditable: Boolean(target?.isContentEditable),
          defaultPrevented: e.defaultPrevented,
        },
        { allowLKeyAsNote: handlersRef.current.allowLKeyAsNote }
      );

      if (!action) return;

      e.preventDefault();
      switch (action) {
        case 'toggle-play':
          handlersRef.current.onTogglePlay();
          break;
        case 'toggle-record':
          handlersRef.current.onToggleRecord();
          break;
        case 'toggle-loop':
          handlersRef.current.onToggleLoop();
          break;
        case 'toggle-metronome':
          handlersRef.current.onToggleMetronome();
          break;
        case 'undo':
          handlersRef.current.onUndo();
          break;
        case 'redo':
          handlersRef.current.onRedo();
          break;
        case 'save':
          handlersRef.current.onSave();
          break;
        case 'new-project':
          handlersRef.current.onNewProject();
          break;
        case 'open-projects':
          handlersRef.current.onOpenProjects();
          break;
        case 'open-export':
          handlersRef.current.onOpenExport();
          break;
        case 'nav-playlist':
          handlersRef.current.onNavPlaylist();
          break;
        case 'nav-sequencer':
          handlersRef.current.onNavSequencer();
          break;
        case 'nav-pianoroll':
          handlersRef.current.onNavPianoRoll();
          break;
        case 'nav-mixer':
          handlersRef.current.onNavMixer();
          break;
        case 'toggle-shortcuts-help':
          handlersRef.current.onToggleShortcutsHelp();
          break;
        case 'escape':
          handlersRef.current.onEscape();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handlers.enabled]);
}

export function useDesktopQwertyPiano(options: {
  enabled: boolean;
  allowLKeyAsNote: boolean;
  isDrumTrack?: boolean;
  octave: number;
  onOctaveChange: (updater: (prev: number) => number) => void;
  onNoteOn: (keyId: string, midiPitch: number) => void;
  onNoteOff: (keyId: string, midiPitch: number) => void;
  onReleaseAll: () => void;
}): void {
  const optRef = useRef(options);
  optRef.current = options;

  const heldKeysRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (!options.enabled) {
      if (heldKeysRef.current.size > 0) {
        for (const [keyId, pitch] of heldKeysRef.current.entries()) {
          optRef.current.onNoteOff(keyId, pitch);
        }
        heldKeysRef.current.clear();
        optRef.current.onReleaseAll();
      }
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      const keyInput: ShortcutKeyInput = {
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        repeat: e.repeat,
        targetTag: target?.tagName,
        isContentEditable: Boolean(target?.isContentEditable),
        defaultPrevented: e.defaultPrevented,
      };

      if (optRef.current.isDrumTrack) {
        const padEvt = classifyDrumPadKey(keyInput);
        if (padEvt) {
          e.preventDefault();
          if (heldKeysRef.current.has(padEvt.id)) return;
          heldKeysRef.current.set(padEvt.id, padEvt.pad.midiNote);
          optRef.current.onNoteOn(padEvt.id, padEvt.pad.midiNote);
          return;
        }
      }

      const evt = classifyQwertyPianoKey(keyInput, {
        allowLKeyAsNote: optRef.current.allowLKeyAsNote,
      });
      if (!evt) return;

      e.preventDefault();

      if (evt.type === 'octave-down') {
        optRef.current.onOctaveChange((o) => Math.max(1, o - 1));
        return;
      }
      if (evt.type === 'octave-up') {
        optRef.current.onOctaveChange((o) => Math.min(6, o + 1));
        return;
      }

      if (heldKeysRef.current.has(evt.id)) return;
      const midiPitch = Math.max(24, Math.min(108, optRef.current.octave * 12 + evt.semitone));
      heldKeysRef.current.set(evt.id, midiPitch);
      optRef.current.onNoteOn(evt.id, midiPitch);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const code = e.code ?? '';
      const lower = e.key.toLowerCase();
      const padSpec = (code && CODE_TO_DRUM_PAD.get(code)) || KEY_TO_DRUM_PAD.get(e.key);
      const spec = (code && CODE_TO_PIANO.get(code)) || KEY_TO_PIANO.get(lower);
      const id = (padSpec && heldKeysRef.current.has(padSpec.code) ? padSpec.code : undefined) ?? spec?.code;
      if (!id) return;
      const pitch = heldKeysRef.current.get(id);
      if (pitch === undefined) return;
      heldKeysRef.current.delete(id);
      optRef.current.onNoteOff(id, pitch);
    };

    const releaseAll = () => {
      if (heldKeysRef.current.size === 0) return;
      for (const [keyId, pitch] of heldKeysRef.current.entries()) {
        optRef.current.onNoteOff(keyId, pitch);
      }
      heldKeysRef.current.clear();
      optRef.current.onReleaseAll();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', releaseAll);
      releaseAll();
    };
  }, [options.enabled]);
}

