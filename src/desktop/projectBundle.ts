import { normalizeProjectState } from '../core/dsp';
import { AudioAssetRecord, ProjectState, TempoDetectionResult } from '../core/types';

const BUNDLE_FORMAT = 'carrasco-studio-project';
const BUNDLE_VERSION = 1;

interface SerializedAudioAsset {
  id: string;
  name: string;
  sampleRate: number;
  durationSec: number;
  peaks: number[];
  createdAt: number;
  channelsBase64: string[];
  tempoAnalysis?: TempoDetectionResult;
}

interface ProjectBundleEnvelope {
  format: string;
  version: number;
  project: ProjectState;
  audioAssets?: SerializedAudioAsset[];
}

function encodeBytesBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += chars[(triplet >> 18) & 63];
    out += chars[(triplet >> 12) & 63];
    out += has1 ? chars[(triplet >> 6) & 63] : '=';
    out += has2 ? chars[triplet & 63] : '=';
  }
  return out;
}

function decodeBytesBase64(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const lookup = new Int16Array(256).fill(-1);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < chars.length; i++) {
    lookup[chars.charCodeAt(i)] = i;
  }

  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;

  const byteLen = Math.max(0, (clean.length / 4) * 3 - pad);
  const out = new Uint8Array(byteLen);
  let pos = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const c0 = lookup[clean.charCodeAt(i)];
    const c1 = lookup[clean.charCodeAt(i + 1)];
    const c2 = clean[i + 2] === '=' ? 0 : lookup[clean.charCodeAt(i + 2)];
    const c3 = clean[i + 3] === '=' ? 0 : lookup[clean.charCodeAt(i + 3)];
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (pos < byteLen) out[pos++] = (triplet >> 16) & 0xff;
    if (pos < byteLen) out[pos++] = (triplet >> 8) & 0xff;
    if (pos < byteLen) out[pos++] = triplet & 0xff;
  }
  return out;
}

function encodeFloat32Channel(samples: Float32Array): string {
  const view = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  return encodeBytesBase64(view);
}

function decodeFloat32Channel(b64: string): Float32Array {
  const u8 = decodeBytesBase64(b64);
  const alignedLen = u8.byteLength - (u8.byteLength % 4);
  const copy = new Uint8Array(alignedLen);
  copy.set(u8.subarray(0, alignedLen));
  return new Float32Array(copy.buffer);
}

export function serializeProjectBundle(
  project: ProjectState,
  audioAssets: Record<string, AudioAssetRecord>
): Uint8Array {
  const referencedIds = new Set<string>();
  for (const clip of project.clips) {
    if (clip.audioAssetId) referencedIds.add(clip.audioAssetId);
  }
  for (const track of project.tracks) {
    for (const take of track.takes) {
      if (take.audioAssetId) referencedIds.add(take.audioAssetId);
    }
  }
  for (const pattern of project.patterns) {
    for (const lane of pattern.lanes) {
      if (lane.customAudioId) referencedIds.add(lane.customAudioId);
    }
  }

  const serializedAssets: SerializedAudioAsset[] = [];
  for (const id of referencedIds) {
    const asset = audioAssets[id];
    if (!asset) continue;
    serializedAssets.push({
      id: asset.id,
      name: asset.name,
      sampleRate: asset.sampleRate,
      durationSec: asset.durationSec,
      peaks: asset.peaks,
      createdAt: asset.createdAt,
      channelsBase64: asset.channels.map(encodeFloat32Channel),
      ...(asset.tempoAnalysis ? { tempoAnalysis: asset.tempoAnalysis } : {}),
    });
  }

  const envelope: ProjectBundleEnvelope = {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    project,
    audioAssets: serializedAssets,
  };

  return new TextEncoder().encode(JSON.stringify(envelope));
}

export function parseProjectBundle(rawJson: string): {
  project: ProjectState;
  audioAssets: AudioAssetRecord[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Cannot open project bundle: malformed JSON.');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as Partial<ProjectBundleEnvelope>).format !== BUNDLE_FORMAT ||
    !(parsed as Partial<ProjectBundleEnvelope>).project ||
    typeof (parsed as Partial<ProjectBundleEnvelope>).project !== 'object'
  ) {
    throw new Error('Unsupported or corrupted CARRASCO STUDIO project file.');
  }

  const envelope = parsed as ProjectBundleEnvelope;
  const project = normalizeProjectState(envelope.project);
  const audioAssets: AudioAssetRecord[] = Array.isArray(envelope.audioAssets)
    ? envelope.audioAssets.map((item) => ({
        id: item.id,
        name: item.name,
        sampleRate: item.sampleRate || 48000,
        channels: Array.isArray(item.channelsBase64)
          ? item.channelsBase64.map(decodeFloat32Channel)
          : [],
        durationSec: item.durationSec || 0,
        peaks: Array.isArray(item.peaks) ? item.peaks : [],
        createdAt: item.createdAt || Date.now(),
        ...(item.tempoAnalysis ? { tempoAnalysis: item.tempoAnalysis } : {}),
      }))
    : [];

  return { project, audioAssets };
}
