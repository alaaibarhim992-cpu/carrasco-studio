import { BusId, Track } from './types';

export const MIXER_MAX_DB = 6;
export const MIXER_MIN_DB = -60;
export const MIXER_MAX_GAIN = Math.pow(10, MIXER_MAX_DB / 20); // ~1.99526 (+6.0 dB)
export const MIXER_CLIP_THRESHOLD = 0.995; // >= ~0 dBFS triggers latching Clip LED

export interface MixerBusMeta {
  id: BusId;
  label: string;
  shortLabel: string;
  headerBg: string;
  accentColor: string;
  textColor: string;
}

/**
 * Group & Bus colors matching Reference Image 1 (SPIKE AI) & Image 7 (Ardour):
 * Drums = Cyan, Vocals = Orange, Guitars = Green, FX = Magenta, Music = Blue.
 */
export const MIXER_BUS_META: Record<BusId, MixerBusMeta> = {
  drums: {
    id: 'drums',
    label: 'DRUMS',
    shortLabel: 'Drums',
    headerBg: 'rgba(20, 216, 192, 0.22)',
    accentColor: '#14D8C0',
    textColor: '#5EEAD4',
  },
  vocals: {
    id: 'vocals',
    label: 'VOCALS',
    shortLabel: 'Vocals',
    headerBg: 'rgba(249, 115, 22, 0.24)',
    accentColor: '#F97316',
    textColor: '#FDBA74',
  },
  guitars: {
    id: 'guitars',
    label: 'GUITARS',
    shortLabel: 'Guitars',
    headerBg: 'rgba(34, 197, 94, 0.22)',
    accentColor: '#22C55E',
    textColor: '#86EFAC',
  },
  fx: {
    id: 'fx',
    label: 'FX',
    shortLabel: 'FX',
    headerBg: 'rgba(217, 70, 239, 0.24)',
    accentColor: '#D946EF',
    textColor: '#F0ABFC',
  },
  music: {
    id: 'music',
    label: 'MUSIC',
    shortLabel: 'Music',
    headerBg: 'rgba(59, 130, 246, 0.24)',
    accentColor: '#3B82F6',
    textColor: '#93C5FD',
  },
};

export const MIXER_BUS_ORDER: BusId[] = ['drums', 'vocals', 'guitars', 'fx', 'music'];

export type MixerRoutingGroupKey = BusId | 'master';

/**
 * Realistic console dB-tapered fader curve:
 * - ratio = 0.0  -> gain 0 (-inf)
 * - ratio = 0.25 -> -24 dB
 * - ratio = 0.50 -> -12 dB
 * - ratio = 0.80 -> 0.0 dB (unity gain = 1.0)
 * - ratio = 1.00 -> +6.0 dB (~1.995)
 */
export function faderRatioToGain(ratio: number): number {
  const r = Math.max(0, Math.min(1, ratio));
  if (r <= 0.005) return 0;
  let db: number;
  if (r >= 0.8) {
    // Upper 20%: 0 dB .. +6 dB linearly
    db = ((r - 0.8) / 0.2) * MIXER_MAX_DB;
  } else if (r >= 0.25) {
    // Mid-upper 55%: -24 dB .. 0 dB linearly
    db = -24 + ((r - 0.25) / 0.55) * 24;
  } else {
    // Lower 25%: -60 dB .. -24 dB
    db = MIXER_MIN_DB + (r / 0.25) * 36;
  }
  return Number(Math.pow(10, db / 20).toFixed(4));
}

export function gainToFaderRatio(gain: number): number {
  if (!Number.isFinite(gain) || gain <= 0.001) return 0;
  const db = Math.max(MIXER_MIN_DB, Math.min(MIXER_MAX_DB, 20 * Math.log10(gain)));
  if (db >= 0) {
    return 0.8 + (db / MIXER_MAX_DB) * 0.2;
  }
  if (db >= -24) {
    return 0.25 + ((db + 24) / 24) * 0.55;
  }
  return Math.max(0, ((db - MIXER_MIN_DB) / 36) * 0.25);
}

/**
 * Strictly LTR console dB display string (e.g. "-12.0 dB", "0.0 dB", "+6.0 dB", "-∞ dB").
 */
