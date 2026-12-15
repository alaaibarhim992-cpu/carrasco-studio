import { useEffect, useRef } from 'react';
import { audioEngine } from '../core/audioEngine';
import { Track } from '../core/types';

export function parseMidiNoteOn(bytes: Uint8Array): { pitch: number; velocity: number } | null {
  if (!bytes || bytes.length < 3) return null;
  const status = bytes[0] & 0xf0;
  const pitch = bytes[1] & 0x7f;
  const velocity = bytes[2] & 0x7f;
  if (status === 0x90 && velocity > 0) {
    return { pitch, velocity };
  }
  return null;
}

export function useDesktopExternalMidi(selectedTrack: Track | undefined): void {
  const trackRef = useRef<Track | undefined>(selectedTrack);
  trackRef.current = selectedTrack;

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    type MidiInputLike = { onmidimessage: ((event: { data: Uint8Array | null }) => void) | null };
    const nav = navigator as Navigator & {
      requestMIDIAccess?: () => Promise<{
        inputs: { values?: () => IterableIterator<MidiInputLike> } | Iterable<MidiInputLike>;
      }>;
    };
    if (typeof nav.requestMIDIAccess !== 'function') return;

    let cancelled = false;
    const attached: MidiInputLike[] = [];

    nav
      .requestMIDIAccess()
      .then((access) => {
        if (cancelled) return;
        const inputsObj = access.inputs as { values?: () => IterableIterator<MidiInputLike> };
        const iter: Iterable<MidiInputLike> =
          typeof inputsObj.values === 'function'
            ? inputsObj.values()
            : (access.inputs as Iterable<MidiInputLike>);
        for (const input of iter) {
          input.onmidimessage = (event: { data: Uint8Array | null }) => {
            const tr = trackRef.current;
            if (!tr) return;
            const data = event.data;
            if (!data || data.length < 3) return;
            const noteOn = parseMidiNoteOn(data);
            if (noteOn) {
              void audioEngine.startLiveNote(`ext-${noteOn.pitch}`, tr, noteOn.pitch, noteOn.velocity);
              return;
            }
            const status = data[0] & 0xf0;
            const pitch = data[1] & 0x7f;
            const velocity = data[2] & 0x7f;
            if (status === 0x80 || (status === 0x90 && velocity === 0)) {
              audioEngine.stopLiveNote(`ext-${pitch}`);
            }
          };
          attached.push(input);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      for (const input of attached) {
        input.onmidimessage = null;
      }
    };
  }, []);
}
