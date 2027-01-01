import { MidiNote } from './types';

function writeVarLen(value: number): number[] {
  let val = Math.max(0, Math.floor(value));
  const bytes = [val & 0x7f];
  while ((val >>= 7) > 0) {
    bytes.push((val & 0x7f) | 0x80);
  }
  return bytes.reverse();
}

function readVarLen(bytes: Uint8Array, offset: number): { value: number; nextOffset: number } {
  let value = 0;
  let pos = offset;
  while (pos < bytes.length) {
    const b = bytes[pos++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return { value, nextOffset: pos };
}

export function encodeMidiFile(
  notes: MidiNote[],
  bpm = 120,
  trackName = 'CARRASCO Track'
): Uint8Array {
  const ppqn = 480;
  const safeBpm = Math.max(20, Math.min(300, Math.round(bpm || 120)));
  const usPerQuarter = Math.round(60_000_000 / safeBpm);

  interface MidiEvent {
    tick: number;
    order: number;
    data: number[];
  }

  const events: MidiEvent[] = [];

  // Track Name Meta Event (FF 03 len text)
  const nameBytes = Array.from(new TextEncoder().encode(trackName));
  events.push({
    tick: 0,
    order: 0,
    data: [0xff, 0x03, ...writeVarLen(nameBytes.length), ...nameBytes],
  });

  // Set Tempo Meta Event (FF 51 03 tt tt tt)
  events.push({
    tick: 0,
    order: 1,
    data: [
      0xff,
      0x51,
      0x03,
      (usPerQuarter >> 16) & 0xff,
      (usPerQuarter >> 8) & 0xff,
      usPerQuarter & 0xff,
    ],
  });

  for (const n of notes) {
    const startTick = Math.max(0, Math.round(n.startBeat * ppqn));
    const endTick = Math.max(startTick + 1, Math.round((n.startBeat + n.durationBeats) * ppqn));
    const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity)));
    // Pitch bend affects a whole channel, so quarter-tone notes get their own (channel 2).
    const ch = n.cents ? 1 : 0;
    events.push({ tick: startTick, order: 3, data: [0x90 | ch, pitch, vel] });
    events.push({ tick: endTick, order: 2, data: [0x80 | ch, pitch, 0x00] });
  }

  if (notes.some((n) => n.cents)) {
    // +50 cents with the standard bend range of two semitones: 8192 + 2048.
    events.push({ tick: 0, order: 2, data: [0xe1, 0x00, 0x50] });
  }

  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const trackBody: number[] = [];
  let prevTick = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - prevTick);
    prevTick = ev.tick;
    trackBody.push(...writeVarLen(delta), ...ev.data);
  }
  // End of Track
  trackBody.push(0x00, 0xff, 0x2f, 0x00);

  const totalLen = 14 + 8 + trackBody.length;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);

  // Header chunk "MThd"
  out.set([0x4d, 0x54, 0x68, 0x64], 0);
  view.setUint32(4, 6, false);
  view.setUint16(8, 0, false); // Format 0
  view.setUint16(10, 1, false); // 1 track
  view.setUint16(12, ppqn, false);

  // Track chunk "MTrk"
  out.set([0x4d, 0x54, 0x72, 0x6b], 14);
  view.setUint32(18, trackBody.length, false);
  out.set(trackBody, 22);

  return out;
}

export function decodeMidiFile(bytes: Uint8Array): {
  bpm: number;
  notes: MidiNote[];
  trackName?: string;
} {
  if (bytes.length < 14) {
    throw new Error('Invalid MIDI file: too short.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerTag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (headerTag !== 'MThd') {
    throw new Error('Invalid MIDI header.');
  }

  const headerLen = view.getUint32(4, false);
  const numTracks = view.getUint16(10, false);
  const division = view.getUint16(12, false);
  const ppqn = division > 0 && (division & 0x8000) === 0 ? division : 480;

  let bpm = 120;
  let trackName: string | undefined;
  const notes: MidiNote[] = [];

  let offset = 8 + headerLen;
  for (let tr = 0; tr < numTracks && offset + 8 <= bytes.length; tr++) {
    const tag = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const chunkLen = view.getUint32(offset + 4, false);
    const chunkEnd = Math.min(bytes.length, offset + 8 + chunkLen);
    let pos = offset + 8;

    if (tag === 'MTrk') {
      let tick = 0;
      let runningStatus = 0;
      const bendCents = new Array<number>(16).fill(0);
      const activeNotes = new Map<string, { pitch: number; startTick: number; velocity: number }>();

      while (pos < chunkEnd) {
        const delta = readVarLen(bytes, pos);
        tick += delta.value;
        pos = delta.nextOffset;
        if (pos >= chunkEnd) break;

        let status = bytes[pos];
        if (status < 0x80) {
          status = runningStatus;
        } else {
          pos++;
          if (status < 0xf0) runningStatus = status;
        }

        if (status === 0xff) {
          if (pos >= chunkEnd) break;
          const metaType = bytes[pos++];
          const lenInfo = readVarLen(bytes, pos);
          pos = lenInfo.nextOffset;
          const metaEnd = Math.min(chunkEnd, pos + lenInfo.value);
          if (metaType === 0x51 && lenInfo.value === 3 && pos + 3 <= chunkEnd) {
            const us = (bytes[pos] << 16) | (bytes[pos + 1] << 8) | bytes[pos + 2];
            if (us > 0) bpm = Math.round(60_000_000 / us);
          } else if (metaType === 0x03 && lenInfo.value > 0) {
            trackName = new TextDecoder().decode(bytes.subarray(pos, metaEnd));
          } else if (metaType === 0x2f) {
            pos = chunkEnd;
            break;
          }
          pos = metaEnd;
        } else if (status === 0xf0 || status === 0xf7) {
          const lenInfo = readVarLen(bytes, pos);
          pos = Math.min(chunkEnd, lenInfo.nextOffset + lenInfo.value);
        } else {
          const cmd = status & 0xf0;
          const ch = status & 0x0f;
          if (cmd === 0xc0 || cmd === 0xd0) {
            pos = Math.min(chunkEnd, pos + 1);
          } else {
            const d1 = bytes[pos++] ?? 0;
            const d2 = bytes[pos++] ?? 0;
            const key = `${ch}:${d1}`;
            if (cmd === 0xe0) {
              bendCents[ch] = Math.round(((((d2 << 7) | d1) - 8192) / 8192) * 200);
            } else if (cmd === 0x90 && d2 > 0) {
              activeNotes.set(key, { pitch: d1, startTick: tick, velocity: d2 });
            } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
              const open = activeNotes.get(key);
              if (open) {
                activeNotes.delete(key);
                const startBeat = Number((open.startTick / ppqn).toFixed(4));
                const durationBeats = Math.max(0.0625, Number(((tick - open.startTick) / ppqn).toFixed(4)));
                notes.push({
                  id: `mid-${notes.length}-${Math.random().toString(36).slice(2, 6)}`,
                  pitch: open.pitch,
                  startBeat,
                  durationBeats,
                  velocity: open.velocity,
                  ...(bendCents[ch] === 50 ? { cents: 50 } : {}),
                });
              }
            }
          }
        }
      }
    }

    offset = chunkEnd;
  }

  notes.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
  return { bpm, notes, trackName };
}