export function formatMixerDb(gain: number, withUnit = true): string {
  if (!Number.isFinite(gain) || gain <= 0.001) {
    return withUnit ? '-∞ dB' : '-∞';
  }
  const db = 20 * Math.log10(gain);
  const clamped = Math.max(MIXER_MIN_DB, Math.min(MIXER_MAX_DB, db));
  const rounded = Math.abs(clamped) < 0.05 ? 0 : clamped;
  const prefix = rounded > 0 ? '+' : '';
  const num = `${prefix}${rounded.toFixed(1)}`;
  return withUnit ? `${num} dB` : num;
}

export function formatPanLabel(pan: number): string {
  const clamped = Math.max(-1, Math.min(1, pan));
  const pct = Math.round(clamped * 100);
  if (Math.abs(pct) < 3) return 'C';
  return pct < 0 ? `L${Math.abs(pct)}` : `R${pct}`;
}

export function formatOutputTargetLabel(target: MixerRoutingGroupKey): string {
  if (target === 'master') return 'Master';
  return `Bus: ${MIXER_BUS_META[target].shortLabel}`;
}

/**
 * Computes effective channel audibility under multi-track Solo, track Mute,
 * Bus Mute, and Bus Solo rules.
 */
export function isTrackAudibleInMix(
  track: Pick<Track, 'id' | 'mute' | 'solo' | 'busTarget'>,
  allTracks: Pick<Track, 'id' | 'mute' | 'solo' | 'busTarget'>[],
  busMutes?: Partial<Record<BusId, boolean>>,
  busSolos?: Partial<Record<BusId, boolean>>
): boolean {
  if (track.mute) return false;
  if (track.busTarget !== 'master' && busMutes?.[track.busTarget]) {
    return false;
  }

  const anyTrackSolo = allTracks.some((t) => t.solo);
  const anyBusSolo = Boolean(
    busSolos && Object.values(busSolos).some((flag) => flag === true)
  );

  if (!anyTrackSolo && !anyBusSolo) return true;

  const trackSoloed = track.solo;
  const busSoloed = track.busTarget !== 'master' && busSolos?.[track.busTarget] === true;
  return trackSoloed || busSoloed;
}

/**
 * Checks whether a Bus Channel is audible given Bus Mutes & Bus Solos.
 */
export function isBusAudibleInMix(
  busId: BusId,
  allTracks: Pick<Track, 'solo' | 'busTarget'>[],
  busMutes?: Partial<Record<BusId, boolean>>,
  busSolos?: Partial<Record<BusId, boolean>>
): boolean {
  if (busMutes?.[busId]) return false;
  const anyBusSolo = Boolean(busSolos && Object.values(busSolos).some((v) => v === true));
  const anyTrackSoloOnBus = allTracks.some((t) => t.solo && t.busTarget === busId);
  const anyTrackSoloElsewhere = allTracks.some((t) => t.solo && t.busTarget !== busId);

  if (anyBusSolo) {
    return busSolos?.[busId] === true || anyTrackSoloOnBus;
  }
  if (anyTrackSoloElsewhere && !anyTrackSoloOnBus) {
    return false;
  }
  return true;
}

export interface MixerTrackGroup {
  key: MixerRoutingGroupKey;
  label: string;
  accentColor: string;
  headerBg: string;
  textColor: string;
  collapsible: boolean;
  tracks: Track[];
}

/**
 * Groups channels sequentially in console order (Drums, Vocals, Guitars, FX, Music, Master Direct)
 * so colored group headers span cleanly across their routed channels, with deterministic display order.
 */
export function groupTracksForMixer(tracks: Track[]): MixerTrackGroup[] {
  const groups: MixerTrackGroup[] = [];
  for (const busId of MIXER_BUS_ORDER) {
    const busTracks = tracks.filter((t) => t.busTarget === busId);
    if (busTracks.length === 0) continue;
    const meta = MIXER_BUS_META[busId];
    groups.push({
      key: busId,
      label: meta.label,
      accentColor: meta.accentColor,
      headerBg: meta.headerBg,
      textColor: meta.textColor,
      collapsible: true,
      tracks: busTracks,
    });
  }

  const directMaster = tracks.filter((t) => t.busTarget === 'master');
  if (directMaster.length > 0) {
    groups.push({
      key: 'master',
      label: 'DIRECT',
      accentColor: '#7C3AED',
      headerBg: 'rgba(124, 58, 237, 0.22)',
      textColor: '#C4B5FD',
      collapsible: false,
      tracks: directMaster,
    });
  }
  return groups;
}

