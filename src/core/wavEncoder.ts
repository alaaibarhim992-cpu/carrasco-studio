import { Mp3Encoder } from '@breezystack/lamejs';

export function encodeWavBuffer(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  bitDepth: 16 | 24 = 16
): Uint8Array {
  const numFrames = Math.max(left.length, right.length);
  const numChannels = 2;
  const bytesPerSample = bitDepth === 24 ? 3 : 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (bitDepth === 16) {
    for (let i = 0; i < numFrames; i++) {
      const l = Math.max(-1, Math.min(1, left[i] ?? 0));
      const r = Math.max(-1, Math.min(1, right[i] ?? 0));
      view.setInt16(offset, l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff), true);
      view.setInt16(offset + 2, r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff), true);
      offset += 4;
    }
  } else {
    for (let i = 0; i < numFrames; i++) {
      const l = Math.max(-1, Math.min(1, left[i] ?? 0));
      const r = Math.max(-1, Math.min(1, right[i] ?? 0));
      const il = l < 0 ? Math.round(l * 0x800000) : Math.round(l * 0x7fffff);
      const ir = r < 0 ? Math.round(r * 0x800000) : Math.round(r * 0x7fffff);
      bytes[offset] = il & 0xff;
      bytes[offset + 1] = (il >> 8) & 0xff;
      bytes[offset + 2] = (il >> 16) & 0xff;
      bytes[offset + 3] = ir & 0xff;
      bytes[offset + 4] = (ir >> 8) & 0xff;
      bytes[offset + 5] = (ir >> 16) & 0xff;
      offset += 6;
    }
  }

  return bytes;
}

function* mp3Steps(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  kbps: number
): Generator<number, Uint8Array> {
  const numFrames = Math.max(left.length, right.length);
  const pcmL = new Int16Array(numFrames);
  const pcmR = new Int16Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i] ?? 0));
    const r = Math.max(-1, Math.min(1, right[i] ?? 0));
    pcmL[i] = l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff);
    pcmR[i] = r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff);
  }

  const encoder = new Mp3Encoder(2, sampleRate || 44100, kbps);
  const blockSize = 1152;
  const chunks: Uint8Array[] = [];

  for (let i = 0; i < numFrames; i += blockSize) {
    const lChunk = pcmL.subarray(i, i + blockSize);
    const rChunk = pcmR.subarray(i, i + blockSize);
    const mp3buf = encoder.encodeBuffer(lChunk, rChunk);
    if (mp3buf && mp3buf.length > 0) {
      chunks.push(new Uint8Array(mp3buf));
    }
    if ((i / blockSize) % 200 === 199) yield i / numFrames;
  }

  const endBuf = encoder.flush();
  if (endBuf && endBuf.length > 0) {
    chunks.push(new Uint8Array(endBuf));
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function encodeMp3Buffer(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  kbps = 320
): Uint8Array {
  const steps = mp3Steps(left, right, sampleRate, kbps);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Same encoder, but lets the screen repaint and reports progress (0..1). */
export async function encodeMp3BufferAsync(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  kbps: number,
  onProgress: (fraction: number) => void
): Promise<Uint8Array> {
  const steps = mp3Steps(left, right, sampleRate, kbps);
  let step = steps.next();
  while (!step.done) {
    onProgress(step.value);
    await new Promise((resolve) => setTimeout(resolve, 0));
    step = steps.next();
  }
  return step.value;
}

export function computeWaveformPeaks(samples: Float32Array, numPeaks = 140): number[] {
  const count = Math.max(1, Math.floor(numPeaks));
  const peaks: number[] = new Array(count).fill(0);
  if (!samples || samples.length === 0) return peaks;

  const blockSize = Math.max(1, samples.length / count);
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * blockSize);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * blockSize)));
    let maxVal = 0;
    for (let j = start; j < end; j++) {
      const a = Math.abs(samples[j]);
      if (a > maxVal) maxVal = a;
    }
    peaks[i] = Math.min(1, Number(maxVal.toFixed(4)));
  }
  return peaks;
}
