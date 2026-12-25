import type { AudioAssetRecord } from './types';

export const SUPPORTED_AUDIO_EXTENSIONS = ['wav', 'mp3', 'ogg', 'm4a', 'flac'] as const;

export const SUPPORTED_AUDIO_ACCEPT =
  '.wav,.mp3,.ogg,.m4a,.flac,audio/wav,audio/mpeg,audio/ogg,audio/mp4,audio/flac';

const BLOCK_SIZES = [64, 256, 1024, 4096] as const;

interface PeakLevel {
  blockSize: number;
  mins: Float32Array;
  maxs: Float32Array;
}

interface WaveformPyramid {
  assetId: string;
  sampleLength: number;
  sampleRate: number;
  levels: PeakLevel[];
}

const pyramidCache = new Map<string, WaveformPyramid>();

export function validateAudioFile(file: {
  name: string;
  type?: string;
  size?: number;
}): { valid: boolean; ext: string; error?: string } {
  const lower = (file.name || '').trim().toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot + 1) : '';
  const hasSupportedExt = (SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);

  if (!hasSupportedExt) {
    const mime = (file.type || '').toLowerCase();
    const supportedMime =
      mime.includes('wav') ||
      mime.includes('mpeg') ||
      mime.includes('mp3') ||
      mime.includes('ogg') ||
      mime.includes('mp4') ||
      mime.includes('m4a') ||
      mime.includes('flac');
    if (!supportedMime) {
      return {
        valid: false,
        ext,
        error: `Unsupported audio format${ext ? ` (.${ext})` : ''}. Supported formats: WAV, MP3, OGG, M4A, FLAC.`,
      };
    }
  }

  if (typeof file.size === 'number' && file.size === 0) {
    return {
      valid: false,
      ext,
      error: `Audio file "${file.name}" is empty (0 bytes).`,
    };
  }

  return { valid: true, ext };
}

function buildPeakLevelFromSamples(
  chL: Float32Array,
  chR: Float32Array | undefined,
  blockSize: number
): PeakLevel {
  const blocks = Math.max(1, Math.ceil(chL.length / blockSize));
  const mins = new Float32Array(blocks);
  const maxs = new Float32Array(blocks);

  for (let b = 0; b < blocks; b++) {
    const start = b * blockSize;
    const end = Math.min(chL.length, start + blockSize);
    let minV = 1;
    let maxV = -1;

    for (let i = start; i < end; i++) {
      const sL = chL[i];
      const s = chR ? (sL + chR[i]) * 0.5 : sL;
      if (s < minV) minV = s;
      if (s > maxV) maxV = s;
    }

    if (start >= end) {
      minV = 0;
      maxV = 0;
    }

    mins[b] = minV;
    maxs[b] = maxV;
  }

  return { blockSize, mins, maxs };
}

function buildPeakLevelFromPrev(prev: PeakLevel, blockSize: number): PeakLevel {
  const ratio = Math.max(1, Math.round(blockSize / prev.blockSize));
  const blocks = Math.max(1, Math.ceil(prev.mins.length / ratio));
  const mins = new Float32Array(blocks);
  const maxs = new Float32Array(blocks);

  for (let b = 0; b < blocks; b++) {
    const start = b * ratio;
    const end = Math.min(prev.mins.length, start + ratio);
    let minV = 1;
    let maxV = -1;

    for (let i = start; i < end; i++) {
      if (prev.mins[i] < minV) minV = prev.mins[i];
      if (prev.maxs[i] > maxV) maxV = prev.maxs[i];
    }

    if (start >= end) {
      minV = 0;
      maxV = 0;
    }

    mins[b] = minV;
    maxs[b] = maxV;
  }

  return { blockSize, mins, maxs };
}

export function getOrBuildWaveformPyramid(asset: AudioAssetRecord): WaveformPyramid | null {
  const chL = asset.channels?.[0];
  if (!chL || chL.length === 0) return null;
  const chR = asset.channels?.[1];

  const existing = pyramidCache.get(asset.id);
  if (
    existing &&
    existing.sampleLength === chL.length &&
    existing.sampleRate === asset.sampleRate
  ) {
    return existing;
  }

  const levels: PeakLevel[] = [];
  const base = buildPeakLevelFromSamples(chL, chR, BLOCK_SIZES[0]);
  levels.push(base);

  for (let i = 1; i < BLOCK_SIZES.length; i++) {
    levels.push(buildPeakLevelFromPrev(levels[i - 1], BLOCK_SIZES[i]));
  }

  const pyramid: WaveformPyramid = {
    assetId: asset.id,
    sampleLength: chL.length,
    sampleRate: asset.sampleRate,
    levels,
  };
  pyramidCache.set(asset.id, pyramid);
  return pyramid;
}