export interface PeakHoldTrackerState {
  peakHold: number;
  holdFramesLeft: number;
  clipped: boolean;
}

/**
 * Pure peak-hold + latching clip tracker step for real-time audio meter frames.
 * - Latching `clipped` remains true once `instantPeak >= MIXER_CLIP_THRESHOLD` until cleared via click.
 * - `peakHold` holds recent peak for `holdFrames` updates, then decays smoothly.
 */
export function stepPeakHoldTracker(
  prev: PeakHoldTrackerState | undefined,
  instantPeak: number,
  holdFrames = 18,
  decayStep = 0.03
): PeakHoldTrackerState {
  const safePrev: PeakHoldTrackerState = prev ?? {
    peakHold: 0,
    holdFramesLeft: 0,
    clipped: false,
  };
  const nextClipped = safePrev.clipped || instantPeak >= MIXER_CLIP_THRESHOLD;

  if (instantPeak >= safePrev.peakHold) {
    return {
      peakHold: instantPeak,
      holdFramesLeft: holdFrames,
      clipped: nextClipped,
    };
  }

  if (safePrev.holdFramesLeft > 0) {
    return {
      peakHold: safePrev.peakHold,
      holdFramesLeft: safePrev.holdFramesLeft - 1,
      clipped: nextClipped,
    };
  }

  return {
    peakHold: Math.max(instantPeak, Number((safePrev.peakHold - decayStep).toFixed(4))),
    holdFramesLeft: 0,
    clipped: nextClipped,
  };
}

export interface MixerFaderScaleTick {
  label: string;
  db: number;
  ratio: number;
  isUnity?: boolean;
  isHot?: boolean;
}

/**
 * Exact dB scale tick marks for desktop console faders (+6, 0, -6, -12, -24, -∞)
 * positioned strictly by `gainToFaderRatio`.
 */
export const MIXER_DESKTOP_DB_TICKS: readonly MixerFaderScaleTick[] = [
  { label: '+6', db: 6, ratio: gainToFaderRatio(MIXER_MAX_GAIN), isHot: true },
  { label: '0', db: 0, ratio: gainToFaderRatio(1.0), isUnity: true },
  { label: '-6', db: -6, ratio: gainToFaderRatio(Math.pow(10, -6 / 20)) },
  { label: '-12', db: -12, ratio: gainToFaderRatio(Math.pow(10, -12 / 20)) },
  { label: '-24', db: -24, ratio: gainToFaderRatio(Math.pow(10, -24 / 20)) },
  { label: '-∞', db: -Infinity, ratio: 0 },
];

/**
 * Adjusts fader gain smoothly from a mouse wheel deltaY event.
 * Negative deltaY (scroll up) boosts gain; positive deltaY lowers gain.
 * Hold Shift (`fineMode = true`) for micro-precision stepping.
 */
export function stepFaderGainByWheel(
  currentGain: number,
  deltaY: number,
  fineMode = false
): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return currentGain;
  const currentRatio = gainToFaderRatio(currentGain);
  const direction = deltaY < 0 ? 1 : -1;
  const magnitude = Math.min(2.5, Math.max(0.5, Math.abs(deltaY) / 100));
  const baseStep = fineMode ? 0.008 : 0.032;
  const nextRatio = Math.max(0, Math.min(1, currentRatio + direction * baseStep * magnitude));
  return faderRatioToGain(nextRatio);
}

/**
 * Computes new fader gain during pointer drag with optional Shift fine-tuning (`0.2x` travel).
 * `deltaPx` is `(startClientY - currentClientY)` so upward drag is positive.
 */
export function computeFaderDragGain(
  startRatio: number,
  deltaPx: number,
  trackHeightPx: number,
  fineMode = false
): number {
  const safeHeight = Math.max(40, trackHeightPx);
  const scale = fineMode ? 0.2 : 1.0;
  const nextRatio = Math.max(0, Math.min(1, startRatio + (deltaPx / safeHeight) * scale));
  return faderRatioToGain(nextRatio);
}

