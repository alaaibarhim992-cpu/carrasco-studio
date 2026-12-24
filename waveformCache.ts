/**
 * waveformCache.ts
 * - Audio file validation (mobile-friendly)
 * - Waveform pyramid / min-max window helpers used by Playlist canvas
 */

import type { AudioAssetRecord } from './types';

/** Accept string for <input type="file"> — works on Android Chrome / iOS Safari */
export const SUPPORTED_AUDIO_ACCEPT =
  'audio/*,.wav,.mp3,.ogg,.m4a,.flac,.aac,.webm,.mp4,audio/wav,audio/mpeg,audio/ogg,audio/mp4,audio/flac,audio/aac,audio/webm';

const AUDIO_EXTENSIONS = new Set([
  'wav',
  'mp3',
  'ogg',
  'm4a',
  'flac',
  'aac',
  'webm',
  'mp4', // some phones export m4a as .mp4
]);

const AUDIO_MIME_PREFIXES = [
  'audio/',
  'application/ogg',
  'video/mp4', // Android sometimes reports m4a this way
];

/** Explicitly rejected (MIDI / project formats) */
const REJECTED_EXTENSIONS = new Set([
  'mid',
  'midi',
  'kar',
  'carrasco',
  'json',
  'zip',
  'rar',
  '7z',
]);

function getExtension(name: string): string {
  const base = (name || '').split(/[/\\]/).pop() || '';
  const dot = base.lastIndexOf('.');
  if (dot < 0) return '';
  return base.slice(dot + 1).toLowerCase().trim();
}

export type AudioFileValidation = {
  valid: boolean;
  error?: string;
  extension?: string;
};

/**
 * Mobile-safe validation:
 * 1) Reject known non-audio extensions (especially .mid)
 * 2) Accept by extension
 * 3) Accept by MIME when extension is missing/empty (common on Android)
 * 4) Never trust empty type alone when extension is present
 */
export function validateAudioFile(file: File | Blob & { name?: string }): AudioFileValidation {
  const name = (file as File).name || (file as any).name || 'audio';
  const ext = getExtension(name);
  const mime = ((file as File).type || '').toLowerCase().trim();

  if (REJECTED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      extension: ext,
      error: `Unsupported audio format (.${ext}). Supported formats: WAV, MP3, OGG, M4A, FLAC.`,
    };
  }

  if (ext && AUDIO_EXTENSIONS.has(ext)) {
    return { valid: true, extension: ext };
  }

  if (mime) {
    const mimeOk = AUDIO_MIME_PREFIXES.some(
      (p) => mime === p || mime.startsWith(p)
    );
    if (mimeOk && !REJECTED_EXTENSIONS.has(ext)) {
      return { valid: true, extension: ext || undefined };
    }
  }

  // No extension + empty MIME → still allow if size looks like audio (user picked from Audio folder)
  if (!ext && !mime && file.size > 256) {
    return { valid: true };
  }

  const shown = ext ? `.${ext}` : mime || 'unknown';
  return {
    valid: false,
    extension: ext || undefined,
    error: `Unsupported audio format (${shown}). Supported formats: WAV, MP3, OGG, M4A, FLAC.`,
  };
}

/* -------------------------------------------------------------------------- */
/* Waveform pyramid cache (used by Playlist waveform canvas)                   */
/* -------------------------------------------------------------------------- */

type WaveformLevel = {
  mins: Float32Array;
  maxs: Float32Array;
  samplesPerPixel: number;
};

type WaveformPyramid = {
  sampleRate: number;
  levels: WaveformLevel[];
};

const pyramidCache = new Map<string, WaveformPyramid>();

export function clearWaveformCacheEntry(assetId: string): void {
  pyramidCache.delete(assetId);
}

export function clearAllWaveformCache(): void {
  pyramidCache.clear();
}

function buildLevel(channel: Float32Array, samplesPerPixel: number): WaveformLevel {
  const len = Math.max(1, Math.ceil(channel.length / samplesPerPixel));
  const mins = new Float32Array(len);
  const maxs = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const start = i * samplesPerPixel;
    const end = Math.min(channel.length, start + samplesPerPixel);
    let mn = 1;
    let mx = -1;
    for (let s = start; s < end; s++) {
      const v = channel[s];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    if (end <= start) {
      mn = 0;
      mx = 0;
    }
    mins[i] = mn;
    maxs[i] = mx;
  }
  return { mins, maxs, samplesPerPixel };
}

export function getOrBuildWaveformPyramid(asset: {
  id: string;
  sampleRate: number;
  channels: Float32Array[];

... 
