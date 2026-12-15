import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Drum, Piano } from 'lucide-react';
import { CanonicalInstrumentId, Language } from '../../core/types';
import { midiToNoteName } from '../../core/musicTheory';
import { DRUM_SAMPLER_PADS, getInstrumentDefinition } from '../../core/instruments/registry';

interface VirtualKeyboardProps {
  instrumentId: CanonicalInstrumentId;
  lang: Language;
  octave: number;
  onChangeOctave: (updater: (prev: number) => number) => void;
  externalPressedPitches: number[];
  isDrumTrack?: boolean;
  compact?: boolean;
  onLiveNoteOn: (voiceKey: string, midiPitch: number, velocity?: number) => void;
  onLiveNoteOff: (voiceKey: string) => void;
}

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export const VirtualKeyboard: React.FC<VirtualKeyboardProps> = ({
  instrumentId,
  lang,
  octave,
  onChangeOctave,
  externalPressedPitches,
  isDrumTrack = false,
  compact = false,
  onLiveNoteOn,
  onLiveNoteOff,
}) => {
  const def = getInstrumentDefinition(instrumentId);
  const isDrumKit = isDrumTrack || instrumentId === 'drum-kit' || def.synthMethod === 'drum-kit';

  const minOct = Math.max(0, Math.floor(def.minMidi / 12) - 1);
  const maxOct = Math.min(8, Math.floor(def.maxMidi / 12) - 1);
  const safeOct = Math.max(minOct, Math.min(maxOct, octave));

  // Active pointer -> pitch map for full multi-touch polyphony & glissando drag
  const pointerPitchesRef = useRef<Map<number, { voiceKey: string; pitch: number }>>(new Map());
  const [localPressedPitches, setLocalPressedPitches] = useState<number[]>([]);
  const keyboardContainerRef = useRef<HTMLDivElement | null>(null);

  const syncLocalPitches = useCallback(() => {
    const pitches = Array.from(pointerPitchesRef.current.values()).map((v) => v.pitch);
    setLocalPressedPitches(pitches);
  }, []);

  const releasePointer = useCallback(
    (pointerId: number) => {
      const entry = pointerPitchesRef.current.get(pointerId);
      if (!entry) return;
      pointerPitchesRef.current.delete(pointerId);
      onLiveNoteOff(entry.voiceKey);
      syncLocalPitches();
    },
    [onLiveNoteOff, syncLocalPitches]
  );

  // Release all held pointer voices if instrument changes or component unmounts
  useEffect(() => {
    return () => {
      for (const entry of pointerPitchesRef.current.values()) {
        onLiveNoteOff(entry.voiceKey);
      }
      pointerPitchesRef.current.clear();
    };
  }, [instrumentId, onLiveNoteOff]);

  useEffect(() => {
    const handleWindowRelease = (e: PointerEvent) => {
      if (pointerPitchesRef.current.has(e.pointerId)) {
        releasePointer(e.pointerId);
      }
    };
    window.addEventListener('pointerup', handleWindowRelease);
    window.addEventListener('pointercancel', handleWindowRelease);
    return () => {
      window.removeEventListener('pointerup', handleWindowRelease);
      window.removeEventListener('pointercancel', handleWindowRelease);
    };
  }, [releasePointer]);

  // Build visible key span (~15-19 semitones) starting at C of safeOct, clamped to instrument MIDI range and ending on a white key
  const { whiteKeys, blackKeys } = useMemo(() => {
    const baseMidi = Math.max(def.minMidi, Math.min(def.maxMidi - 12, (safeOct + 1) * 12));
    const totalSemitones = compact ? 15 : 19;
    let endMidi = Math.min(def.maxMidi, baseMidi + totalSemitones);
    while (endMidi > baseMidi && BLACK_SEMITONES.has(endMidi % 12)) {
      endMidi -= 1;
    }
    const whites: number[] = [];
    const blacks: { midi: number; leftPercent: number }[] = [];

    for (let m = baseMidi; m <= endMidi; m++) {
      if (!BLACK_SEMITONES.has(m % 12)) {
        whites.push(m);
      }
    }

    const whiteCount = Math.max(1, whites.length);
    for (let m = baseMidi; m <= endMidi; m++) {
      if (BLACK_SEMITONES.has(m % 12)) {
        const leftWhiteIdx = whites.findIndex((w) => w > m) - 1;
        const idx = leftWhiteIdx >= 0 ? leftWhiteIdx : whites.length - 1;
        const leftPercent = ((idx + 0.68) / whiteCount) * 100;
        blacks.push({ midi: m, leftPercent });
      }
    }
    return { whiteKeys: whites, blackKeys: blacks };
  }, [def.minMidi, def.maxMidi, safeOct, compact]);

  const pressedSet = useMemo(
    () => new Set([...externalPressedPitches, ...localPressedPitches]),
    [externalPressedPitches, localPressedPitches]
  );

  const pressKeyForPointer = (pointerId: number, pitch: number, vel = 110) => {
    const prev = pointerPitchesRef.current.get(pointerId);
    if (prev && prev.pitch === pitch) return;
    if (prev) {
      onLiveNoteOff(prev.voiceKey);
    }
    const voiceKey = `vk-${pointerId}-${pitch}`;
    pointerPitchesRef.current.set(pointerId, { voiceKey, pitch });
    onLiveNoteOn(voiceKey, pitch, vel);
    syncLocalPitches();
  };

  const resolveKeyPitchAtPoint = (clientX: number, clientY: number): number | null => {
    if (typeof document === 'undefined') return null;
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const keyBtn = el?.closest('[data-vk-pitch]') as HTMLElement | null;
    if (!keyBtn) return null;
    const raw = keyBtn.dataset.vkPitch;
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) ? num : null;
  };

  if (isDrumKit) {
    return (
      <div className="space-y-2" data-testid="virtual-drum-pads">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-[var(--studio-text-secondary)] flex items-center gap-1.5">
            <Drum className="w-3.5 h-3.5 text-[var(--inst-cat-percussion-text)]" />
            <span>{lang === 'ar' ? 'لوحة إيقاع 8 قنوات (أزرار 1–8)' : '8-Pad Drum Kit (Keys 1–8)'}</span>
          </span>
          <span className="text-[10px] font-mono text-[var(--studio-text-muted)]">
            {lang === 'ar' ? 'Closed Hat يقطع Open Hat' : 'Closed Hat chokes Open Hat'}
          </span>
        </div>

        <div className={`grid ${compact ? 'grid-cols-4' : 'grid-cols-2 sm:grid-cols-4'} gap-1.5`}>
          {DRUM_SAMPLER_PADS.map((pad) => {
            const active = pressedSet.has(pad.midiNote);
            return (
              <button
                key={pad.code}
                type="button"
                data-pad-key={pad.keyLabel}
                data-vk-pitch={pad.midiNote}
                data-active={active ? 'true' : undefined}
                style={{ touchAction: 'none' }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  pressKeyForPointer(e.pointerId, pad.midiNote, 118);
                }}
                onPointerUp={(e) => releasePointer(e.pointerId)}
                onPointerCancel={(e) => releasePointer(e.pointerId)}
                className={`${compact ? 'h-12' : 'h-14'} rounded-lg border px-2.5 flex items-center justify-between text-start transition-transform select-none ${
                  active
                    ? 'border-[var(--inst-cat-percussion)] bg-[var(--inst-cat-percussion-tint)] text-[var(--studio-text-strong)] scale-[0.97]'
                    : 'border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] text-[var(--studio-text-strong)] hover:border-[var(--inst-cat-percussion-border)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">
                    {lang === 'ar' ? pad.labelAr : pad.label}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-[var(--studio-text-muted)]">
                    MIDI {pad.midiNote}
                  </div>
                </div>
                <kbd className="px-1.5 py-0.5 rounded border border-[var(--inst-border)] bg-[var(--inst-surface)] text-[10px] font-mono text-[var(--studio-text-secondary)] shrink-0">
                  {pad.keyLabel}
                </kbd>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid="virtual-keyboard">
      {/* Header + Octave Controls */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-[var(--studio-text-secondary)] flex items-center gap-1.5">
          <Piano className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
          <span>{lang === 'ar' ? 'كيبورد العزف المباشر' : 'Playable Keyboard'}</span>
          <span className="text-[10px] font-mono tabular-nums text-[var(--studio-text-muted)]">
            ({midiToNoteName(def.minMidi)}–{midiToNoteName(def.maxMidi)})
          </span>
        </span>

        <div className="flex items-center gap-1" dir="ltr">
          <button
            type="button"
            data-testid="vk-oct-down"
            disabled={safeOct <= minOct}
            onClick={() => onChangeOctave((prev) => Math.max(minOct, prev - 1))}
            aria-label={lang === 'ar' ? 'خفض الأوكتاف' : 'Octave Down'}
            className="h-8 px-2 rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] hover:bg-[var(--inst-surface-elevated)] disabled:opacity-40 text-[11px] font-mono text-[var(--studio-text-strong)] inline-flex items-center gap-0.5"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Oct -</span>
          </button>
          <span
            data-testid="vk-octave-label"
            className="min-w-[38px] text-center text-xs font-mono font-bold tabular-nums text-[var(--studio-teal-text)]"
          >
            C{safeOct}
          </span>
          <button
            type="button"
            data-testid="vk-oct-up"
            disabled={safeOct >= maxOct}
            onClick={() => onChangeOctave((prev) => Math.min(maxOct, prev + 1))}
            aria-label={lang === 'ar' ? 'رفع الأوكتاف' : 'Octave Up'}
            className="h-8 px-2 rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] hover:bg-[var(--inst-surface-elevated)] disabled:opacity-40 text-[11px] font-mono text-[var(--studio-text-strong)] inline-flex items-center gap-0.5"
          >
            <span>Oct +</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Piano Surface (Always LTR musically, touch-action: none for multi-touch chords & glissando) */}
      <div
        ref={keyboardContainerRef}
        dir="ltr"
        style={{ touchAction: 'none' }}
        onPointerMove={(e) => {
          if (!pointerPitchesRef.current.has(e.pointerId)) return;
          const nextPitch = resolveKeyPitchAtPoint(e.clientX, e.clientY);
          if (nextPitch !== null) {
            pressKeyForPointer(e.pointerId, nextPitch, 108);
          }
        }}
        className={`relative w-full ${compact ? 'h-24' : 'h-28 sm:h-32'} select-none rounded-xl overflow-hidden border border-[var(--inst-key-border)] bg-[var(--inst-surface-subtle)]`}
      >
        {/* White Keys */}
        <div className="flex w-full h-full">
          {whiteKeys.map((midi) => {
            const active = pressedSet.has(midi);
            const label = midiToNoteName(midi);
            const isC = midi % 12 === 0;
            return (
              <button
                key={midi}
                type="button"
                data-vk-pitch={midi}
                data-active={active ? 'true' : undefined}
                aria-label={label}
                onPointerDown={(e) => {
                  e.preventDefault();
                  pressKeyForPointer(e.pointerId, midi, 110);
                }}
                onPointerUp={(e) => releasePointer(e.pointerId)}
                onPointerCancel={(e) => releasePointer(e.pointerId)}
                className="relative flex-1 h-full border-r last:border-r-0 border-[var(--inst-key-border)] flex flex-col items-center justify-end pb-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--studio-accent-ring)]"
                style={{
                  backgroundColor: active ? 'var(--inst-key-white-pressed)' : 'var(--inst-key-white)',
                  color: 'var(--inst-key-white-text)',
                }}
              >
                <span className={`text-[9px] font-mono tabular-nums ${isC ? 'font-bold' : 'opacity-70'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Black Keys Overlay */}
        {blackKeys.map(({ midi, leftPercent }) => {
          const active = pressedSet.has(midi);
          const label = midiToNoteName(midi);
          const blackWidthPct = (100 / Math.max(1, whiteKeys.length)) * 0.64;
          return (
            <button
              key={midi}
              type="button"
              data-vk-pitch={midi}
              data-active={active ? 'true' : undefined}
              aria-label={label}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                pressKeyForPointer(e.pointerId, midi, 112);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                releasePointer(e.pointerId);
              }}
              onPointerCancel={(e) => {
                e.stopPropagation();
                releasePointer(e.pointerId);
              }}
              className="absolute top-0 h-[62%] rounded-b-md border border-[var(--inst-key-border)] z-10 flex flex-col items-center justify-end pb-1 shadow-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-accent-ring)]"
              style={{
                left: `${leftPercent}%`,
                width: `${blackWidthPct}%`,
                backgroundColor: active ? 'var(--inst-key-black-pressed)' : 'var(--inst-key-black)',
                color: 'var(--inst-key-black-text)',
              }}
            >
              <span className="text-[8px] font-mono opacity-75">{label.replace(/\d+$/, '')}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