export interface MinMaxWaveformResult {
  mins: Float32Array;
  maxs: Float32Array;
  cols: number;
}

/**
 * Computes crisp per-pixel-column min/max waveform amplitudes for an audio clip window
 * (supporting split/trimmed offsets and high-zoom sharp rendering via cached peak pyramids).
 */
export function computeMinMaxWaveformForWindow(
  asset: AudioAssetRecord,
  startOffsetSec: number,
  windowDurationSec: number,
  pixelWidth: number
): MinMaxWaveformResult {
  const cols = Math.max(1, Math.round(pixelWidth));
  const mins = new Float32Array(cols);
  const maxs = new Float32Array(cols);
  const chL = asset.channels?.[0];
  const chR = asset.channels?.[1];
  const sr = Math.max(1, asset.sampleRate || 48000);

  if (!chL || chL.length === 0) {
    return { mins, maxs, cols };
  }

  const sampleStart = Math.max(
    0,
    Math.min(chL.length - 1, Math.floor(Math.max(0, startOffsetSec) * sr))
  );
  const desiredSamples = Math.max(1, Math.round(Math.max(0.001, windowDurationSec) * sr));
  const sampleEnd = Math.min(chL.length, sampleStart + desiredSamples);
  const totalWindowSamples = Math.max(1, sampleEnd - sampleStart);
  const samplesPerCol = totalWindowSamples / cols;

  // Use raw samples when zoomed in enough (< 128 samples per pixel) for razor-sharp transient detail
  if (samplesPerCol < 128) {
    for (let x = 0; x < cols; x++) {
      const s0 = sampleStart + Math.floor(x * samplesPerCol);
      const s1 = Math.max(
        s0 + 1,
        Math.min(sampleEnd, sampleStart + Math.floor((x + 1) * samplesPerCol))
      );
      if (s0 >= chL.length) {
        mins[x] = 0;
        maxs[x] = 0;
        continue;
      }
      let minV = 1;
      let maxV = -1;
      for (let i = s0; i < s1 && i < chL.length; i++) {
        const val = chR ? (chL[i] + chR[i]) * 0.5 : chL[i];
        if (val < minV) minV = val;
        if (val > maxV) maxV = val;
      }
      mins[x] = minV;
      maxs[x] = maxV;
    }
    return { mins, maxs, cols };
  }

  const pyramid = getOrBuildWaveformPyramid(asset);
  if (!pyramid) return { mins, maxs, cols };

  // Choose highest-resolution pyramid level whose blockSize <= samplesPerCol * 0.65
  let chosen = pyramid.levels[0];
  for (let i = 1; i < pyramid.levels.length; i++) {
    if (pyramid.levels[i].blockSize <= samplesPerCol * 0.65) {
      chosen = pyramid.levels[i];
    }
  }

  const bs = chosen.blockSize;
  for (let x = 0; x < cols; x++) {
    const s0 = sampleStart + x * samplesPerCol;
    const s1 = sampleStart + (x + 1) * samplesPerCol;
    const b0 = Math.max(0, Math.floor(s0 / bs));
    const b1 = Math.max(b0 + 1, Math.min(chosen.mins.length, Math.ceil(s1 / bs)));
    let minV = 1;
    let maxV = -1;
    for (let b = b0; b < b1; b++) {
      if (chosen.mins[b] < minV) minV = chosen.mins[b];
      if (chosen.maxs[b] > maxV) maxV = chosen.maxs[b];
    }
    if (b0 >= chosen.mins.length) {
      minV = 0;
      maxV = 0;
    }
    mins[x] = minV;
    maxs[x] = maxV;
  }

  return { mins, maxs, cols };
}

export function clearWaveformCacheEntry(assetId?: string): void {
  if (assetId) {
    pyramidCache.delete(assetId);
  } else {
    pyramidCache.clear();
  }
}

export function clearAllWaveformCache(): void {
  pyramidCache.clear();
}
